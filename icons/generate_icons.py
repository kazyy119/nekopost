#!/usr/bin/env python3
"""ネコポスト PWA アイコン生成スクリプト。

クリーム背景に肉球（肉球コーラル）のモチーフを描く。
使い方: python3 generate_icons.py   （このフォルダにPNGを出力）
"""
import os
from PIL import Image, ImageDraw

CREAM = (255, 247, 236, 255)    # #fff7ec
CORAL = (255, 122, 89, 255)     # #ff7a59
AMBER = (245, 166, 35, 255)     # #f5a623

OUT = os.path.dirname(os.path.abspath(__file__))


def draw_icon(size, full_bleed=False, safe_ratio=1.0):
    """size: 出力px。full_bleed: 角丸なし全面背景（maskable/apple用）。
    safe_ratio: モチーフを中央に寄せる割合（maskableのセーフゾーン対策）。"""
    scale = 4  # アンチエイリアス用に大きく描いて縮小
    s = size * scale
    img = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    if full_bleed:
        d.rectangle([0, 0, s, s], fill=CREAM)
    else:
        r = int(s * 0.22)
        d.rounded_rectangle([0, 0, s - 1, s - 1], radius=r, fill=CREAM)

    cx, cy = s / 2, s / 2 + s * 0.04 * safe_ratio
    u = s * safe_ratio  # 基準単位

    # 肉球: 主パッド（楕円）+ 指パッド4つ
    pw, ph = u * 0.42, u * 0.34
    d.ellipse([cx - pw / 2, cy - ph / 2 + u * 0.10,
               cx + pw / 2, cy + ph / 2 + u * 0.10], fill=CORAL)

    toes = [  # (x offset, y offset, w, h)
        (-0.30, -0.10, 0.17, 0.23),
        (-0.11, -0.20, 0.18, 0.25),
        (0.11, -0.20, 0.18, 0.25),
        (0.30, -0.10, 0.17, 0.23),
    ]
    for i, (ox, oy, w, h) in enumerate(toes):
        fill = AMBER if i == 1 else CORAL
        x, y = cx + ox * u, cy + oy * u
        d.ellipse([x - w * u / 2, y - h * u / 2, x + w * u / 2, y + h * u / 2], fill=fill)

    return img.resize((size, size), Image.LANCZOS)


def main():
    jobs = [
        ('icon-192.png', draw_icon(192)),
        ('icon-512.png', draw_icon(512)),
        # maskable: 全面背景＋モチーフをセーフゾーン（中央80%）内に収める
        ('icon-maskable-512.png', draw_icon(512, full_bleed=True, safe_ratio=0.78)),
        # apple-touch-icon: iOS側で角丸マスクされるので全面背景・透過なし
        ('apple-touch-icon.png', draw_icon(180, full_bleed=True).convert('RGB')),
    ]
    for name, img in jobs:
        path = os.path.join(OUT, name)
        img.save(path)
        print(name, img.size)


if __name__ == '__main__':
    main()
