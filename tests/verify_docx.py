"""校验生成的 .docx 是否符合预期（供自动化端到端测试调用）。
用法：python tests/verify_docx.py --docx out.docx --src src.docx --mode single|clone10 --targets 4,5,8,9 [--rewrites single_rewrites.json] [--comments 40] [--expect-clean]
"""
import argparse
import json
import re
import sys
import zipfile

import docx


def fail(msg):
    print("VERIFY FAIL:", msg)
    sys.exit(1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--docx", required=True)
    ap.add_argument("--src", required=True)
    ap.add_argument("--mode", choices=["single", "clone10"], required=True)
    ap.add_argument("--targets", required=True)
    ap.add_argument("--rewrites")
    ap.add_argument("--comments", type=int, default=0)
    ap.add_argument("--expect-clean", action="store_true")
    args = ap.parse_args()

    targets = [int(x) for x in args.targets.split(",") if x.strip() != ""]
    tset = set(targets)
    src = docx.Document(args.src)
    out = docx.Document(args.docx)
    sp = [p.text for p in src.paragraphs]
    op = [p.text for p in out.paragraphs]

    # 1. 段落数量
    if args.mode == "single" or args.expect_clean:
        expect_len = len(sp)
    else:
        expect_len = len(sp) + 9 * len(targets)
    if len(op) != expect_len:
        fail(f"paragraph count {len(op)} != expected {expect_len}")

    # 2. 逐段核对
    rewrites = {}
    if args.rewrites:
        raw = json.load(open(args.rewrites, encoding="utf-8"))
        for k, v in raw.items():
            rewrites[str(k)] = [x["text"] for x in (v if isinstance(v, list) else [v])]

    i = 0
    j = 0
    replaced = 0
    while i < len(sp):
        if i in tset:
            if args.mode == "single" and not args.expect_clean:
                got = op[j]
                if got == sp[i]:
                    fail(f"paragraph {i} was not replaced")
                if rewrites and got != rewrites[str(i)][0]:
                    fail(f"paragraph {i} text mismatch: {got[:30]}...")
                i += 1
                j += 1
                replaced += 1
            elif args.expect_clean:
                got = op[j]
                if got == sp[i]:
                    fail(f"harvest paragraph {i} was not replaced")
                i += 1
                j += 1
                replaced += 1
            else:
                variants = op[j:j + 10]
                if len(variants) != 10 or all(v == sp[i] for v in variants):
                    fail(f"paragraph {i} should expand to 10 new variants")
                if rewrites and variants != rewrites[str(i)]:
                    fail(f"paragraph {i} variants mismatch")
                i += 1
                j += 10
                replaced += 1
        else:
            if op[j] != sp[i]:
                fail(f"non-target paragraph {i} was modified")
            i += 1
            j += 1

    if replaced != len(targets):
        fail(f"replaced {replaced} != targets {len(targets)}")

    # 3. 批注 / 标黄 / 终稿干净度
    with zipfile.ZipFile(args.docx) as z:
        names = z.namelist()
        doc_xml = z.read("word/document.xml").decode("utf-8")
        n_ref = len(re.findall(r"<w:commentReference ", doc_xml))
        n_hl = len(re.findall(r'<w:highlight w:val="[a-z]+"', doc_xml))
        has_comments = "word/comments.xml" in names
        if args.comments:
            if not has_comments:
                fail("comments.xml missing")
            cxml = z.read("word/comments.xml").decode("utf-8")
            n_c = len(re.findall(r"<w:comment ", cxml))
            if n_c != args.comments or n_ref != args.comments:
                fail(f"comments {n_c} / refs {n_ref} != expected {args.comments}")
            if n_hl < args.comments:
                fail(f"yellow highlights {n_hl} too few for {args.comments} variants")
        elif args.expect_clean:
            if has_comments:
                fail("comments.xml should be removed in clean harvest")
            if n_ref or n_hl:
                fail(f"clean harvest still has comment refs {n_ref} / highlights {n_hl}")
        if args.mode == "single" and not args.expect_clean and (n_ref or n_hl):
            fail(f"single clean output should not contain highlights/comments (hl={n_hl}, ref={n_ref})")

    print(f"VERIFY OK: {args.docx} | mode={args.mode} | replaced={replaced} | paragraphs={len(op)}")


if __name__ == "__main__":
    main()
