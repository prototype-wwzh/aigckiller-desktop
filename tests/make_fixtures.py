"""生成端到端测试用的合成论文原稿与检测报告（不依赖任何真实论文）。
运行：python tests/make_fixtures.py
产出：tests/fixtures/ 下的 .docx / .html / .pdf
"""
import html
import os
import sys

import docx
import pymupdf

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "fixtures")
os.makedirs(OUT, exist_ok=True)

# 目标段落：不含任何禁用词、冒号、分号、问号、破折号；每段 8–11 个逗号分句，便于影分身测试
RED = {
    "cqvip": [
        "在县域零售门店的日常经营里，库存周转慢的问题往往先体现在货架缺货和仓库积压同时出现，店长每天要花两个小时核对进销存台账，漏记和错记的情况仍时有发生，2023年门店平均缺货率达到 12.5%，而库存周转天数比上一年多了 9 天，这些数字说明单靠人工记账已经难以支撑精细化运营。",
        "从消费者一侧看，线上比价和到店自提已经成为常见选择，年轻顾客更愿意先在手机上确认库存再到店试穿，门店如果不能实时显示可用库存，顾客到店后扑空的比例就会明显上升，调研样本中 68.4% 的受访者表示曾遇到过这种情况，流失的并不只是一笔订单。",
        "针对上述现象，门店可以先把每日盘点改成按品类滚动盘点，把销量波动大的生鲜和日用品列为重点，再由值班主管在交班前复核差异，差异超过 3% 时必须当天查明原因并记录处理结果，这样既减少了集中盘点带来的停业时间，也让账实不符的问题更早暴露出来。",
    ],
    "cnki": [
        "县域零售门店在库存管理上长期依赖人工台账，店长每天需要花费大量时间核对进货单、销售单与库存余量，漏记和错记的情况仍然时有发生，2023年样本门店的平均缺货率达到 12.5%，库存周转天数也比上一年增加了 9 天，这说明传统记账方式已经很难支撑门店的精细化运营。",
        "线上比价与到店自提逐渐成为消费者常用的购物方式，年轻顾客习惯先在手机上确认门店库存再到店试穿，如果门店不能实时更新可用库存，顾客到店扑空的比例就会明显上升，本次调研中 68.4% 的受访者表示遇到过类似情况，由此流失的订单数量并不小。",
        "门店可以先把集中盘点改为按品类滚动盘点，将销量波动较大的生鲜与日用品列为重点对象，由值班主管在交班前复核账实差异，差异超过 3% 时应当当天查明原因并记录处理结果，这样既能缩短盘点停业时间，也能让账实不符的问题更早暴露。",
    ],
}
MEDIUM = "门店在促销活动结束之后常常出现价格标签与系统售价不一致的情况，顾客结账时才发现价格差异，收银员需要临时核对并手动改价，单笔交易的处理时间平均增加了 40 秒，排队等候的顾客因此产生抱怨，活动结束后的三天内相关投诉量占当月投诉总量的 21.3%。"
BLACK = [
    "零售门店的库存管理涉及采购、收货、上架、销售与退货等多个环节，每个环节都会产生需要记录的单据与数据。",
    "已有研究从供应链协同的角度讨论了库存信息共享对缺货率的影响，并指出信息传递的及时性是关键条件[1]。",
    "本研究的调研对象为华东地区三个县域的连锁零售门店，共回收有效问卷 326 份，并对其中 12 家门店进行了现场访谈。",
    "总体来看，门店库存管理的改进空间主要集中在数据采集方式与日常复核机制两个方面。",
]


def build_docx(path: str, reds: list[str]) -> None:
    doc = docx.Document()
    doc.add_heading("县域零售门店库存管理优化研究", level=1)
    doc.add_paragraph("摘要：本文以县域零售门店为研究对象，分析库存管理中的缺货与积压问题。")
    doc.add_heading("一、研究背景", level=1)
    doc.add_paragraph(BLACK[0])
    doc.add_paragraph(BLACK[1])
    doc.add_paragraph(reds[0])
    doc.add_paragraph(reds[1])
    doc.add_heading("二、对策建议", level=1)
    doc.add_paragraph(reds[2])
    doc.add_paragraph(MEDIUM)
    doc.add_heading("三、研究设计", level=1)
    doc.add_paragraph(BLACK[2])
    doc.add_paragraph(BLACK[3])
    doc.add_paragraph("参考文献")
    doc.add_paragraph("[1] 王某. 供应链协同与库存信息共享研究[J]. 管理评论, 2021.")
    doc.save(path)


def cqvip_html(paragraphs: list[tuple[str, str]]) -> str:
    spans = []
    meta = {}
    for i, (text, cat) in enumerate(paragraphs):
        cls = {"red": "span-text span-ai", "medium": "span-text span-mixed", "black": "span-text"}[cat]
        sid = f"s{i}"
        spans.append(f'<span class="{cls}" data-span-id="{sid}">{html.escape(text)}</span>')
    return (
        "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><title>维普 AIGC 检测报告（合成样例）</title></head><body>"
        "<h1>维普论文检测系统 · AIGC 风险测评报告</h1>"
        + "".join(spans)
        + "<script>var R729_SPANS = {};</script></body></html>"
    )


def cnki_html(paragraphs: list[tuple[str, str]]) -> str:
    ps = []
    for text, cat in paragraphs:
        cls = {"red": "ai-high", "medium": "ai-mid", "black": "ai-black"}[cat]
        ps.append(f'<p><span class="{cls}">{html.escape(text)}</span></p>')
    return (
        "<!doctype html><html lang='zh-CN'><head><meta charset='utf-8'><title>知网 AIGC 检测报告（合成样例）</title></head><body>"
        "<h1>中国知网 AIGC 检测报告 · 全文标明引文（合成样例）</h1>" + "".join(ps) + "</body></html>"
    )


def build_pdf(path: str, paragraphs: list[tuple[str, str]]) -> None:
    """用 PyMuPDF 生成带红色/橙色/黑色文字层的 cqvip 风格 PDF 报告"""
    doc = pymupdf.open()
    page = doc.new_page(width=595, height=842)
    page.insert_text((50, 20), "原文检测标注：红色为高疑似，橙色为中度疑似，黑色为通过。", fontname="china-s", fontsize=10, color=(0, 0, 0))
    y = 70
    colors = {"red": (0xBA / 255, 0x40 / 255, 0x45 / 255), "medium": (0xDF / 255, 0x8F / 255, 0x51 / 255), "black": (0x1D / 255, 0x21 / 255, 0x29 / 255)}
    for text, cat in paragraphs:
        rect = pymupdf.Rect(50, y, 545, 800)
        rc = page.insert_textbox(rect, text, fontname="china-s", fontsize=11, color=colors[cat])
        if rc < 0:
            page = doc.new_page(width=595, height=842)
            y = 70
            rect = pymupdf.Rect(50, y, 545, 800)
            page.insert_textbox(rect, text, fontname="china-s", fontsize=11, color=colors[cat])
        # 粗略推进 y：按字数估算行数
        lines = max(1, int(len(text) / 40) + 1)
        y += lines * 22 + 14
    doc.save(path)
    doc.close()


def main() -> None:
    platform = sys.argv[1] if len(sys.argv) > 1 else "all"
    if platform in ("all", "cqvip"):
        build_docx(os.path.join(OUT, "paper_cqvip.docx"), RED["cqvip"])
        paras = [(RED["cqvip"][0], "red"), (RED["cqvip"][1], "red"), (RED["cqvip"][2], "red"), (MEDIUM, "medium")]
        open(os.path.join(OUT, "report_cqvip.html"), "w", encoding="utf-8").write(cqvip_html(paras))
        build_pdf(os.path.join(OUT, "report_cqvip.pdf"), paras)
    if platform in ("all", "cnki"):
        build_docx(os.path.join(OUT, "paper_cnki.docx"), RED["cnki"])
        paras = [(RED["cnki"][0], "red"), (RED["cnki"][1], "red"), (RED["cnki"][2], "red"), (MEDIUM, "medium")]
        open(os.path.join(OUT, "report_cnki.html"), "w", encoding="utf-8").write(cnki_html(paras))
    print("fixtures written to", OUT)


if __name__ == "__main__":
    main()
