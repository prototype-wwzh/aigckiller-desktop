#!/usr/bin/env python3
"""
Dual-platform Word .docx writer for Mode 1 (single) and Mode 2 (clone10).
Preserves paragraph formatting, fonts, and superscript [n] citations; applies yellow highlights
and standards-compliant OOXML word/comments.xml annotations (MS Word, WPS, LibreOffice).
Supports --split-max-chars for splitting large clone10 test files into multiple volumes.
"""
import argparse, copy, glob, json, os, re, shutil, tempfile, zipfile
from datetime import datetime, timezone
import docx
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from lxml import etree

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"


def get_base_rPr(p):
    for r in p.runs:
        if r.text.strip() and not r.font.superscript and r._r.rPr is not None:
            rPr = copy.deepcopy(r._r.rPr)
            hl = rPr.find(qn("w:highlight"))
            if hl is not None:
                rPr.remove(hl)
            return rPr
    rPr = OxmlElement("w:rPr")
    rFonts = OxmlElement("w:rFonts")
    rFonts.set(qn("w:ascii"), "Times New Roman")
    rFonts.set(qn("w:hAnsi"), "Times New Roman")
    rFonts.set(qn("w:eastAsia"), "宋体")
    rPr.append(rFonts)
    sz = OxmlElement("w:sz")
    sz.set(qn("w:val"), "24")
    rPr.append(sz)
    return rPr


def get_sup_rPr(p, base_rPr):
    for r in p.runs:
        if r.font.superscript and r._r.rPr is not None:
            sup = copy.deepcopy(r._r.rPr)
            hl = sup.find(qn("w:highlight"))
            if hl is not None:
                sup.remove(hl)
            return sup
    sup = copy.deepcopy(base_rPr)
    va = sup.find(qn("w:vertAlign"))
    if va is None:
        va = OxmlElement("w:vertAlign")
        sup.append(va)
    va.set(qn("w:val"), "superscript")
    return sup


def with_yellow_highlight(rPr):
    rc = copy.deepcopy(rPr)
    hl = rc.find(qn("w:highlight"))
    if hl is None:
        hl = OxmlElement("w:highlight")
        rc.append(hl)
    hl.set(qn("w:val"), "yellow")
    return rc


def build_p_elem(pPr, base_rPr, sup_rPr, text: str, comment_id=None):
    p_elem = OxmlElement("w:p")
    if pPr is not None:
        p_elem.append(copy.deepcopy(pPr))
    if comment_id is not None:
        crs = OxmlElement("w:commentRangeStart")
        crs.set(qn("w:id"), str(comment_id))
        p_elem.append(crs)

    for part in re.split(r"(\[\d+\])", text.strip()):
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

    if comment_id is not None:
        cre = OxmlElement("w:commentRangeEnd")
        cre.set(qn("w:id"), str(comment_id))
        p_elem.append(cre)
        ref_r = OxmlElement("w:r")
        cref = OxmlElement("w:commentReference")
        cref.set(qn("w:id"), str(comment_id))
        ref_r.append(cref)
        p_elem.append(ref_r)
    return p_elem


def build_comments_xml(comments_list):
    root = etree.Element(f"{{{W_NS}}}comments", nsmap={"w": W_NS})
    for cid, author, initials, date_str, body_text in comments_list:
        c = etree.SubElement(root, f"{{{W_NS}}}comment")
        c.set(f"{{{W_NS}}}id", str(cid))
        c.set(f"{{{W_NS}}}author", author)
        c.set(f"{{{W_NS}}}initials", initials)
        c.set(f"{{{W_NS}}}date", date_str)
        p = etree.SubElement(c, f"{{{W_NS}}}p")
        r = etree.SubElement(p, f"{{{W_NS}}}r")
        rPr = etree.SubElement(r, f"{{{W_NS}}}rPr")
        rFonts = etree.SubElement(rPr, f"{{{W_NS}}}rFonts")
        rFonts.set(f"{{{W_NS}}}eastAsia", "宋体")
        sz = etree.SubElement(rPr, f"{{{W_NS}}}sz")
        sz.set(f"{{{W_NS}}}val", "18")
        t = etree.SubElement(r, f"{{{W_NS}}}t")
        t.text = body_text
    return etree.tostring(root, xml_declaration=True, encoding="UTF-8", standalone=True)


def write_docx_with_comments(tmp_docx: str, out_docx: str, comments_list):
    if not comments_list:
        shutil.copyfile(tmp_docx, out_docx)
        return
    comments_bytes = build_comments_xml(comments_list)
    with zipfile.ZipFile(tmp_docx, "r") as zin, zipfile.ZipFile(out_docx, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            if item.filename == "word/comments.xml":
                continue
            data = zin.read(item.filename)
            if item.filename == "[Content_Types].xml":
                ct_root = etree.fromstring(data)
                ct_ns = ct_root.nsmap[None]
                if not any(el.get("PartName") == "/word/comments.xml" for el in ct_root):
                    ov = etree.SubElement(ct_root, f"{{{ct_ns}}}Override")
                    ov.set("PartName", "/word/comments.xml")
                    ov.set("ContentType", "application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml")
                data = etree.tostring(ct_root, xml_declaration=True, encoding="UTF-8", standalone=True)
            elif item.filename == "word/_rels/document.xml.rels":
                rel_root = etree.fromstring(data)
                rel_ns = rel_root.nsmap[None]
                existing_ids = {el.get("Id") for el in rel_root}
                rid_num = 1
                while f"rId{rid_num}" in existing_ids:
                    rid_num += 1
                if not any(el.get("Target") == "comments.xml" for el in rel_root):
                    rel = etree.SubElement(rel_root, f"{{{rel_ns}}}Relationship")
                    rel.set("Id", f"rId{rid_num}")
                    rel.set("Type", "http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments")
                    rel.set("Target", "comments.xml")
                data = etree.tostring(rel_root, xml_declaration=True, encoding="UTF-8", standalone=True)
            zout.writestr(item, data)
        zout.writestr("word/comments.xml", comments_bytes)


def render_volume(platform, src_docx, out_docx, target_idxs, meta_map, payload_map, mode, highlight, add_comments):
    doc = docx.Document(src_docx)
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    plat_cn = "维普" if platform == "cqvip" else "知网"
    v_prefix = "C" if platform == "cqvip" else "K"
    comments_list, cid_map, cid = [], {}, 1

    for rank, idx in enumerate(sorted(target_idxs), 1):
        sec = meta_map.get(str(idx), {}).get("sec", "")
        items = payload_map[str(idx)]
        if mode == "single":
            if add_comments:
                style = items["style"] if isinstance(items, dict) else f"{plat_cn}极致单项"
                cid_map[(idx, 1)] = cid
                comments_list.append((cid, f"影分身-{plat_cn}", f"{v_prefix}1", now_iso, f"【{plat_cn}标红#{rank:02d}｜原段[{idx}]｜{sec}｜极致单项（{style}）】"))
                cid += 1
        else:
            for vi, it in enumerate(items, 1):
                if add_comments:
                    cid_map[(idx, vi)] = cid
                    comments_list.append((cid, f"影分身-{plat_cn}", f"{v_prefix}10", now_iso, f"【{plat_cn}标红#{rank:02d}｜原段[{idx}]｜{sec}｜影分身 {v_prefix}{vi:02d}/10（{it['style']}）】"))
                    cid += 1

    total_chars = 0
    for idx in sorted(target_idxs, reverse=True):
        p = doc.paragraphs[idx]
        p_elem = p._p
        parent = p_elem.getparent()
        pos = list(parent).index(p_elem)
        pPr = p_elem.find(qn("w:pPr"))
        base_rPr = get_base_rPr(p)
        sup_rPr = get_sup_rPr(p, base_rPr)
        if highlight:
            base_rPr = with_yellow_highlight(base_rPr)
            sup_rPr = with_yellow_highlight(sup_rPr)

        items = payload_map[str(idx)]
        new_elems = []
        if mode == "single":
            txt = items["text"].strip() if isinstance(items, dict) else str(items).strip()
            total_chars += len(txt)
            new_elems.append(build_p_elem(pPr, base_rPr, sup_rPr, txt, cid_map.get((idx, 1))))
        else:
            for vi, it in enumerate(items, 1):
                txt = it["text"].strip()
                total_chars += len(txt)
                new_elems.append(build_p_elem(pPr, base_rPr, sup_rPr, txt, cid_map.get((idx, vi))))

        parent.remove(p_elem)
        for off, ne in enumerate(new_elems):
            parent.insert(pos + off, ne)

    tmp_path = tempfile.NamedTemporaryFile(suffix=".docx", delete=False).name
    try:
        doc.save(tmp_path)
        write_docx_with_comments(tmp_path, out_docx, comments_list)
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)

    with zipfile.ZipFile(out_docx) as z:
        assert z.testzip() is None, "Corrupt docx zip!"
    vdoc = docx.Document(out_docx)
    print(f"[{platform.upper()}/{mode}] Saved: {out_docx} | paras={len(vdoc.paragraphs)} | comments={len(comments_list)} | chars={total_chars:,}")


def main():
    ap = argparse.ArgumentParser(description="Apply single or clone10 rewrites into .docx (CQVIP/CNKI).")
    ap.add_argument("--platform", choices=["cqvip", "cnki"], required=True)
    ap.add_argument("--mode", choices=["single", "clone10"], required=True)
    ap.add_argument("--src", required=True)
    ap.add_argument("--meta", required=True)
    ap.add_argument("--rewrites", help="Single JSON file")
    ap.add_argument("--chunks-dir", help="Directory with chunk_out_*.json")
    ap.add_argument("--out", required=True)
    ap.add_argument("--highlight", action="store_true")
    ap.add_argument("--comments", action="store_true")
    ap.add_argument("--split-max-chars", type=int, default=0)
    args = ap.parse_args()

    meta_raw = json.load(open(args.meta, encoding="utf-8"))
    meta_map = meta_raw if isinstance(meta_raw, dict) else {str(x["idx"]): x for x in meta_raw}

    payload = {}
    if args.rewrites:
        payload.update(json.load(open(args.rewrites, encoding="utf-8")))
    elif args.chunks_dir:
        for fp in sorted(glob.glob(os.path.join(args.chunks_dir, "chunk_out_*.json"))):
            payload.update(json.load(open(fp, encoding="utf-8")))
    else:
        raise ValueError("Provide --rewrites or --chunks-dir")

    target_idxs = sorted(int(k) for k in payload.keys())
    hl = True if args.mode == "clone10" else args.highlight
    cm = True if args.mode == "clone10" else args.comments

    if args.mode == "clone10" and args.split_max_chars > 0:
        vols, cur_vol, cur_chars = [], [], 0
        for idx in target_idxs:
            c = sum(len(x["text"]) for x in payload[str(idx)])
            if cur_vol and cur_chars + c > args.split_max_chars:
                vols.append(cur_vol)
                cur_vol, cur_chars = [], 0
            cur_vol.append(idx)
            cur_chars += c
        if cur_vol:
            vols.append(cur_vol)
        base, ext = os.path.splitext(args.out)
        for vi, v_idxs in enumerate(vols, 1):
            v_out = f"{base}_分卷{vi}{ext}" if len(vols) > 1 else args.out
            render_volume(args.platform, args.src, v_out, v_idxs, meta_map, payload, args.mode, hl, cm)
    else:
        render_volume(args.platform, args.src, args.out, target_idxs, meta_map, payload, args.mode, hl, cm)


if __name__ == "__main__":
    main()
