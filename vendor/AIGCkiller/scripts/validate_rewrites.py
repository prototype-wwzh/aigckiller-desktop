#!/usr/bin/env python3
"""
Dual-platform rewrite validator for CQVIP (维普) and CNKI (知网), supporting both
Mode 1 (--mode single) and Mode 2 (--mode clone10).

Platform-specific enforcement:
  - cqvip: 0 em-dashes, 0 question marks, 0 consulting jargon, 0 banned words,
           0 colons/semicolons on strict plain variants, 100% citation & number fidelity.
  - cnki:  Enforces 《影分身降AI知网版》 rules: 0 banned words (赋能/不过/不是…而是/首先/其次/值得一提的是/研究者),
           Rule 3 standalone-sentence check (exempting Rule 19 question-decomposition),
           Rule 3 no monster-long (>6 commas / >165 chars) sentence, grape-cluster & vague-pronoun check,
           100% citation & number fidelity.

Usage:
  python validate_rewrites.py --platform cqvip --mode single  --input red_paragraphs.json --output single_rewrites.json
  python validate_rewrites.py --platform cnki  --mode clone10 --input chunk_in_1.json     --output chunk_out_1.json
"""
import argparse, difflib, json, re, sys

BANNED_CQVIP = [
    "赋能", "不过", r"不是[^。！？]*而是", r"并非[^。！？]*而是",
    "此外", "综上所述", "总而言之", "显而易见", "值得注意的是",
    "不可或缺", "具有重要", "提供有力支撑", r"基于[^，。]*视角",
    "首先", "其次", "再次", "再者", "值得一提的是",
    "其一", "其二", "一方面", "另一方面", "研究者", "——"
]

JARGON_CQVIP = [
    "痛点", "闭环", "锚点", "链路", "断层", "梗阻", "脉冲",
    "基本盘", "增长极", "破冰", "心智", "护城河", "打法", "裂变", "种草"
]

BANNED_CNKI = [
    "赋能", "不过", r"不是[^。！？]*而是",
    "首先", "其次", "再次", "再者", "值得一提的是", "研究者"
]

BANNED_EN = [
    "—", "–",
    r"\bunderscore\b", r"\bdelve\b", r"\bpivotal\b", r"\blopsided\b",
    r"\bdeadlock\b", r"\bholistic\b", r"\bfoster\b", r"\bleverage\b"
]


def is_english(text: str) -> bool:
    return len(re.findall(r"[A-Za-z]", text)) > len(re.findall(r"[\u4e00-\u9fff]", text)) * 2


def check_cnki_structure(k: str, label: str, t: str, errors: list):
    # Split into sentences keeping terminal punctuation
    parts = re.findall(r"[^。！？]+[。！？]?", t)
    for sent in parts:
        s = sent.strip()
        if not s:
            continue
        # Rule 19 exemption: short question sentences ending with ？
        if s.endswith("？"):
            continue
        body = s.rstrip("。！？")
        # Rule 3: standalone short isolated sentence (no comma/semicolon/colon and < 18 chars)
        if len(body) < 18 and not any(p in body for p in ("，", "；", "：", "、")):
            errors.append(f"[{k}] {label} Rule 3 standalone sentence (<18 chars, no clause): '{s}'")
        # Rule 3: monster sentence (>= 6 commas or > 165 chars)
        if body.count("，") >= 6 or len(body) > 165:
            errors.append(f"[{k}] {label} Rule 3 overly long sentence ({len(body)} chars, {body.count('，')} commas)")
    # Rule 16: excessive vague pronouns (其/它/该 combined >= 4 in one paragraph)
    vague = len(re.findall(r"[其该它]", t))
    if vague >= 5:
        errors.append(f"[{k}] {label} Rule 16 excessive vague pronouns 其/它/该 ({vague} occurrences)")


def check_one_text(platform: str, k: str, label: str, t: str, orig_text: str, strict_plain: bool, errors: list):
    en = is_english(orig_text)
    if len(t) < 35:
        errors.append(f"[{k}] {label} too short ({len(t)} chars)")

    # 1. Exact citation tag preservation
    orig_cites = sorted(re.findall(r"\[\d+\]", orig_text))
    got_cites = sorted(re.findall(r"\[\d+\]", t))
    if got_cites != orig_cites:
        errors.append(f"[{k}] {label} citation mismatch: orig={orig_cites} vs got={got_cites}")

    # 2. Critical numeric preservation (decimals, percentages, 3+ digit numbers excluding citation digits)
    cite_digits = set(re.findall(r"\[(\d+)\]", orig_text))
    orig_nums = set(re.findall(r"\d+(?:\.\d+)?%?", orig_text))
    got_nums = set(re.findall(r"\d+(?:\.\d+)?%?", t))
    crit_nums = {n for n in orig_nums if ("." in n or "%" in n or len(n) >= 3) and n not in cite_digits}
    miss = crit_nums - got_nums
    if miss:
        errors.append(f"[{k}] {label} missing critical numbers: {sorted(miss)}")

    # 3. Platform-specific language rules
    if en:
        for pat in BANNED_EN:
            if re.search(pat, t, re.I):
                errors.append(f"[{k}] {label} EN hit banned /{pat}/")
    elif platform == "cqvip":
        for pat in BANNED_CQVIP:
            if re.search(pat, t):
                errors.append(f"[{k}] {label} hit CQVIP banned /{pat}/: {re.findall(pat, t)}")
        for j in JARGON_CQVIP:
            if j in t and f"“{j}" not in orig_text and f"{j}”" not in orig_text:
                errors.append(f"[{k}] {label} contains CQVIP consulting jargon: '{j}'")
        if strict_plain and ("：" in t or "；" in t):
            errors.append(f"[{k}] {label} (CQVIP strict plain) contains colon or semicolon")
        if "？" in t:
            errors.append(f"[{k}] {label} contains '？' (banned in CQVIP branch; 11.6% win rate)")
    else:
        for pat in BANNED_CNKI:
            if re.search(pat, t):
                errors.append(f"[{k}] {label} hit CNKI banned /{pat}/: {re.findall(pat, t)}")
        check_cnki_structure(k, label, t, errors)


def main():
    ap = argparse.ArgumentParser(description="Validate single or clone10 rewrites for CQVIP or CNKI.")
    ap.add_argument("--platform", choices=["cqvip", "cnki"], required=True)
    ap.add_argument("--mode", choices=["single", "clone10"], required=True)
    ap.add_argument("--input", required=True)
    ap.add_argument("--output", required=True)
    ap.add_argument("--max-pair-sim", type=float, default=0.78)
    args = ap.parse_args()

    inp = json.load(open(args.input, encoding="utf-8"))
    out = json.load(open(args.output, encoding="utf-8"))
    orig_map = {str(k): v["orig_text"] for k, v in inp.items()} if isinstance(inp, dict) else {str(x["idx"]): x["orig_text"] for x in inp}

    expected_keys, actual_keys = set(orig_map.keys()), set(out.keys())
    errors = []
    if expected_keys != actual_keys:
        errors.append(f"Key mismatch: missing={sorted(expected_keys - actual_keys)}, extra={sorted(actual_keys - expected_keys)}")

    prefix = "C" if args.platform == "cqvip" else "K"
    for k in sorted(expected_keys & actual_keys, key=int):
        val, orig_t = out[k], orig_map[k]
        if args.mode == "single":
            t = val["text"].strip() if isinstance(val, dict) else str(val).strip()
            check_one_text(args.platform, k, "SINGLE", t, orig_t, strict_plain=(args.platform == "cqvip"), errors=errors)
        else:
            if not isinstance(val, list) or len(val) != 10:
                errors.append(f"[{k}] expected 10 versions, got {len(val) if isinstance(val, list) else type(val).__name__}")
                continue
            texts = []
            for vi, item in enumerate(val, 1):
                if not isinstance(item, dict) or "style" not in item or "text" not in item:
                    errors.append(f"[{k}] {prefix}{vi:02d} missing 'style' or 'text'")
                    continue
                t = item["text"].strip()
                texts.append(t)
                strict_plain = (args.platform == "cqvip" and vi in (1, 2, 3, 4, 5, 7, 9))
                check_one_text(args.platform, k, f"{prefix}{vi:02d}({item['style']})", t, orig_t, strict_plain=strict_plain, errors=errors)
            high_pairs = []
            for i in range(len(texts)):
                for j in range(i + 1, len(texts)):
                    sim = difflib.SequenceMatcher(None, texts[i], texts[j]).ratio()
                    if sim >= args.max_pair_sim:
                        high_pairs.append((f"{prefix}{i+1:02d}", f"{prefix}{j+1:02d}", round(sim, 2)))
            if high_pairs:
                errors.append(f"[{k}] too-similar clone pairs (>={args.max_pair_sim}): {high_pairs[:5]}")

    if errors:
        print(f"VALIDATION FAILED [{args.platform.upper()}/{args.mode}] ({len(errors)} issues):")
        for e in errors[:50]:
            print("  -", e)
        sys.exit(1)

    total = len(expected_keys) * (1 if args.mode == "single" else 10)
    print(f"VALIDATION PASSED! platform={args.platform}, mode={args.mode}, {len(expected_keys)} paragraphs -> {total} verified texts.")


if __name__ == "__main__":
    main()
