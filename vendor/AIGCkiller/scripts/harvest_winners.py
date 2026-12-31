#!/usr/bin/env python3
"""
Dual-platform 10-to-1 winner harvester for CQVIP (维普) and CNKI (知网).
Reads a returned CQVIP or CNKI report (.pdf, .html, or .zip), scores all 10 candidate clones
per paragraph by black/medium/red character ratio, picks the highest-priority full-black winner,
strips all yellow highlights & test comments, and writes a clean final .docx + JSON summary.
"""
import argparse, copy, glob, json, os, re, tempfile, zipfile
from collections import Counter, defaultdict
import docx
from docx.oxml import OxmlElement
from docx.oxml.ns import qn

PRIORITY_CQVIP = [1, 3, 2, 4, 5, 7, 6, 8, 9, 10]
PRIORITY_CNKI = [1, 2, 5, 3, 4, 6, 7, 8, 9, 10]


def norm(t: str) -> str:
    return re.sub(r"\s+", "", t or "")


def classify_pdf_color(c: int, platform: str) -> str:
    r = (c >> 16) & 0xFF
    g = (c >> 8) & 0xFF
    b = c & 0xFF
    if platform == "cqvip":
        if r > 140 and r - g > 45 and g < 110:
            return "red"
        if r > 150 and g >= 95 and b < 95 and r - b > 80:
            return "medium"
        return "black"
    else:
        if r > 150 and g < 90 and b < 90 and r - g > 70:
            return "red"
        if r > 190 and g < 130 and b < 130 and r - g > 65:
            return "red"
        if r > 160 and g >= 90 and g < 185 and b < 110 and r - b > 60:
            return "medium"
        return "black"


def extract_colored_stream(report_path: str, platform: str):
    ext = os.path.splitext(report_path)[1].lower()
    html_path = pdf_path = None
    if ext == ".zip":
        td = tempfile.mkdtemp(prefix=f"{platform}_harvest_")
        with zipfile.ZipFile(report_path) as z:
            z.extractall(td)
        for root, _, files in os.walk(td):
            for fn in files:
                full = os.path.join(root, fn)
                low = fn.lower()
                if low.endswith((".html", ".htm")) and ("综合" in fn or "全文" in fn or html_path is None):
                    html_path = full
                elif low.endswith(".pdf") and ("原文对照" in fn or "全文" in fn or pdf_path is None):
                    pdf_path = full
    elif ext in (".html", ".htm"):
        html_path = report_path
    elif ext == ".pdf":
        pdf_path = report_path
    else:
        raise ValueError(f"Unsupported report format: {ext}")

    chars, cats = [], []
    if platform == "cqvip" and html_path:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(open(html_path, encoding="utf-8", errors="ignore").read(), "html.parser")
        for tag in soup.find_all("span", class_="span-text"):
            cls = tag.get("class", [])
            cat = "red" if "span-ai" in cls else ("medium" if "span-mixed" in cls else "black")
            for ch in norm(tag.get_text()):
                chars.append(ch)
                cats.append(cat)
        return "".join(chars), cats

    if pdf_path:
        import pymupdf
        pdoc = pymupdf.open(pdf_path)
        start_p = 0
        if platform == "cqvip":
            for pno in range(min(5, pdoc.page_count)):
                if "原文检测标注" in pdoc[pno].get_text():
                    start_p = pno
                    break
        for pno in range(start_p, pdoc.page_count):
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

    if html_path:
        from bs4 import BeautifulSoup
        soup = BeautifulSoup(open(html_path, encoding="utf-8", errors="ignore").read(), "html.parser")
        for tag in soup.find_all(["span", "font", "p"]):
            if tag.name == "p" and tag.find(["span", "font"]):
                continue
            cls = " ".join(tag.get("class", [])).lower()
            style = (tag.get("style") or "").lower()
            cat = "black"
            if any(k in cls for k in ("high", "red", "heavy", "severe")) or re.search(r"color\s*:\s*(#(?:c|d|e|f)[0-9a-f][0-5]|red)", style):
                cat = "red"
            elif any(k in cls for k in ("mid", "medium", "orange", "warn", "light")) or "orange" in style:
                cat = "medium"
            for ch in norm(tag.get_text()):
                chars.append(ch)
                cats.append(cat)
        return "".join(chars), cats

    raise FileNotFoundError("Could not locate HTML or PDF report.")


def replace_paragraph_clean(p, new_text: str):
    base_rPr = sup_rPr = None
    for r in p.runs:
        if r.text.strip() and not r.font.superscript and r._r.rPr is not None and base_rPr is None:
            base_rPr = copy.deepcopy(r._r.rPr)
        if r.font.superscript and r._r.rPr is not None and sup_rPr is None:
            sup_rPr = copy.deepcopy(r._r.rPr)
    if base_rPr is None:
        base_rPr = OxmlElement("w:rPr")
        rf = OxmlElement("w:rFonts")
        rf.set(qn("w:ascii"), "Times New Roman")
        rf.set(qn("w:hAnsi"), "Times New Roman")
        rf.set(qn("w:eastAsia"), "宋体")
        base_rPr.append(rf)
        sz = OxmlElement("w:sz")
        sz.set(qn("w:val"), "24")
        base_rPr.append(sz)
    hl = base_rPr.find(qn("w:highlight"))
    if hl is not None:
        base_rPr.remove(hl)
    if sup_rPr is None:
        sup_rPr = copy.deepcopy(base_rPr)
        va = sup_rPr.find(qn("w:vertAlign"))
        if va is None:
            va = OxmlElement("w:vertAlign")
            sup_rPr.append(va)
        va.set(qn("w:val"), "superscript")
    else:
        hl2 = sup_rPr.find(qn("w:highlight"))
        if hl2 is not None:
            sup_rPr.remove(hl2)

    p_elem = p._p
    for child in list(p_elem):
        if child.tag in (qn("w:r"), qn("w:commentRangeStart"), qn("w:commentRangeEnd")):
            p_elem.remove(child)
    for part in re.split(r"(\[\d+\])", new_text.strip()):
        if not part:
            continue
        r_elem = OxmlElement("w:r")
        r_elem.append(copy.deepcopy(sup_rPr if re.fullmatch(r"\[\d+\]", part) else base_rPr))
        t_elem = OxmlElement("w:t")
        if part.startswith(" ") or part.endswith(" "):
            t_elem.set("{http://www.w3.org/XML/1998/namespace}space", "preserve")
        t_elem.text = part
        r_elem.append(t_elem)
        p_elem.append(r_elem)


def main():
    ap = argparse.ArgumentParser(description="Harvest best passing versions from CQVIP or CNKI report.")
    ap.add_argument("--platform", choices=["cqvip", "cnki"], required=True)
    ap.add_argument("--src-docx", required=True)
    ap.add_argument("--meta", required=True)
    ap.add_argument("--chunks-dir", help="Directory containing chunk_out_*.json")
    ap.add_argument("--clones-json", help="Combined clones JSON")
    ap.add_argument("--report", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--summary-out")
    args = ap.parse_args()

    clones = {}
    if args.clones_json:
        clones.update(json.load(open(args.clones_json, encoding="utf-8")))
    elif args.chunks_dir:
        for fp in sorted(glob.glob(os.path.join(args.chunks_dir, "chunk_out_*.json"))):
            clones.update(json.load(open(fp, encoding="utf-8")))
    else:
        raise ValueError("Provide --chunks-dir or --clones-json")

    prefix = "C" if args.platform == "cqvip" else "K"
    prio = PRIORITY_CQVIP if args.platform == "cqvip" else PRIORITY_CNKI
    full_str, full_cats = extract_colored_stream(args.report, args.platform)
    style_win = defaultdict(Counter)
    selections, stubborn, cursor = {}, [], 0

    for k in sorted(clones.keys(), key=int):
        scored = []
        for vi, item in enumerate(clones[k], 1):
            nt = norm(item["text"])
            head, tail = nt[:22], nt[-22:]
            pos = full_str.find(head, max(0, cursor - 250))
            if pos == -1:
                pos = full_str.find(head)
            if pos == -1:
                pos = full_str.find(re.sub(r"\[\d+\]", "", nt)[:20])
            if pos == -1:
                scored.append((vi, item["style"], "UNMATCHED", 0.0, 0.0, item["text"]))
                continue
            end = full_str.find(tail, pos + max(10, len(nt) - 80))
            if end == -1 or end - pos > len(nt) + 120:
                end = min(len(full_str), pos + len(nt))
            else:
                end += len(tail)
            cursor = max(cursor, pos)
            cc = Counter(full_cats[pos:end])
            tot = max(1, end - pos)
            b_pct, m_pct = cc["black"] / tot, cc["medium"] / tot
            verdict = "PASS_FULL" if b_pct >= 0.95 else ("PASS_PARTIAL" if b_pct >= 0.5 else ("MEDIUM" if m_pct >= 0.5 else "RED"))
            style_win[f"{prefix}{vi:02d}"][verdict] += 1
            scored.append((vi, item["style"], verdict, round(b_pct, 3), round(m_pct, 3), item["text"]))

        full_pass = [x for x in scored if x[2] == "PASS_FULL"]
        if full_pass:
            full_pass.sort(key=lambda x: prio.index(x[0]) if x[0] in prio else 99)
            win, status = full_pass[0], "CLEARED"
        else:
            scored.sort(key=lambda x: (x[3] + 0.5 * x[4], -(prio.index(x[0]) if x[0] in prio else 99)), reverse=True)
            win, status = scored[0], "STUBBORN"
            stubborn.append({"idx": int(k), "best_clone": f"{prefix}{win[0]:02d}", "verdict": win[2], "black_pct": win[3], "medium_pct": win[4]})

        selections[k] = {
            "status": status, "chosen_clone": f"{prefix}{win[0]:02d}", "chosen_style": win[1],
            "verdict": win[2], "black_pct": win[3],
            "full_pass_clones": [f"{prefix}{x[0]:02d}" for x in full_pass], "text": win[5],
        }

    doc = docx.Document(args.src_docx)
    for k, sel in selections.items():
        replace_paragraph_clean(doc.paragraphs[int(k)], sel["text"])
    doc.save(args.out)

    cleared = sum(1 for v in selections.values() if v["status"] == "CLEARED")
    print(f"[{args.platform.upper()}] HARVEST COMPLETE -> {args.out}")
    print(f"Cleared (FULL_BLACK): {cleared}/{len(selections)} | Stubborn: {len(stubborn)}")
    print("Style FULL_BLACK counts:", {k: v["PASS_FULL"] for k, v in sorted(style_win.items())})
    if args.summary_out:
        summary = {
            "platform": args.platform, "cleared": cleared, "total": len(selections), "stubborn": stubborn,
            "style_winrates": {k: dict(v) for k, v in sorted(style_win.items())},
            "selections": {k: {fk: fv for fk, fv in v.items() if fk != "text"} for k, v in selections.items()},
        }
        json.dump(summary, open(args.summary_out, "w", encoding="utf-8"), ensure_ascii=False, indent=2)


if __name__ == "__main__":
    main()
