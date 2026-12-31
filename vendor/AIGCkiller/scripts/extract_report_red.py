#!/usr/bin/env python3
"""
Dual-platform AIGC report extractor for CQVIP (维普) and CNKI (知网).
Parses .zip, .html, or .pdf reports and aligns red (high-risk) and orange/medium paragraphs
onto the target .docx, outputting red_paragraphs.json, diagnosis.json, and chunk_in_*.json.

Usage:
  python extract_report_red.py --platform cqvip --docx paper.docx --report report.zip --out-dir workdir --chunks 6
  python extract_report_red.py --platform cnki  --docx paper.docx --report cnki_report.pdf --out-dir workdir --chunks 6 [--include-medium]
"""
import argparse, json, os, re, tempfile, zipfile
from collections import Counter
import docx


def norm(text: str) -> str:
    return re.sub(r"\s+", "", text or "")


def classify_pdf_color(c: int, platform: str) -> str:
    r = (c >> 16) & 0xFF
    g = (c >> 8) & 0xFF
    b = c & 0xFF
    if platform == "cqvip":
        # CQVIP red (#ba4045), orange (#df8f51), black (#1d2129)
        if r > 140 and r - g > 45 and g < 110:
            return "red"
        if r > 150 and g >= 95 and b < 95 and r - b > 80:
            return "medium"
        return "black"
    else:
        # CNKI AIGC PDF typically uses deep red/crimson for high suspicion, orange/amber/salmon for medium/low
        if r > 150 and g < 90 and b < 90 and r - g > 70:
            return "red"
        if r > 160 and g >= 90 and g < 185 and b < 110 and r - b > 60:
            return "medium"
        # Also catch CNKI light red/pinkish high-risk text (high r, low-ish g/b)
        if r > 190 and g < 130 and b < 130 and r - g > 65:
            return "red"
        return "black"


def parse_cqvip_html(html_path: str):
    from bs4 import BeautifulSoup
    raw = open(html_path, "r", encoding="utf-8", errors="ignore").read()
    soup = BeautifulSoup(raw, "html.parser")
    m = re.search(r"var\s+R729_SPANS\s*=\s*(\{.*?\});", raw, re.S)
    meta = json.loads(m.group(1)) if m else {}
    spans = []
    for tag in soup.find_all("span", class_="span-text"):
        cls = tag.get("class", [])
        cat = "red" if "span-ai" in cls else ("medium" if "span-mixed" in cls else "black")
        sid = tag.get("data-span-id", "")
        info = meta.get(sid, {})
        spans.append({
            "cat": cat,
            "id": sid,
            "text": tag.get_text("", strip=False),
            "ai_prob": info.get("ai_prob"),
            "final_risk": info.get("final_risk"),
            "role": info.get("rhetorical_role_label", ""),
            "section": info.get("section_title", ""),
        })
    return spans


def parse_cnki_html(html_path: str):
    from bs4 import BeautifulSoup
    raw = open(html_path, "r", encoding="utf-8", errors="ignore").read()
    soup = BeautifulSoup(raw, "html.parser")
    spans = []
    # CNKI HTML reports mark suspicious spans via inline color/background or class names (red/high/mid/light)
    for tag in soup.find_all(["span", "font", "p"]):
        if tag.name == "p" and tag.find(["span", "font"]):
            continue
        txt = tag.get_text("", strip=False)
        if not txt or len(norm(txt)) < 10:
            continue
        cls = " ".join(tag.get("class", [])).lower()
        style = (tag.get("style") or "").lower()
        cat = "black"
        if any(k in cls for k in ("high", "red", "heavy", "severe", "ai-high")) or re.search(r"color\s*:\s*(#(?:c|d|e|f)[0-9a-f][0-5][0-9a-f][0-5][0-9a-f]|red|rgb\(\s*(?:1[89]\d|2\d\d)\s*,\s*[0-8]\d)", style):
            cat = "red"
        elif any(k in cls for k in ("mid", "medium", "orange", "warn", "moderate", "low", "light")) or re.search(r"color\s*:\s*(#(?:d|e|f)[0-9a-f][6-9a-c][0-9a-f]|orange)", style):
            cat = "medium"
        spans.append({"cat": cat, "id": "", "text": txt, "ai_prob": None, "final_risk": None, "role": "", "section": ""})
    return spans


def extract_pdf_char_stream(pdf_path: str, platform: str):
    import pymupdf
    pdoc = pymupdf.open(pdf_path)
    chars, cats = [], []
    start_page = 0
    markers = ("原文检测标注",) if platform == "cqvip" else ("全文标明引文", "全文对照", "检测结果", "正文")
    if platform == "cqvip":
        for pno in range(min(5, pdoc.page_count)):
            if any(mk in pdoc[pno].get_text() for mk in markers):
                start_page = pno
                break
    for pno in range(start_page, pdoc.page_count):
        pg = pdoc[pno]
        for b in pg.get_text("dict")["blocks"]:
            if b.get("type") != 0:
                continue
            for ln in b["lines"]:
                y0 = ln["bbox"][1]
                if y0 < 35 or y0 > pg.rect.height - 45:
                    continue
                for sp in ln["spans"]:
                    txt = sp["text"]
                    if not txt.strip() or sp["size"] > 18:
                        continue
                    cat = classify_pdf_color(sp["color"], platform)
                    for ch in norm(txt):
                        chars.append(ch)
                        cats.append(cat)
    return "".join(chars), cats


def resolve_report_input(report_path: str, platform: str):
    ext = os.path.splitext(report_path)[1].lower()
    if ext in (".html", ".htm"):
        return "html", report_path
    if ext == ".pdf":
        return "pdf", report_path
    if ext == ".zip":
        tmpdir = tempfile.mkdtemp(prefix=f"{platform}_extract_")
        with zipfile.ZipFile(report_path, "r") as z:
            z.extractall(tmpdir)
        html_cand = pdf_cand = None
        for root, _, files in os.walk(tmpdir):
            for fn in files:
                full = os.path.join(root, fn)
                low = fn.lower()
                if low.endswith((".html", ".htm")):
                    if "综合" in fn or "全文" in fn or html_cand is None:
                        html_cand = full
                elif low.endswith(".pdf"):
                    if "原文对照" in fn or "全文" in fn or pdf_cand is None:
                        pdf_cand = full
        if platform == "cqvip" and html_cand:
            return "html", html_cand
        if pdf_cand:
            return "pdf", pdf_cand
        if html_cand:
            return "html", html_cand
        raise FileNotFoundError("No supported HTML or PDF report found inside zip.")
    raise ValueError(f"Unsupported report file type: {ext}")


def is_body_paragraph(p) -> bool:
    t = p.text.strip()
    if not t or len(t) < 20:
        return False
    st = (p.style.name if p.style else "") or ""
    if "Heading" in st or "TOC" in st or "表样式" in st:
        return False
    if re.match(r"^\[\d+\]\s", t):
        return False
    if re.match(r"^(表|图)\s*\d+[-—.]\d+", t) or t.startswith(("资料来源", "关键词", "Key words")):
        return False
    if len(t) < 40 and not t.endswith(("。", ".", "！", "？", "：", ":")):
        return False
    return True


def main():
    ap = argparse.ArgumentParser(description="Extract CQVIP or CNKI red paragraphs aligned to .docx.")
    ap.add_argument("--platform", choices=["cqvip", "cnki"], required=True)
    ap.add_argument("--docx", required=True)
    ap.add_argument("--report", required=True)
    ap.add_argument("--out-dir", required=True)
    ap.add_argument("--chunks", type=int, default=6)
    ap.add_argument("--include-medium", action="store_true", help="Also include orange/medium-suspicion paragraphs")
    args = ap.parse_args()

    os.makedirs(args.out_dir, exist_ok=True)
    mode, rpath = resolve_report_input(args.report, args.platform)
    doc = docx.Document(args.docx)

    cur_h1 = cur_h2 = cur_h3 = ""
    sec_map = {}
    for i, p in enumerate(doc.paragraphs):
        st = (p.style.name if p.style else "") or ""
        t = p.text.strip()
        if st == "Heading 1":
            cur_h1, cur_h2, cur_h3 = t, "", ""
        elif st == "Heading 2":
            cur_h2, cur_h3 = t, ""
        elif st == "Heading 3":
            cur_h3 = t
        elif t.replace(" ", "") == "摘要":
            cur_h1, cur_h2, cur_h3 = "中文摘要", "", ""
        elif t.upper() == "ABSTRACT":
            cur_h1, cur_h2, cur_h3 = "外文摘要（ABSTRACT）", "", ""
        sec_map[i] = " > ".join(x for x in (cur_h1, cur_h2, cur_h3) if x)

    red_items, med_items, black_items, unmatched_red = [], [], [], []

    if mode == "html":
        spans = parse_cqvip_html(rpath) if args.platform == "cqvip" else parse_cnki_html(rpath)
        used = set()
        for idx, p in enumerate(doc.paragraphs):
            if not is_body_paragraph(p):
                continue
            nt = norm(p.text)
            matched = []
            for si, sp in enumerate(spans):
                nsp = norm(sp["text"])
                if len(nt) < 12 or len(nsp) < 12:
                    continue
                step = max(1, len(nt) // 20)
                hits = tot = 0
                for pos in range(0, max(1, len(nt) - 11), step):
                    tot += 1
                    if nt[pos:pos + 12] in nsp:
                        hits += 1
                if tot and hits / tot >= 0.15:
                    matched.append((si, sp))
                    used.add(si)
            if not matched:
                continue
            cats = {sp["cat"] for _, sp in matched}
            probs = [sp["ai_prob"] for _, sp in matched if sp["ai_prob"] is not None]
            risks = [sp["final_risk"] for _, sp in matched if sp["final_risk"] is not None]
            roles = sorted({sp["role"] for _, sp in matched if sp["role"]})
            cat = "red" if "red" in cats else ("medium" if "medium" in cats else "black")
            rec = {
                "idx": idx, "sec": sec_map.get(idx, ""), "orig_text": p.text, "cat": cat,
                "ai_prob": round(max(probs), 4) if probs else None,
                "final_risk": round(max(risks), 4) if risks else None,
                "roles": roles,
            }
            (red_items if cat == "red" else (med_items if cat == "medium" else black_items)).append(rec)
        for si, sp in enumerate(spans):
            if sp["cat"] == "red" and si not in used:
                unmatched_red.append({"span_index": si, "section": sp["section"], "preview": sp["text"][:80]})
    else:
        full_str, full_cats = extract_pdf_char_stream(rpath, args.platform)
        cursor = 0
        for idx, p in enumerate(doc.paragraphs):
            if not is_body_paragraph(p):
                continue
            nt = norm(p.text)
            head, tail = nt[:22], nt[-22:]
            pos = full_str.find(head, max(0, cursor - 250))
            if pos == -1:
                pos = full_str.find(head)
            if pos == -1:
                pos = full_str.find(re.sub(r"\[\d+\]", "", nt)[:20])
            if pos == -1:
                continue
            end = full_str.find(tail, pos + max(10, len(nt) - 80))
            if end == -1 or end - pos > len(nt) + 120:
                end = min(len(full_str), pos + len(nt))
            else:
                end += len(tail)
            cursor = max(cursor, pos)
            cc = Counter(full_cats[pos:end])
            tot = max(1, end - pos)
            r_pct, m_pct = cc["red"] / tot, cc["medium"] / tot
            cat = "red" if r_pct >= 0.25 else ("medium" if m_pct >= 0.35 else "black")
            rec = {
                "idx": idx, "sec": sec_map.get(idx, ""), "orig_text": p.text, "cat": cat,
                "red_pct": round(r_pct, 3), "medium_pct": round(m_pct, 3),
            }
            (red_items if cat == "red" else (med_items if cat == "medium" else black_items)).append(rec)

    targets = sorted(red_items + (med_items if args.include_medium else []), key=lambda x: x["idx"])
    out_main = os.path.join(args.out_dir, "red_paragraphs.json")
    json.dump(targets, open(out_main, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    diag = {
        "platform": args.platform, "report_mode": mode,
        "red_count": len(red_items), "medium_count": len(med_items), "black_count": len(black_items),
        "target_count": len(targets),
        "target_chars": sum(len(x["orig_text"]) for x in targets),
        "estimated_clone10_chars": sum(len(x["orig_text"]) for x in targets) * 10,
        "medium_indices": [x["idx"] for x in med_items],
        "unmatched_red_spans_likely_tables": unmatched_red,
    }
    json.dump(diag, open(os.path.join(args.out_dir, "diagnosis.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    k = max(1, min(args.chunks, len(targets))) if targets else 1
    if targets:
        base, rem = divmod(len(targets), k)
        start = 0
        for ci in range(1, k + 1):
            sz = base + (1 if ci <= rem else 0)
            json.dump(targets[start:start + sz], open(os.path.join(args.out_dir, f"chunk_in_{ci}.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
            start += sz

    print(f"[{args.platform.upper()}] mode={mode} | RED={len(red_items)} MEDIUM={len(med_items)} BLACK={len(black_items)}")
    print(f"Targets saved: {len(targets)} ({diag['target_chars']:,} chars; x10 est: {diag['estimated_clone10_chars']:,} chars)")
    if med_items and not args.include_medium:
        print(f"Untouched medium/orange indices: {[x['idx'] for x in med_items]}")
    if unmatched_red:
        print(f"Unmatched red spans (likely tables): {unmatched_red}")


if __name__ == "__main__":
    main()
