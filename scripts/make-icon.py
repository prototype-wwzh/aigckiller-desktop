"""生成应用图标：深靛蓝渐变圆角方块 + 白色 K 字标（右上斜臂为珊瑚红点缀），同时输出 png / ico / icns。
运行：python scripts/make-icon.py
"""
from PIL import Image, ImageDraw, ImageFilter
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "resources")
os.makedirs(OUT_DIR, exist_ok=True)

S = 2048  # 超采样画布，最后缩小到 512 获得平滑边缘
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))

# ── 背景圆角方块：对角渐变 ──
radius = int(S * 0.224)
bg = Image.new("RGBA", (S, S), (0, 0, 0, 0))
grad = Image.new("RGBA", (S, S))
gp = grad.load()
c1 = (92, 114, 255)   # 左上 #5C72FF
c2 = (41, 52, 196)    # 右下 #2934C4
for y in range(S):
    for x in range(S):
        t = (x + y) / (2 * S)
        t = t * t * (3 - 2 * t)
        gp[x, y] = (
            int(c1[0] + (c2[0] - c1[0]) * t),
            int(c1[1] + (c2[1] - c1[1]) * t),
            int(c1[2] + (c2[2] - c1[2]) * t),
            255,
        )
mask = Image.new("L", (S, S), 0)
ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=radius, fill=255)
bg.paste(grad, (0, 0), mask)

# 顶部柔光，增加材质感
sheen = Image.new("RGBA", (S, S), (0, 0, 0, 0))
sp = ImageDraw.Draw(sheen)
sp.ellipse([-int(S * 0.25), -int(S * 0.72), int(S * 1.25), int(S * 0.42)], fill=(255, 255, 255, 46))
sheen = sheen.filter(ImageFilter.GaussianBlur(90))
sheen.putalpha(Image.composite(sheen.split()[3], Image.new("L", (S, S), 0), mask))
img = Image.alpha_composite(img, bg)
img = Image.alpha_composite(img, sheen)

# 内描边高光
edge = Image.new("RGBA", (S, S), (0, 0, 0, 0))
ed = ImageDraw.Draw(edge)
inset = int(S * 0.012)
ed.rounded_rectangle([inset, inset, S - inset, S - inset], radius=radius - inset, outline=(255, 255, 255, 46), width=max(2, int(S * 0.006)))
img = Image.alpha_composite(img, edge)

# ── K 字标 ──
d = ImageDraw.Draw(img)


def thick_line(p1, p2, width, fill):
    """带圆头的粗线段"""
    d.line([p1, p2], fill=fill, width=width)
    r = width // 2
    for (px, py) in (p1, p2):
        d.ellipse([px - r, py - r, px + r, py + r], fill=fill)


W = int(S * 0.092)          # 笔画粗细
white = (255, 255, 255, 255)
coral = (255, 111, 97, 255)  # #FF6F61

# 竖笔
x0 = int(S * 0.335)
x1 = x0 + W
y0 = int(S * 0.285)
y1 = int(S * 0.715)
d.rounded_rectangle([x0, y0, x1, y1], radius=W // 2, fill=white)

# 下斜腿（白）
leg_top = (int(S * 0.455), int(S * 0.505))
leg_bot = (int(S * 0.672), int(S * 0.718))
thick_line(leg_top, leg_bot, W, white)
# 补齐交汇处
d.piano = None
d.rounded_rectangle([x1 - int(W * 0.42), int(S * 0.47), x1 + int(W * 0.22), int(S * 0.548)], radius=W // 2, fill=white)

# 上斜臂（珊瑚红）
arm_start = (int(S * 0.452), int(S * 0.505))
arm_end = (int(S * 0.668), int(S * 0.286))
thick_line(arm_start, arm_end, W, coral)

# 交汇处用白色小圆角盖住珊瑚红端头，让两臂利落相接
d.rounded_rectangle([x1 - int(W * 0.40), int(S * 0.468), x1 + int(W * 0.26), int(S * 0.552)], radius=W // 2, fill=white)

# 缩小到各尺寸
out512 = img.resize((512, 512), Image.LANCZOS)
out512.save(os.path.join(OUT_DIR, "icon.png"))
img.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT_DIR, "icon-256.png"))

ico_sizes = [(16, 16), (20, 20), (24, 24), (32, 32), (40, 40), (48, 48), (64, 64), (128, 128), (256, 256)]
out512.save(os.path.join(OUT_DIR, "icon.ico"), sizes=ico_sizes)
# macOS 图标（Pillow 直接写 ICNS）
out512.save(os.path.join(OUT_DIR, "icon.icns"))
print("icon written:", OUT_DIR)
