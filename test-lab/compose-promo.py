#!/usr/bin/env python3
"""Compose the two Chrome Web Store promo images from real project assets.

Inputs (all real, no mockups):
  - extension/public/icons/icon-128.png          product icon
  - test-evidence/store/store-1-sidepanel-rewrite.png   side panel capture (1280x800)
  - test-evidence/A-08-floating-widget.png       textarea page capture (back layer)

Outputs:
  - test-evidence/store/promo-tile-440x280.png     CWS small promo tile
  - test-evidence/store/promo-marquee-1400x560.png CWS marquee promo

Requires: python3 + Pillow. Run from the repo root:
    python3 test-lab/compose-promo.py
"""

from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICON = ROOT / "extension/public/icons/icon-128.png"
PANEL = ROOT / "test-evidence/store/store-1-sidepanel-rewrite.png"
WIDGET = ROOT / "test-evidence/A-08-floating-widget.png"
OUT_DIR = ROOT / "test-evidence/store"

DEJAVU = Path("/usr/share/fonts/truetype/dejavu")

BRAND_BLUE = (50, 120, 234)      # #3278ea  icon gradient top
BRAND_PURPLE = (134, 87, 229)    # #8657e5  icon gradient bottom
ACCENT_BLUE = (94, 151, 238)     # #5e97ee  marquee subtitle / pill dots
INK = (31, 36, 48)               # near-black headline
BODY_GRAY = (75, 85, 99)         # #4b5563
FOOT_GRAY = (154, 160, 166)      # #9aa0a6
PILL_BORDER = (216, 219, 224)    # #d8dbe0


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    name = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    return ImageFont.truetype(str(DEJAVU / name), size)


def rounded_shadow_paste(
    canvas: Image.Image,
    shot: Image.Image,
    box: tuple[int, int],
    frame: int = 6,
    radius: int = 10,
    shadow_alpha: int = 60,
    shadow_blur: int = 16,
    shadow_offset: tuple[int, int] = (0, 10),
) -> None:
    """Paste `shot` at `box` inside a white rounded frame with a soft drop shadow."""
    x, y = box
    fw, fh = shot.width + frame * 2, shot.height + frame * 2

    # shadow layer
    shadow = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow)
    sd.rounded_rectangle(
        (x + shadow_offset[0], y + shadow_offset[1],
         x + fw + shadow_offset[0], y + fh + shadow_offset[1]),
        radius=radius + 2, fill=(24, 24, 40, shadow_alpha),
    )
    shadow = shadow.filter(ImageFilter.GaussianBlur(shadow_blur))
    canvas.alpha_composite(shadow)

    # white frame with rounded corners; photo corners masked to the same radius
    frame_img = Image.new("RGBA", (fw, fh), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame_img)
    fd.rounded_rectangle((0, 0, fw - 1, fh - 1), radius=radius, fill=(255, 255, 255, 255),
                         outline=(226, 229, 234, 255), width=1)
    frame_img.paste(shot, (frame, frame))
    mask = Image.new("L", (fw, fh), 0)
    md = ImageDraw.Draw(mask)
    md.rounded_rectangle((0, 0, fw - 1, fh - 1), radius=radius, fill=255)
    frame_img.putalpha(mask)
    canvas.alpha_composite(frame_img, (x, y))


def vertical_gradient(size: tuple[int, int], top, bottom) -> Image.Image:
    w, h = size
    img = Image.new("RGB", (1, h))
    for yy in range(h):
        t = yy / max(h - 1, 1)
        img.putpixel((0, yy), tuple(int(a + (b - a) * t) for a, b in zip(top, bottom)))
    return img.resize((w, h))


def corner_gradient(size: tuple[int, int], tl, tr, bl, br) -> Image.Image:
    """Bilinear 4-corner gradient."""
    w, h = size
    img = Image.new("RGB", (w, h))
    px = img.load()
    for yy in range(h):
        ty = yy / max(h - 1, 1)
        for xx in range(w):
            tx = xx / max(w - 1, 1)
            top = tuple(a + (b - a) * tx for a, b in zip(tl, tr))
            bot = tuple(a + (b - a) * tx for a, b in zip(bl, br))
            px[xx, yy] = tuple(int(a + (b - a) * ty) for a, b in zip(top, bot))
    return img


def pill(img: Image.Image, xy: tuple[int, int], text: str, f,
         text_fill, border_fill, dot=None, pad_x=15, height=27,
         bg_rgba=None) -> int:
    """Draw an outlined pill; returns its width so callers can stack or measure.

    bg_rgba (translucent fills) must go through a separate overlay that is
    alpha-composited onto the image -- drawing RGBA tuples straight onto the
    canvas would replace pixels (alpha dropped on RGB flatten, pills would
    render as opaque blobs).
    """
    canvas = ImageDraw.Draw(img)
    x, y = xy
    tw = canvas.textlength(text, font=f)
    w = int(tw) + pad_x * 2 + (14 if dot else 0)
    r = height // 2
    if bg_rgba is not None:
        overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
        od = ImageDraw.Draw(overlay)
        od.rounded_rectangle((x, y, x + w, y + height), radius=r,
                             fill=bg_rgba, outline=border_fill, width=1)
        img.alpha_composite(overlay)
    else:
        canvas.rounded_rectangle((x, y, x + w, y + height), radius=r,
                                 fill=border_fill, outline=border_fill, width=1)
    tx = x + pad_x
    if dot:
        cy = y + height // 2
        canvas.ellipse((tx, cy - 4, tx + 8, cy + 4), fill=dot)
        tx += 14
    canvas.text((tx, y + height // 2), text, font=f, fill=text_fill, anchor="lm")
    return w


def compose_tile() -> Image.Image:
    W, H = 440, 280
    img = vertical_gradient((W, H), BRAND_BLUE, BRAND_PURPLE).convert("RGBA")
    d = ImageDraw.Draw(img)

    # icon + title
    icon = Image.open(ICON).convert("RGBA").resize((64, 64), Image.LANCZOS)
    img.alpha_composite(icon, (24, 16))
    f_title = font(30, bold=True)
    d.text((118, 14), "Local Writing", font=f_title, fill=(255, 255, 255))
    d.text((118, 50), "Assistant", font=f_title, fill=(255, 255, 255))

    # body copy
    f_body = font(19)
    for i, line in enumerate(["Rewrite, check and", "continue with your", "own local AI model."]):
        d.text((28, 120 + i * 25), line, font=f_body, fill=(238, 240, 250))

    # trust pills (translucent white fill via overlay, white text)
    f_pill = font(15, bold=True)
    for i, label in enumerate(["No cloud", "No telemetry", "No account"]):
        pill(img, (28, 194 + i * 29), label, f_pill, (255, 255, 255),
             (255, 255, 255, 150), bg_rgba=(255, 255, 255, 42))

    # inset: RESULT card region of the real side-panel capture, framed
    panel = Image.open(PANEL).convert("RGB")
    crop = panel.crop((424, 344, 838, 668))            # RESULT header .. Rewrite list
    scale = 200 / crop.width
    crop = crop.resize((200, int(crop.height * scale)), Image.LANCZOS)
    rounded_shadow_paste(img, crop, (228, 88), frame=4, radius=8,
                         shadow_alpha=70, shadow_blur=10, shadow_offset=(0, 6))
    return img


def compose_marquee() -> Image.Image:
    W, H = 1400, 560
    img = corner_gradient((W, H),
                          (247, 246, 243), (225, 232, 242),   # TL, TR
                          (237, 233, 241), (247, 246, 243),   # BL, BR
                          ).convert("RGBA")
    d = ImageDraw.Draw(img)

    # brand block
    icon = Image.open(ICON).convert("RGBA").resize((96, 96), Image.LANCZOS)
    img.alpha_composite(icon, (66, 76))
    d.text((186, 78), "Local Writing Assistant", font=font(54, bold=True), fill=INK)
    d.text((188, 148), "Offline AI Writer", font=font(27, bold=True), fill=ACCENT_BLUE)

    f_body = font(24)
    for i, line in enumerate([
        "Grammar, rewrite and continue writing with your own",
        "local AI model. No cloud, no telemetry — everything",
        "stays on your machine.",
    ]):
        d.text((66, 222 + i * 32), line, font=f_body, fill=BODY_GRAY)

    f_pill = font(20, bold=True)
    pill(img, (66, 326), "No cloud · No telemetry · No account", f_pill,
         (22, 24, 29), (255, 255, 255), dot=ACCENT_BLUE, height=37)
    pill(img, (66, 382), "Works with LM Studio & Ollama on your machine", f_pill,
         (22, 24, 29), (255, 255, 255), dot=ACCENT_BLUE, height=37)
    pill(img, (66, 438), "Instant offline grammar checks while you type", f_pill,
         (22, 24, 29), (255, 255, 255), dot=ACCENT_BLUE, height=37)

    d.text((66, 512), "v1.10.1 · MV3 · source-verified build", font=font(18), fill=FOOT_GRAY)

    # back layer: real textarea-page capture sliver peeking out behind the panel
    widget = Image.open(WIDGET).convert("RGB")
    back = widget.crop((352, 296, 596, 450))   # right end of the "He go to school." input
    scale = 0.72
    back = back.resize((int(back.width * scale), int(back.height * scale)), Image.LANCZOS)
    rounded_shadow_paste(img, back, (893, 178), frame=4, radius=8,
                         shadow_alpha=45, shadow_blur=10, shadow_offset=(0, 6))

    # front layer: real side-panel capture
    panel = Image.open(PANEL).convert("RGB")
    crop = panel.crop((420, 36, 864, 766))
    scale = 504 / crop.height
    crop = crop.resize((int(crop.width * scale), 504), Image.LANCZOS)
    rounded_shadow_paste(img, crop, (958, 26), frame=6, radius=10,
                         shadow_alpha=60, shadow_blur=16, shadow_offset=(0, 10))
    return img


def main() -> int:
    for p in (ICON, PANEL, WIDGET):
        if not p.exists():
            print(f"missing input: {p}", file=sys.stderr)
            return 1
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    tile = compose_tile().convert("RGB")
    tile.save(OUT_DIR / "promo-tile-440x280.png", optimize=True)
    print(f"wrote {OUT_DIR / 'promo-tile-440x280.png'}  {tile.size}")

    marquee = compose_marquee().convert("RGB")
    marquee.save(OUT_DIR / "promo-marquee-1400x560.png", optimize=True)
    print(f"wrote {OUT_DIR / 'promo-marquee-1400x560.png'}  {marquee.size}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
