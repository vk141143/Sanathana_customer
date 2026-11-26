"""
Generate Android launcher icon assets from public/logo3.png.
Outputs:
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher.png        (legacy square)
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_round.png  (legacy circle)
  - mipmap-{mdpi,hdpi,xhdpi,xxhdpi,xxxhdpi}/ic_launcher_foreground.png (adaptive layer)
"""

import os
import math
from PIL import Image, ImageDraw

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(SCRIPT_DIR)
SRC = os.path.join(ROOT, "public", "logo3.png")
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")

# Android mipmap densities: name -> size in px for 48dp launcher icon
DENSITIES = {
    "mipmap-mdpi":    48,
    "mipmap-hdpi":    72,
    "mipmap-xhdpi":   96,
    "mipmap-xxhdpi":  144,
    "mipmap-xxxhdpi": 192,
}

# Adaptive foreground canvas is always 108dp; at each density:
ADAPTIVE_SIZES = {
    "mipmap-mdpi":    108,   # 1x
    "mipmap-hdpi":    162,   # 1.5x
    "mipmap-xhdpi":   216,   # 2x
    "mipmap-xxhdpi":  324,   # 3x
    "mipmap-xxxhdpi": 432,   # 4x
}

BG_COLOR = (12, 10, 7, 255)   # #0C0A07 — app's deep dark background
PADDING_RATIO = 0.10           # 10% padding for legacy icons
# Adaptive safe zone: logo must fit within inner 66dp of 108dp canvas = 61.1%
ADAPTIVE_LOGO_RATIO = 0.611

logo = Image.open(SRC).convert("RGBA")

def make_legacy(size, shape="square"):
    """Logo centred with padding on dark background, square or circle mask."""
    canvas = Image.new("RGBA", (size, size), BG_COLOR)
    pad = int(size * PADDING_RATIO)
    logo_size = size - 2 * pad
    resized = logo.resize((logo_size, logo_size), Image.LANCZOS)
    canvas.paste(resized, (pad, pad), resized)
    if shape == "circle":
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        result = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        result.paste(canvas, mask=mask)
        return result.convert("RGB")
    return canvas.convert("RGB")

def make_adaptive_foreground(canvas_px):
    """Logo centred on transparent canvas; logo fills the adaptive safe zone."""
    canvas = Image.new("RGBA", (canvas_px, canvas_px), (0, 0, 0, 0))
    logo_px = int(canvas_px * ADAPTIVE_LOGO_RATIO)
    resized = logo.resize((logo_px, logo_px), Image.LANCZOS)
    offset = (canvas_px - logo_px) // 2
    canvas.paste(resized, (offset, offset), resized)
    return canvas

for density, size in DENSITIES.items():
    out_dir = os.path.join(RES, density)
    os.makedirs(out_dir, exist_ok=True)

    make_legacy(size, "square").save(os.path.join(out_dir, "ic_launcher.png"), "PNG", optimize=True)
    make_legacy(size, "circle").save(os.path.join(out_dir, "ic_launcher_round.png"), "PNG", optimize=True)

    adaptive_px = ADAPTIVE_SIZES[density]
    make_adaptive_foreground(adaptive_px).save(
        os.path.join(out_dir, "ic_launcher_foreground.png"), "PNG", optimize=True
    )
    print(f"  {density}: ic_launcher.png ({size}px), ic_launcher_round.png ({size}px), ic_launcher_foreground.png ({adaptive_px}px)")

print("Done.")
