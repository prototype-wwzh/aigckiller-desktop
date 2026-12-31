"""根据 work 目录里的 chunk_out_*.json 生成一份“回传报告”，供 harvest_winners.py 测试使用。
每个段落挑选第 (idx % 10) 个候选版本作为全黑通过版本写入报告（其余候选不在报告中，将被判为 UNMATCHED）。
用法：python tests/make_returned_report.py --work <任务work目录> --out <输出.html>
"""
import argparse
import glob
import html
import json
import os


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--winner", type=int, default=-1, help="固定选择第几个候选（0 起）；-1 表示按 idx % 10")
    args = ap.parse_args()

    clones: dict[str, list] = {}
    for fp in sorted(glob.glob(os.path.join(args.work, "chunk_out_*.json"))):
        clones.update(json.load(open(fp, encoding="utf-8")))

    spans = []
    for k in sorted(clones.keys(), key=int):
        variants = clones[k]
        if len(variants) == 1:
            pick = variants[0]["text"]
        else:
            pos = args.winner if args.winner >= 0 else int(k) % len(variants)
            pick = variants[pos]["text"]
        spans.append(f'<span class="span-text" data-span-id="w{k}">{html.escape(pick)}</span>')

    doc = (
        "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><title>回传报告（合成样例）</title></head><body>"
        "<h1>维普论文检测系统 · 回传报告（合成样例）</h1>" + "".join(spans) + "</body></html>"
    )
    os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
    open(args.out, "w", encoding="utf-8").write(doc)
    print(f"returned report written: {args.out} ({len(spans)} paragraphs)")


if __name__ == "__main__":
    main()
