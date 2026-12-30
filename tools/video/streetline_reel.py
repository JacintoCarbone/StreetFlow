"""Reel vertical 9:16 (1080x1920, 14 s, 30 fps) de StreetLine Drop 01.

Sin IA generativa: movimiento de camara (zoom/paneo) sobre las fotos reales, asi el
logo SL queda nitido. Render con Pillow + ffmpeg (imageio-ffmpeg).
"""
import math
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
PUB = Path("/home/antigravity/JacintoCarbone/StreetFlow/public/img")
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else HERE / "streetline_reel.mp4")
W, H, FPS = 1080, 1920, 30
LIME = (200, 255, 0)
WHITE = (245, 245, 245)
BG = (11, 11, 13)


def font_anton(sz):
    return ImageFont.truetype(str(HERE / "anton.ttf"), sz)


def font_sg(sz, wght=600):
    f = ImageFont.truetype(str(HERE / "spacegrotesk.ttf"), sz)
    try:
        f.set_variation_by_axes([wght])
    except Exception:
        pass
    return f


def ease(t):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def load(p):
    return Image.open(PUB / p).convert("RGB")


def text_w(d, s, f, spacing=0):
    return d.textlength(s, font=f) + spacing * max(0, len(s) - 1)


def draw_text(img, xy, s, f, fill, anchor="l", alpha=1.0, spacing=0, shadow=True):
    """Texto con sombra suave; alpha 0..1; anchor l/m."""
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    w = text_w(d, s, f, spacing)
    x, y = xy
    if anchor == "m":
        x -= w / 2
    if shadow:
        sh = Image.new("RGBA", img.size, (0, 0, 0, 0))
        sd = ImageDraw.Draw(sh)
        cx = x
        for ch in s:
            sd.text((cx, y + 4), ch, font=f, fill=(0, 0, 0, 200))
            cx += sd.textlength(ch, font=f) + spacing
        sh = sh.filter(ImageFilter.GaussianBlur(8))
        layer.alpha_composite(sh)
    cx = x
    for ch in s:
        d.text((cx, y), ch, font=f, fill=fill + (int(255 * alpha),))
        cx += d.textlength(ch, font=f) + spacing
    img.alpha_composite(layer)


def bg_blur(src):
    b = src.resize((W, H), Image.BICUBIC).filter(ImageFilter.GaussianBlur(40))
    arr = np.asarray(b).astype(np.float32) * 0.28
    return Image.fromarray(arr.astype(np.uint8)).convert("RGBA")


def kb_crop(src, t, zoom_from, zoom_to, pan=(0, 0), out_w=W):
    """Recorte Ken Burns del original, escalado a out_w de ancho."""
    z = zoom_from + (zoom_to - zoom_from) * ease(t)
    sw, sh = src.size
    cw, ch = sw / z, sh / z
    cx = sw / 2 + pan[0] * (t - 0.5) * (sw - cw)
    cy = sh / 2 + pan[1] * (t - 0.5) * (sh - ch)
    box = (cx - cw / 2, cy - ch / 2, cx + cw / 2, cy + ch / 2)
    out_h = round(out_w * sh / sw)
    return src.resize((out_w, out_h), Image.LANCZOS, box=box)


def vignette_mask():
    ys = np.linspace(0, 1, H)[:, None]
    a = np.clip((ys - 0.62) / 0.38, 0, 1) ** 1.4 * 0.92 + np.clip((0.14 - ys) / 0.14, 0, 1) * 0.6
    a = np.repeat(a, W, axis=1)
    return Image.fromarray((a * 255).astype(np.uint8))


VIGN = vignette_mask()
VIGN_BLACK = Image.new("RGBA", (W, H), (8, 8, 10, 255))


def scene_product(local_t, dur, src, name, price, idx, tag, total=6, editorial=True):
    t = local_t / dur
    frame = bg_blur(src)
    z0, z1 = (1.00, 1.10) if idx % 2 == 0 else (1.10, 1.00)
    fg = kb_crop(src, t, z0, z1, pan=(0.25 if idx % 2 == 0 else -0.25, 0.0))
    fy = 110 if fg.size[1] > 1400 else 190
    frame.paste(fg.convert("RGBA"), (0, fy))
    frame.paste(VIGN_BLACK, (0, 0), VIGN)
    # etiqueta superior
    a_top = ease(local_t / 0.35)
    draw_text(frame, (60, 70), "STREETLINE  /  DROP 01", font_sg(34, 700), LIME, alpha=a_top, spacing=3)
    draw_text(frame, (W - 60 - text_w(ImageDraw.Draw(frame), f"{idx + 1:02d}/{total:02d}", font_sg(34, 700), 3), 70),
              f"{idx + 1:02d}/{total:02d}", font_sg(34, 700), WHITE, alpha=a_top, spacing=3)
    # nombre y precio
    a1 = ease((local_t - 0.10) / 0.35)
    a2 = ease((local_t - 0.30) / 0.35)
    off1 = (1 - a1) * 40
    off2 = (1 - a2) * 40
    draw_text(frame, (60, 1560 + off1), tag.upper(), font_sg(38, 700), LIME, alpha=a1, spacing=4)
    draw_text(frame, (60, 1610 + off1), name.upper(), font_anton(118), WHITE, alpha=a1)
    draw_text(frame, (60, 1765 + off2), price, font_anton(96), LIME, alpha=a2)
    return frame


def scene_hook(local_t, dur, src):
    t = local_t / dur
    frame = bg_blur(src)
    fg = kb_crop(src, t, 1.0, 1.16, pan=(0.0, -0.3))
    frame.paste(fg.convert("RGBA"), (0, 110))
    frame.paste(VIGN_BLACK, (0, 0), VIGN)
    a1 = ease(local_t / 0.3)
    a2 = ease((local_t - 0.25) / 0.35)
    a3 = ease((local_t - 0.55) / 0.35)
    draw_text(frame, (60, 70), "STREETLINE  /  DROP 01", font_sg(34, 700), LIME, alpha=ease(local_t / 0.3), spacing=3)
    draw_text(frame, (60, 1300 + (1 - a1) * 50), "NUEVO", font_anton(200), WHITE, alpha=a1)
    draw_text(frame, (60, 1485 + (1 - a2) * 50), "DROP", font_anton(200), LIME, alpha=a2)
    draw_text(frame, (60, 1800 + (1 - a3) * 20), "ORIGINALS 01  ·  DISPONIBLE YA", font_sg(40, 700), WHITE, alpha=a3, spacing=5)
    return frame


def scene_grid(local_t, dur, flats):
    frame = Image.new("RGBA", (W, H), BG + (255,))
    # grano/gradiente sutil
    g = np.linspace(0, 1, H)[:, None, None]
    base = (np.array(BG)[None, None, :] + 10 * (1 - np.abs(g - 0.5) * 2)).astype(np.uint8)
    frame = Image.fromarray(np.repeat(base, W, axis=1)).convert("RGBA")
    cols, rows = 3, 2
    cw = (W - 80 - 2 * 20) // cols  # 3 columnas con gap
    chh = round(cw * 1.25)
    names = ["REMERA", "BUZO", "HOODIE", "CAMPERA", "JOGGER", "SHORT"]
    top = 250
    for i, im in enumerate(flats):
        r, c = divmod(i, cols)
        a = ease((local_t - 0.12 * i) / 0.4)
        x = 40 + c * (cw + 20)
        y = top + r * (chh + 20) + (1 - a) * 40
        tile = im.resize((cw, chh), Image.LANCZOS).convert("RGBA")
        mask = Image.new("L", tile.size, int(255 * a))
        frame.paste(tile, (int(x), int(y)), mask)
        draw_text(frame, (x + 14, y + chh - 44), names[i], font_sg(24, 700), WHITE, alpha=a, spacing=2, shadow=True)
    a0 = ease(local_t / 0.3)
    draw_text(frame, (60, 70), "STREETLINE  /  DROP 01", font_sg(34, 700), LIME, alpha=a0, spacing=3)
    # bloque de oferta
    y0 = top + 2 * chh + 20 + 70
    a1 = ease((local_t - 0.5) / 0.35)
    a2 = ease((local_t - 0.9) / 0.35)
    a3 = ease((local_t - 1.4) / 0.35)
    draw_text(frame, (W / 2, y0 + (1 - a1) * 30), "ARMÁ TU CONJUNTO", font_anton(100), WHITE, anchor="m", alpha=a1)
    # pastilla 10% OFF
    d = ImageDraw.Draw(frame)
    pill_a = a2
    if pill_a > 0:
        lay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        ld = ImageDraw.Draw(lay)
        px0, py0, px1, py1 = 50, y0 + 140, W - 50, y0 + 290
        ld.rounded_rectangle((px0, py0, px1, py1), radius=24, fill=LIME + (int(255 * pill_a),))
        frame.alpha_composite(lay)
        draw_text(frame, (W / 2, py0 + 12), "10% OFF AUTOMÁTICO", font_anton(86), (11, 11, 13), anchor="m", alpha=pill_a, shadow=False)
    draw_text(frame, (W / 2, y0 + 330), "Envíos a todo Uruguay  ·  Mercado Pago", font_sg(38, 600), WHITE, anchor="m", alpha=a3)
    draw_text(frame, (W / 2, y0 + 395), "LINK EN BIO", font_sg(46, 700), LIME, anchor="m", alpha=a3, spacing=8)
    return frame


def main():
    hoodie = load("editorial/sl-001-hoodie.webp")
    remera = load("editorial/sl-001-remera.webp")
    buzo = load("editorial/sl-001-buzo.webp")
    flats = {k: load(f"products/sl-001-{k}/negro.webp") for k in ("remera", "buzo", "hoodie", "campera", "jogger", "short")}

    # (inicio, fin, fn)
    S = [
        (0.0, 2.0, lambda t, d: scene_hook(t, d, hoodie)),
        (2.0, 4.2, lambda t, d: scene_product(t, d, remera, "Remera Originals", "$U 1.290", 0, "Remera", editorial=True)),
        (4.2, 6.4, lambda t, d: scene_product(t, d, buzo, "Buzo SL Monogram", "$U 2.290", 1, "Buzo")),
        (6.4, 8.2, lambda t, d: scene_product(t, d, flats["campera"], "Campera SL Zip", "$U 2.990", 2, "Campera")),
        (8.2, 9.2, lambda t, d: scene_product(t, d, flats["jogger"], "Jogger Vertical", "$U 2.190", 3, "Jogger")),
        (9.2, 10.2, lambda t, d: scene_product(t, d, flats["short"], "Short SL Monogram", "$U 1.490", 4, "Short")),
        (10.2, 14.0, lambda t, d: scene_grid(t, d, [flats[k] for k in ("remera", "buzo", "hoodie", "campera", "jogger", "short")])),
    ]
    total = int(14.0 * FPS)
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    cmd = [ff, "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
           "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", "-an", str(OUT)]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for n in range(total):
        now = n / FPS
        for (a, b, fn) in S:
            if a <= now < b:
                lt, dur = now - a, b - a
                fr = fn(lt, dur)
                # entrada rapida desde negro (3 frames) en cada corte
                k = min(1.0, lt / 0.12)
                arr = np.asarray(fr.convert("RGB")).astype(np.float32)
                if k < 1.0:
                    arr *= (0.15 + 0.85 * k)
                p.stdin.write(arr.astype(np.uint8).tobytes())
                break
    p.stdin.close()
    p.wait()
    print("OK", OUT, OUT.stat().st_size)


if __name__ == "__main__":
    main()
