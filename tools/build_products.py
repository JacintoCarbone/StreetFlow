#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Construye public/data/products.json y todas las imágenes (recortes, thumbs, sheets y estampas 3D)
a partir de tools/_extract/text.json, tools/designs.json, tools/pricing.json y BLACK MARKET.pdf.
Nota: conserva intencionalmente la marca de agua original del PDF en las fotos renderizadas.
"""

import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent
sys.path.insert(0, str(ROOT / "pylib"))

import pymupdf  # noqa: E402
from PIL import Image  # noqa: E402

PDF_PATH = Path(r"c:\Users\juani\Downloads\BLACK MARKET.pdf")
TEXT_JSON = ROOT / "_extract" / "text.json"
IMG_DIR = ROOT / "_extract" / "img"
DESIGNS_JSON = ROOT / "designs.json"
PRICING_JSON = ROOT / "pricing.json"

PUBLIC_DIR = PROJECT / "public"
OUT_JSON = PUBLIC_DIR / "data" / "products.json"
PROD_IMG_DIR = PUBLIC_DIR / "img" / "products"
DESIGN_IMG_DIR = PUBLIC_DIR / "img" / "designs"

# Tipos de prenda en el orden fijo de la grilla 2x3 (coordenadas base para grid_y0 = 277)
GARMENTS = [
    {"slug": "remera",  "category": "Remeras",  "label": "Remera",  "fabric": "algodón peinado", "model3d": "tshirt",    "rect": (0,   285, 282, 592)},
    {"slug": "buzo",    "category": "Buzos",    "label": "Buzo",    "fabric": "frisa",           "model3d": "crewneck",  "rect": (282, 285, 540, 592)},
    {"slug": "hoodie",  "category": "Hoodies",  "label": "Hoodie",  "fabric": "frisa",           "model3d": "hoodie",    "rect": (540, 282, 810, 592)},
    {"slug": "jogger",  "category": "Joggers",  "label": "Jogger",  "fabric": "frisa",           "model3d": "jogger",    "rect": (0,   598, 270, 915)},
    {"slug": "short",   "category": "Shorts",   "label": "Short",   "fabric": "algodón rústico", "model3d": "shorts",    "rect": (270, 598, 540, 915)},
    {"slug": "campera", "category": "Camperas", "label": "Campera", "fabric": "frisa",           "model3d": "ziphoodie", "rect": (540, 598, 810, 915)},
]

SIZES_DEFAULT = ["S", "M", "L", "XL", "XXL"]

PALETTE = [
    ("Negro",       "#111111", (17, 17, 17)),
    ("Gris",        "#B5B5B5", (181, 181, 181)),
    ("Blanco",      "#F2F2F2", (242, 242, 242)),
    ("Beige",       "#D8C3A5", (216, 195, 165)),
    ("Marrón",      "#6B4226", (107, 66, 38)),
    ("Rojo",        "#D7263D", (215, 38, 61)),
    ("Naranja",     "#F46036", (244, 96, 54)),
    ("Amarillo",    "#F5D547", (245, 213, 71)),
    ("Verde",       "#2E933C", (46, 147, 60)),
    ("Verde oliva", "#6B7B3A", (107, 123, 58)),
    ("Azul",        "#1B3B6F", (27, 59, 111)),
    ("Celeste",     "#7EC8E3", (126, 200, 227)),
    ("Violeta",     "#6A4C93", (106, 76, 147)),
    ("Rosa",        "#F7A1C4", (247, 161, 196)),
]


def slugify(text: str) -> str:
    s = unicodedata.normalize("NFD", str(text or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = re.sub(r"[^a-zA-Z0-9]+", "-", s.lower()).strip("-")
    return s or "item"


def detect_garment_color(img: Image.Image) -> tuple[str, str]:
    """Detecta color dominante en la región central de la celda de la Remera."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    # Muestrear una banda ancha evitando cuello/logo superior y borde blanco exterior
    crop = rgb.crop((int(w * 0.25), int(h * 0.56), int(w * 0.75), int(h * 0.88)))
    crop = crop.resize((60, 60), Image.Resampling.BILINEAR)
    pixels = list(crop.getdata())

    kept = []
    for r, g, b in pixels:
        # Ignorar fondo casi blanco
        if r > 235 and g > 235 and b > 235:
            continue
        kept.append((r, g, b))

    if not kept:
        return "Blanco", "#F2F2F2"

    # Calcular mediana por canal (muy robusta frente a estampas pequeñas o marcas de agua)
    rs = sorted(p[0] for p in kept)
    gs = sorted(p[1] for p in kept)
    bs = sorted(p[2] for p in kept)
    mid = len(kept) // 2
    mr, mg, mb = rs[mid], gs[mid], bs[mid]

    # Mapear a la paleta fija (con umbral claro para Negro vs Gris frisa)
    best_name, best_hex = "Negro", "#111111"
    best_dist = 1e18
    for name, hx, (pr, pg, pb) in PALETTE:
        d = (mr - pr) ** 2 + (mg - pg) ** 2 + (mb - pb) ** 2
        if d < best_dist:
            best_dist = d
            best_name, best_hex = name, hx
    return best_name, best_hex


def pad_to_4_5(img: Image.Image) -> Image.Image:
    """Centra la imagen en un lienzo blanco con relación 4:5 (ancho:alto)."""
    rgb = img.convert("RGB")
    w, h = rgb.size
    target_ratio = 4.0 / 5.0
    cur_ratio = w / max(1, h)
    if cur_ratio > target_ratio:
        nw = w
        nh = int(round(w / target_ratio))
    else:
        nh = h
        nw = int(round(h * target_ratio))
    canvas = Image.new("RGB", (nw, nh), (255, 255, 255))
    canvas.paste(rgb, ((nw - w) // 2, (nh - h) // 2))
    return canvas


def save_webp(img: Image.Image, path: Path, max_w=None, max_h=None, quality=78, keep_alpha=False):
    path.parent.mkdir(parents=True, exist_ok=True)
    im = img.copy()
    if max_w or max_h:
        w, h = im.size
        scale = 1.0
        if max_w and w > max_w:
            scale = min(scale, max_w / w)
        if max_h and h > max_h:
            scale = min(scale, max_h / h)
        if scale < 1.0:
            im = im.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.Resampling.LANCZOS)
    if not keep_alpha and im.mode != "RGB":
        im = im.convert("RGB")
    im.save(path, "WEBP", quality=quality, method=4)


def find_grid_dy(page_info: dict) -> float:
    for im in page_info.get("images", []):
        x0, y0, x1, y1 = im.get("bbox", [0, 0, 0, 0])
        if x0 > -100 and (x1 - x0) > 650 and y0 > 200:
            return float(y0) - 277.0
    return 0.0


def find_print_info(page_info: dict):
    """Busca (filename, transform) de la estampa limpia (y0 < 300, no marca de agua ni grilla, repetido >= 3 veces)."""
    images = page_info.get("images", [])
    counts = Counter(im.get("xref") for im in images if im.get("xref"))
    candidates = []
    for im in images:
        xref = im.get("xref")
        x0, y0, x1, y1 = im.get("bbox", [0, 0, 0, 0])
        bw = x1 - x0
        bh = y1 - y0
        if y0 < 300 and x0 > -100 and bw < 900 and counts[xref] >= 3 and bw > 40 and bh > 20:
            # Excluir la grilla (que empieza cerca de 277 y ocupa > 650 ancho)
            if y0 > 200 and bw > 650:
                continue
            area = bw * bh
            candidates.append((area, xref, im.get("file")))
    if not candidates:
        return None, None
    candidates.sort(key=lambda t: t[0], reverse=True)
    return candidates[0][2], candidates[0][1]


def main():
    text_data = json.loads(TEXT_JSON.read_text(encoding="utf-8"))
    pages_by_num = {p["page"]: p for p in text_data["pages"]}
    designs_list = json.loads(DESIGNS_JSON.read_text(encoding="utf-8"))
    pricing = json.loads(PRICING_JSON.read_text(encoding="utf-8"))

    # Agrupar páginas por (brand, design) conservando orden de página
    groups = defaultdict(list)
    order = []
    for entry in sorted(designs_list, key=lambda e: int(e["page"])):
        key = (entry["brand"].strip(), entry["design"].strip())
        if key not in groups:
            order.append(key)
        groups[key].append(int(entry["page"]))

    print(f"Opening PDF: {PDF_PATH}")
    doc = pymupdf.open(str(PDF_PATH))

    DESIGN_IMG_DIR.mkdir(parents=True, exist_ok=True)
    PROD_IMG_DIR.mkdir(parents=True, exist_ok=True)

    products = []
    color_warnings = []
    prints_found = 0
    prints_missing = 0
    brand_counter = Counter()
    cat_counter = Counter()
    color_counter = Counter()

    total_designs = len(order)
    last_two_design_ids = set()

    # Pre-cachear sheet y print por página para no re-renderizar 6 veces
    for gi, (brand, design) in enumerate(order):
        page_nums = groups[(brand, design)]
        # Color1 = página impar primero
        page_nums_sorted = sorted(page_nums, key=lambda n: (0 if n % 2 == 1 else 1, n))
        first_page = min(page_nums)
        design_id = f"d{first_page:03d}"
        if gi >= total_designs - 2:
            last_two_design_ids.add(design_id)

        # Procesar cada color (una página por color)
        page_assets = []
        seen_colors = set()
        for pno in page_nums_sorted:
            pinfo = pages_by_num[pno]
            page = doc[pno - 1]
            dy = find_grid_dy(pinfo)

            # Recortar las 6 prendas
            crops = {}
            for g in GARMENTS:
                x0, y0, x1, y1 = g["rect"]
                clip = pymupdf.Rect(x0, y0 + dy, x1, y1 + dy) & page.rect
                pix = page.get_pixmap(clip=clip, dpi=170, alpha=False)
                im = Image.frombytes("RGB", [pix.width, pix.height], pix.samples)
                crops[g["slug"]] = im

            # Detectar color desde la celda de la Remera
            cname, chex = detect_garment_color(crops["remera"])
            if cname in seen_colors:
                color_warnings.append(f"WARNING color duplicado '{cname}' en diseño '{brand} - {design}' (páginas {page_nums_sorted})")
            seen_colors.add(cname)
            color_slug = slugify(cname)

            # Hoja del diseño (lookbook 900 px ancho)
            sheet_rel = f"img/designs/{design_id}-{color_slug}-sheet.webp"
            sheet_path = PUBLIC_DIR / sheet_rel
            full_pix = page.get_pixmap(dpi=120, alpha=False)
            full_im = Image.frombytes("RGB", [full_pix.width, full_pix.height], full_pix.samples)
            save_webp(full_im, sheet_path, max_w=900, quality=75)

            # Estampa limpia para 3D (respetando la rotación del transform en el PDF)
            print_rel = None
            pf_name, pf_xref = find_print_info(pinfo)
            if pf_name:
                src_print = IMG_DIR / pf_name
                if src_print.exists():
                    try:
                        rot = 0
                        for info in page.get_image_info(xrefs=True):
                            if info.get("xref") == pf_xref and info.get("bbox", [0, 999, 0, 999])[1] < 300:
                                a, b, c_, d_, _e, _f = info.get("transform", (1, 0, 0, 1, 0, 0))
                                if abs(b) > abs(a) and abs(c_) > abs(d_):
                                    rot = -90 if (b > 0 and c_ < 0) else 90
                                break
                        with Image.open(src_print) as pim:
                            pim = pim.convert("RGBA")
                            if rot:
                                pim = pim.rotate(rot, expand=True)
                            # Recortar margen transparente extra
                            bbox = pim.getbbox()
                            if bbox:
                                pim = pim.crop(bbox)
                            print_rel = f"img/designs/{design_id}-{color_slug}-print.webp"
                            save_webp(pim, PUBLIC_DIR / print_rel, max_w=512, max_h=512, quality=82, keep_alpha=True)
                            prints_found += 1
                    except Exception as e:
                        print(f"WARN print {pf_name} p{pno}: {e}")
                        prints_missing += 1
                else:
                    prints_missing += 1
            else:
                prints_missing += 1

            page_assets.append({
                "page": pno,
                "color_name": cname,
                "color_hex": chex,
                "color_slug": color_slug,
                "sheet": sheet_rel,
                "print": print_rel,
                "crops": crops,
            })

        # Crear los 6 productos de este diseño
        color_names_str = " y ".join(a["color_name"] for a in page_assets)
        for g in GARMENTS:
            pid = f"sf-{design_id}-{g['slug']}"
            prod_dir = PROD_IMG_DIR / pid
            colors_out = []
            images_out = []

            for a in page_assets:
                img_rel = f"img/products/{pid}/{a['color_slug']}.webp"
                thumb_rel = f"img/products/{pid}/{a['color_slug']}-thumb.webp"
                padded = pad_to_4_5(a["crops"][g["slug"]])
                save_webp(padded, PUBLIC_DIR / img_rel, max_h=800, quality=78)
                save_webp(padded, PUBLIC_DIR / thumb_rel, max_w=420, quality=75)

                colors_out.append({
                    "name": a["color_name"],
                    "hex": a["color_hex"],
                    "image": img_rel,
                    "thumb": thumb_rel,
                    "sheet": a["sheet"],
                    "print": a["print"],
                })
                images_out.append(img_rel)
                color_counter[a["color_name"]] += 1

            # Agregar la hoja del primer color al final de la galería
            if page_assets:
                images_out.append(page_assets[0]["sheet"])

            name = f"{g['label']} {brand} {design}"
            slug = slugify(name)
            price = int(pricing.get(g["category"], 40000))
            tags = []
            if design_id in last_two_design_ids:
                tags.append("nuevo")

            products.append({
                "id": pid,
                "slug": slug,
                "name": name,
                "brand": brand,
                "design": design,
                "designId": design_id,
                "category": g["category"],
                "price": price,
                "currency": "UYU",
                "colors": colors_out,
                "sizes": list(SIZES_DEFAULT),
                "images": images_out,
                "thumb": colors_out[0]["thumb"],
                "model3d": g["model3d"],
                "tags": tags,
                "page": first_page,
                "description": f"{g['label']} de {g['fabric']} con estampa {design} de {brand}. Disponible en {color_names_str}.",
            })
            brand_counter[brand] += 1
            cat_counter[g["category"]] += 1

        if (gi + 1) % 15 == 0 or (gi + 1) == total_designs:
            print(f"Built {gi + 1}/{total_designs} designs ({len(products)} products)")

    # Marcar 8 productos "destacado" variados en marca y categoría (determinístico)
    used_brands = set()
    used_cats = set()
    featured_ids = []
    # Primero uno de cada categoría y distinta marca
    for g in GARMENTS:
        for p in products:
            if p["category"] == g["category"] and p["brand"] not in used_brands and p["id"] not in featured_ids:
                p["tags"].append("destacado")
                featured_ids.append(p["id"])
                used_brands.add(p["brand"])
                used_cats.add(p["category"])
                break
    # Completar hasta 8 con marcas aún no usadas
    for p in products:
        if len(featured_ids) >= 8:
            break
        if p["brand"] not in used_brands and p["id"] not in featured_ids:
            p["tags"].append("destacado")
            featured_ids.append(p["id"])
            used_brands.add(p["brand"])

    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(json.dumps(products, ensure_ascii=False, indent=2), encoding="utf-8")

    # Verificar archivos faltantes
    missing_files = 0
    for p in products:
        for c in p["colors"]:
            for k in ("image", "thumb", "sheet", "print"):
                val = c.get(k)
                if val and not (PUBLIC_DIR / val).exists():
                    missing_files += 1

    print("\n=== BUILD SUMMARY ===")
    print(f"Designs: {total_designs}")
    print(f"Products: {len(products)}")
    print(f"Featured: {len(featured_ids)} -> {featured_ids}")
    print(f"New: {sum(1 for p in products if 'nuevo' in p['tags'])}")
    print(f"Prints found: {prints_found} | missing: {prints_missing}")
    print(f"Missing files: {missing_files}")
    print(f"Color warnings: {len(color_warnings)}")
    for w in color_warnings[:20]:
        print(" ", w)
    print("\nBy brand:", dict(brand_counter))
    print("By category:", dict(cat_counter))
    print("By color:", dict(color_counter))
    print(f"Saved: {OUT_JSON}")


if __name__ == "__main__":
    main()
