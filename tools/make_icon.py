# -*- coding: utf-8 -*-
"""Create a refined blue open-book identity for the local GKBS app."""
import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(os.environ.get("GKBS_ROOT", Path(__file__).resolve().parent.parent)).resolve()
ASSETS = ROOT / "app" / "assets"
SCREENSHOTS = ROOT / "docs" / "screenshots"
SIZE = 1024


def rounded_mask(size, radius):
    mask = Image.new("L", (size, size), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=radius, fill=255)
    return mask


def make_icon():
    img = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    px = img.load()
    light = (74, 151, 255)
    deep = (16, 43, 91)
    for y in range(SIZE):
        for x in range(SIZE):
            t = min(1, max(0, (0.35 * x + 0.65 * y) / (SIZE - 1)))
            # A calm cobalt-to-midnight gradient, with a restrained brighter center.
            glow = max(0, 1 - (((x - 330) / 650) ** 2 + ((y - 120) / 620) ** 2)) * 13
            rgb = tuple(int(light[i] + (deep[i] - light[i]) * t + glow) for i in range(3))
            px[x, y] = (*rgb, 255)
    img.putalpha(rounded_mask(SIZE, 238))

    # Soft upper-left glow and edge highlight.
    glow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((50, 20, 720, 460), fill=(117, 195, 255, 35))
    glow = glow.filter(ImageFilter.GaussianBlur(86))
    img = Image.alpha_composite(img, glow)
    edge = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ed = ImageDraw.Draw(edge)
    ed.rounded_rectangle((16, 16, SIZE - 17, SIZE - 17), radius=222, outline=(213, 237, 255, 92), width=8)
    img = Image.alpha_composite(img, edge)

    # Open-book shadow and pages. The shape is deliberately geometric and legible at 16px.
    shadow = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    left_shadow = [(199, 353), (353, 316), (492, 363), (492, 694), (355, 649), (199, 683)]
    right_shadow = [(532, 363), (671, 316), (825, 353), (825, 683), (669, 649), (532, 694)]
    sd.polygon([(x + 4, y + 22) for x, y in left_shadow], fill=(4, 19, 47, 90))
    sd.polygon([(x + 4, y + 22) for x, y in right_shadow], fill=(4, 19, 47, 90))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    img = Image.alpha_composite(img, shadow)

    pages = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    pd = ImageDraw.Draw(pages)
    left = [(190, 339), (348, 301), (497, 349), (497, 674), (351, 625), (190, 661)]
    right = [(527, 349), (676, 301), (834, 339), (834, 661), (673, 625), (527, 674)]
    pd.polygon(left, fill=(249, 252, 255, 255))
    pd.polygon(right, fill=(255, 255, 255, 255))
    # Slight blue page edges and a visible center fold.
    pd.line([(190, 339), (348, 301), (497, 349), (497, 674), (351, 625), (190, 661), (190, 339)], fill=(183, 215, 247, 255), width=16, joint="curve")
    pd.line([(527, 349), (676, 301), (834, 339), (834, 661), (673, 625), (527, 674), (527, 349)], fill=(183, 215, 247, 255), width=16, joint="curve")
    pd.line([(512, 352), (512, 681)], fill=(55, 119, 201, 255), width=19)
    # Page text lines: balanced, not too fine for small icon sizes.
    for x0, x1, y0 in [(246, 435, 409), (246, 435, 460), (246, 414, 511), (246, 396, 562),
                       (589, 778, 409), (589, 778, 460), (589, 761, 511), (589, 742, 562)]:
        pd.line((x0, y0, x1, y0 - 6), fill=(61, 111, 178, 152), width=13)
    img = Image.alpha_composite(img, pages)

    # A tiny cyan bookmark/tab communicates a saved study set without adding text.
    accent = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    ad = ImageDraw.Draw(accent)
    ad.rounded_rectangle((735, 216, 804, 382), radius=18, fill=(70, 220, 232, 255))
    ad.polygon([(735, 356), (769, 329), (804, 356), (804, 382), (735, 382)], fill=(70, 220, 232, 255))
    # Small gold page marker; restrained accent retained from the app theme.
    ad.ellipse((819, 218, 858, 257), fill=(245, 196, 102, 255))
    img = Image.alpha_composite(img, accent)
    return img


def main():
    ASSETS.mkdir(parents=True, exist_ok=True)
    SCREENSHOTS.mkdir(parents=True, exist_ok=True)
    base = make_icon()
    icon_path = ASSETS / "gkbs.ico"
    base.save(icon_path, format="ICO", sizes=[(16,16),(24,24),(32,32),(48,48),(64,64),(128,128),(256,256)])
    preview = base.resize((512,512), Image.Resampling.LANCZOS)
    preview.save(SCREENSHOTS / "blue-icon.png")
    print("wrote", icon_path, icon_path.stat().st_size)
    print("wrote", SCREENSHOTS / "blue-icon.png")


if __name__ == "__main__":
    main()
