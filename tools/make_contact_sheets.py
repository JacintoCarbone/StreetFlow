import math
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "pylib"))

from PIL import Image, ImageDraw, ImageFont

PAGES_DIR = ROOT / "_extract" / "pages"
SHEETS_DIR = ROOT / "_extract" / "sheets"

COLS = 4
ROWS = 3
PER_SHEET = COLS * ROWS
THUMB_W = 300
GAP = 10


def get_font(size=28):
    for p in (
        r"C:\Windows\Fonts\arialbd.ttf",
        r"C:\Windows\Fonts\Arial.ttf",
        r"C:\Windows\Fonts\seguisb.ttf",
    ):
        try:
            return ImageFont.truetype(p, size)
        except Exception:
            pass
    return ImageFont.load_default()


def main():
    SHEETS_DIR.mkdir(parents=True, exist_ok=True)
    page_files = sorted(PAGES_DIR.glob("p*.png"))
    if not page_files:
        print("No pages found!")
        return 1

    with Image.open(page_files[0]) as sample:
        ratio = sample.height / sample.width
    thumb_h = int(round(THUMB_W * ratio))
    font = get_font(28)

    total_sheets = math.ceil(len(page_files) / PER_SHEET)
    for si in range(total_sheets):
        chunk = page_files[si * PER_SHEET : (si + 1) * PER_SHEET]
        cw = COLS * THUMB_W + (COLS + 1) * GAP
        ch = ROWS * thumb_h + (ROWS + 1) * GAP
        canvas = Image.new("RGB", (cw, ch), (240, 240, 240))
        draw = ImageDraw.Draw(canvas)

        for idx, pf in enumerate(chunk):
            r = idx // COLS
            c = idx % COLS
            x = GAP + c * (THUMB_W + GAP)
            y = GAP + r * (thumb_h + GAP)
            with Image.open(pf) as im:
                im = im.convert("RGB").resize((THUMB_W, thumb_h), Image.Resampling.LANCZOS)
                canvas.paste(im, (x, y))
            draw.rectangle([x, y, x + THUMB_W - 1, y + thumb_h - 1], outline=(180, 180, 180), width=1)
            # Page number badge (yellow bg, black text)
            pnum = pf.stem[1:].lstrip("0") or "0"
            label = f"P{int(pnum)}"
            bbox = draw.textbbox((0, 0), label, font=font)
            tw, th = bbox[2] - bbox[0], bbox[3] - bbox[1]
            draw.rectangle([x + 6, y + 6, x + 18 + tw, y + 16 + th], fill=(255, 225, 0), outline=(0, 0, 0), width=2)
            draw.text((x + 12, y + 9), label, fill=(0, 0, 0), font=font)

        out = SHEETS_DIR / f"sheet{si + 1:02d}.png"
        canvas.save(out, "PNG", optimize=True)
        print(f"Saved {out.name} ({len(chunk)} pages)")

    print(f"Done: {total_sheets} sheets created in {SHEETS_DIR}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
