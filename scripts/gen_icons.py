#!/usr/bin/env python3
"""生成线条小狗记账本的原创应用图标（无第三方 IP 素材）。

运行：
    python scripts/gen_icons.py
依赖：Pillow
"""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "icons"
OUT.mkdir(exist_ok=True)

S = 4  # 超采样倍数
SIZE = 512
W = SIZE          # 设计坐标以 512 为基准
CANVAS = SIZE * S # 实际绘制画布

INK = (98, 75, 66, 255)
CREAM = (255, 248, 238, 255)
PINK = (242, 191, 197, 255)
PINK_DEEP = (217, 142, 154, 255)
YELLOW = (245, 223, 168, 255)
BLUE = (198, 220, 239, 255)
WHITE_FUR = (255, 253, 247, 255)
BROWN_FUR = (203, 151, 119, 255)
BROWN_EAR = (185, 127, 96, 255)
WHITE_EAR = (244, 228, 216, 255)
BLUSH = (244, 181, 185, 210)


def sc(v):
    return int(v * S)


def ell(d, box, fill=None, outline=None, width=2):
    d.ellipse(tuple(sc(v) for v in box), fill=fill, outline=outline, width=sc(width))


def draw_dog(d, cx, cy, scale, brown=False, mood="happy"):
    fur = BROWN_FUR if brown else WHITE_FUR
    ear = BROWN_EAR if brown else WHITE_EAR
    # 身体
    ell(d, (cx - 84 * scale, cy + 58 * scale, cx + 84 * scale, cy + 166 * scale),
        fill=fur, outline=INK, width=5)
    # 耳朵（放在头后面）
    ell(d, (cx - 126 * scale, cy - 72 * scale, cx - 38 * scale, cy + 64 * scale),
        fill=ear, outline=INK, width=5)
    ell(d, (cx + 38 * scale, cy - 72 * scale, cx + 126 * scale, cy + 64 * scale),
        fill=ear, outline=INK, width=5)
    # 头
    ell(d, (cx - 104 * scale, cy - 90 * scale, cx + 104 * scale, cy + 94 * scale),
        fill=fur, outline=INK, width=5)
    # 头顶小呆毛
    d.line([
        (sc(cx - 10 * scale), sc(cy - 88 * scale)),
        (sc(cx - 20 * scale), sc(cy - 116 * scale)),
        (sc(cx + 2 * scale), sc(cy - 106 * scale)),
        (sc(cx + 10 * scale), sc(cy - 124 * scale)),
    ], fill=INK, width=sc(4), joint="curve")
    # 口鼻区
    muzzle = (239, 208, 184, 255) if brown else (255, 248, 237, 255)
    ell(d, (cx - 58 * scale, cy + 10 * scale, cx + 58 * scale, cy + 75 * scale),
        fill=muzzle, outline=None)
    # 眼睛
    eye_y = cy - 12 * scale
    if mood == "happy":
        ell(d, (cx - 62 * scale, eye_y - 8 * scale, cx - 44 * scale, eye_y + 12 * scale),
            fill=INK)
        ell(d, (cx + 44 * scale, eye_y - 8 * scale, cx + 62 * scale, eye_y + 12 * scale),
            fill=INK)
        ell(d, (cx - 55 * scale, eye_y - 3 * scale, cx - 51 * scale, eye_y + 2 * scale),
            fill=(255, 255, 255, 255))
        ell(d, (cx + 51 * scale, eye_y - 3 * scale, cx + 55 * scale, eye_y + 2 * scale),
            fill=(255, 255, 255, 255))
    else:
        d.arc(tuple(sc(v) for v in (cx - 66 * scale, eye_y - 10 * scale,
                                   cx - 40 * scale, eye_y + 8 * scale)),
              200, 340, fill=INK, width=sc(4))
        d.arc(tuple(sc(v) for v in (cx + 40 * scale, eye_y - 10 * scale,
                                   cx + 66 * scale, eye_y + 8 * scale)),
              200, 340, fill=INK, width=sc(4))
    # 腮红
    ell(d, (cx - 92 * scale, cy + 15 * scale, cx - 58 * scale, cy + 35 * scale), fill=BLUSH)
    ell(d, (cx + 58 * scale, cy + 15 * scale, cx + 92 * scale, cy + 35 * scale), fill=BLUSH)
    # 鼻子 + 嘴
    ell(d, (cx - 13 * scale, cy + 24 * scale, cx + 13 * scale, cy + 42 * scale), fill=INK)
    if mood == "happy":
        d.arc(tuple(sc(v) for v in (cx - 30 * scale, cy + 36 * scale,
                                   cx + 2 * scale, cy + 61 * scale)),
              10, 170, fill=INK, width=sc(4))
        d.arc(tuple(sc(v) for v in (cx - 2 * scale, cy + 36 * scale,
                                   cx + 30 * scale, cy + 61 * scale)),
              10, 170, fill=INK, width=sc(4))
    else:
        d.arc(tuple(sc(v) for v in (cx - 30 * scale, cy + 43 * scale,
                                   cx + 2 * scale, cy + 62 * scale)),
              190, 350, fill=INK, width=sc(4))
        d.arc(tuple(sc(v) for v in (cx - 2 * scale, cy + 43 * scale,
                                   cx + 30 * scale, cy + 62 * scale)),
              190, 350, fill=INK, width=sc(4))
    # 项圈小方巾
    d.polygon([
        (sc(cx - 58 * scale), sc(cy + 88 * scale)),
        (sc(cx + 58 * scale), sc(cy + 88 * scale)),
        (sc(cx + 34 * scale), sc(cy + 122 * scale)),
        (sc(cx), sc(cy + 108 * scale)),
        (sc(cx - 34 * scale), sc(cy + 122 * scale)),
    ], fill=PINK if not brown else BLUE, outline=INK, width=sc(4))
    # 小爪
    ell(d, (cx - 57 * scale, cy + 138 * scale, cx - 27 * scale, cy + 158 * scale),
        fill=fur, outline=INK, width=4)
    ell(d, (cx + 27 * scale, cy + 138 * scale, cx + 57 * scale, cy + 158 * scale),
        fill=fur, outline=INK, width=4)


def draw_heart(d, cx, cy, size):
    import math
    points = []
    s = size / 34.0
    for i in range(120):
        t = 2 * math.pi * i / 120
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        points.append((sc(cx + x * s), sc(cy - y * s)))
    d.polygon(points, fill=PINK, outline=INK, width=sc(4))


def make_icon(maskable=False):
    img = Image.new("RGBA", (CANVAS, CANVAS), CREAM)
    d = ImageDraw.Draw(img, "RGBA")
    # 柔和色块
    ell(d, (-W * 0.20, -W * 0.18, W * 0.64, W * 0.58), fill=(248, 219, 211, 180))
    ell(d, (W * 0.48, W * 0.46, W * 1.18, W * 1.08), fill=(211, 230, 245, 170))
    ell(d, (W * 0.60, -W * 0.16, W * 1.12, W * 0.30), fill=(249, 231, 186, 170))
    # 背景小圆点
    for x, y, r, col in [
        (0.15, 0.82, 0.018, PINK_DEEP), (0.86, 0.20, 0.012, YELLOW),
        (0.82, 0.85, 0.015, BLUE), (0.12, 0.20, 0.010, PINK_DEEP),
    ]:
        ell(d, (W * x - W * r, W * y - W * r, W * x + W * r, W * y + W * r), fill=col)
    # 两只小狗 + 中间爱心
    scale = 0.78 if maskable else 0.92
    cy = W * 0.52
    gap = 126 * scale
    draw_dog(d, W / 2 - gap, cy, scale, brown=False)
    draw_dog(d, W / 2 + gap, cy, scale, brown=True)
    draw_heart(d, W / 2, W * (0.20 if not maskable else 0.22), 72 * scale)
    return img.resize((SIZE, SIZE), Image.Resampling.LANCZOS).convert("RGB")


def main():
    normal = make_icon(False)
    normal.save(OUT / "icon-512.png", "PNG", optimize=True)
    normal.resize((192, 192), Image.Resampling.LANCZOS).save(OUT / "icon-192.png", "PNG", optimize=True)
    normal.resize((180, 180), Image.Resampling.LANCZOS).save(OUT / "icon-180.png", "PNG", optimize=True)
    maskable = make_icon(True)
    maskable.save(OUT / "icon-maskable-512.png", "PNG", optimize=True)
    print("icons generated:", ", ".join(p.name for p in sorted(OUT.glob("*.png"))))


if __name__ == "__main__":
    main()
