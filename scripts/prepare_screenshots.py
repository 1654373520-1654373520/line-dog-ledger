#!/usr/bin/env python3
"""把 E2E 截图压缩为 README 用的 1x 图片（示意数据，非真实账本）。"""
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "tests" / "artifacts"
OUT = ROOT / "docs" / "images"
OUT.mkdir(parents=True, exist_ok=True)

FILES = {
    "08-home-active-start.png": "home.png",
    "02-daily.png": "daily.png",
    "08-stats-active-start.png": "stats.png",
    "05-settings.png": "settings.png",
    "06b-budget-active-start.png": "budget.png",
}

for src_name, dst_name in FILES.items():
    src = SRC / src_name
    if not src.exists():
        print(f"skip missing {src}")
        continue
    im = Image.open(src).convert("RGB")
    im = im.resize((390, round(im.height * 390 / im.width)), Image.Resampling.LANCZOS)
    im.save(OUT / dst_name, "PNG", optimize=True)
    print(f"{dst_name}: {im.size}")
