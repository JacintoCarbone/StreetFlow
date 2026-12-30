import json
import os
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "pylib"))

import pymupdf  # noqa: E402
from PIL import Image  # noqa: E402

PDF_PATH = Path(r"c:\Users\juani\Downloads\BLACK MARKET.pdf")
OUT_DIR = ROOT / "_extract"
PAGES_DIR = OUT_DIR / "pages"
IMG_DIR = OUT_DIR / "img"
TEXT_JSON = OUT_DIR / "text.json"

MIN_DIM = 150
DECORATIVE_PAGE_THRESHOLD = 3


def save_xref_image(doc: pymupdf.Document, xref: int, out_dir: Path):
    base = doc.extract_image(xref)
    if not base:
        return None
    w, h = base.get("width", 0), base.get("height", 0)
    ext = base.get("ext", "png").lower()
    smask = base.get("smask", 0)

    if smask and smask > 0:
        try:
            pix_rgb = pymupdf.Pixmap(doc, xref)
            if pix_rgb.n - pix_rgb.alpha > 3:
                pix_rgb = pymupdf.Pixmap(pymupdf.csRGB, pix_rgb)
            if pix_rgb.alpha:
                pix_rgb = pymupdf.Pixmap(pix_rgb, 0)
            pix_mask = pymupdf.Pixmap(doc, smask)
            if pix_mask.width != pix_rgb.width or pix_mask.height != pix_rgb.height:
                # Fallback via Pillow resize
                rgb_img = Image.frombytes("RGB", [pix_rgb.width, pix_rgb.height], pix_rgb.samples)
                m_mode = "L" if pix_mask.n == 1 else "RGB"
                m_img = Image.frombytes(m_mode, [pix_mask.width, pix_mask.height], pix_mask.samples)
                if m_mode != "L":
                    m_img = m_img.convert("L")
                m_img = m_img.resize(rgb_img.size, Image.Resampling.BILINEAR)
                rgb_img.putalpha(m_img)
                out_path = out_dir / f"x{xref}.png"
                rgb_img.save(out_path, "PNG")
                return out_path.name, rgb_img.width, rgb_img.height, True
            pix = pymupdf.Pixmap(pix_rgb, pix_mask)
            out_path = out_dir / f"x{xref}.png"
            pix.save(str(out_path))
            return out_path.name, pix.width, pix.height, True
        except Exception as e:
            print(f"WARN smask failed xref={xref}: {e}")

    img_bytes = base.get("image")
    if ext not in ("png", "jpg", "jpeg", "webp"):
        try:
            pix = pymupdf.Pixmap(doc, xref)
            if pix.n - pix.alpha > 3:
                pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
            out_path = out_dir / f"x{xref}.png"
            pix.save(str(out_path))
            return out_path.name, pix.width, pix.height, bool(pix.alpha)
        except Exception as e:
            print(f"WARN fallback pixmap failed xref={xref}: {e}")
            return None

    ext_norm = "jpg" if ext == "jpeg" else ext
    out_path = out_dir / f"x{xref}.{ext_norm}"
    out_path.write_bytes(img_bytes)
    has_alpha = False
    if ext_norm == "png":
        try:
            with Image.open(out_path) as im:
                has_alpha = im.mode in ("RGBA", "LA") or ("transparency" in im.info)
        except Exception:
            pass
    return out_path.name, w, h, has_alpha


def main():
    PAGES_DIR.mkdir(parents=True, exist_ok=True)
    IMG_DIR.mkdir(parents=True, exist_ok=True)

    print(f"Opening PDF: {PDF_PATH}")
    doc = pymupdf.open(str(PDF_PATH))
    num_pages = len(doc)
    print(f"Total pages: {num_pages}")

    xref_meta = {}
    xref_pages = Counter()
    pages_data = []
    pages_with_text = 0
    total_text_spans = 0

    for pno in range(num_pages):
        page = doc[pno]
        rect = page.rect
        page_num = pno + 1

        # Render ~60 dpi preview
        render_path = PAGES_DIR / f"p{page_num:03d}.png"
        if not render_path.exists():
            pix = page.get_pixmap(dpi=60, alpha=False)
            pix.save(str(render_path))

        # Extract text dict
        tdict = page.get_text("dict")
        blocks_out = []
        page_span_count = 0
        for b in tdict.get("blocks", []):
            if b.get("type") != 0:
                continue
            lines_out = []
            for ln in b.get("lines", []):
                spans_out = []
                for sp in ln.get("spans", []):
                    txt = sp.get("text", "")
                    if not txt.strip():
                        continue
                    page_span_count += 1
                    spans_out.append({
                        "text": txt,
                        "bbox": [round(v, 2) for v in sp.get("bbox", [0, 0, 0, 0])],
                        "size": round(float(sp.get("size", 0)), 2),
                        "font": sp.get("font", ""),
                        "flags": int(sp.get("flags", 0)),
                        "color": f"#{int(sp.get('color', 0)) & 0xFFFFFF:06x}",
                    })
                if spans_out:
                    lines_out.append({
                        "bbox": [round(v, 2) for v in ln.get("bbox", [0, 0, 0, 0])],
                        "spans": spans_out,
                    })
            if lines_out:
                blocks_out.append({
                    "bbox": [round(v, 2) for v in b.get("bbox", [0, 0, 0, 0])],
                    "lines": lines_out,
                })
        if page_span_count > 0:
            pages_with_text += 1
            total_text_spans += page_span_count

        # Extract image placements
        seen_xrefs_on_page = set()
        imgs_out = []
        try:
            img_infos = page.get_image_info(xrefs=True)
        except Exception:
            img_infos = []

        for info in img_infos:
            xref = int(info.get("xref", 0) or 0)
            if xref <= 0:
                continue
            bbox = [round(v, 2) for v in info.get("bbox", [0, 0, 0, 0])]
            iw = int(info.get("width", 0) or 0)
            ih = int(info.get("height", 0) or 0)

            if xref not in xref_meta:
                res = save_xref_image(doc, xref, IMG_DIR)
                if res:
                    fname, rw, rh, has_alpha = res
                    xref_meta[xref] = {
                        "file": fname,
                        "width": rw or iw,
                        "height": rh or ih,
                        "has_alpha": has_alpha,
                    }
                else:
                    xref_meta[xref] = None

            meta = xref_meta.get(xref)
            if not meta:
                continue
            if xref not in seen_xrefs_on_page:
                seen_xrefs_on_page.add(xref)
                xref_pages[xref] += 1

            imgs_out.append({
                "xref": xref,
                "file": meta["file"],
                "bbox": bbox,
                "width": meta["width"],
                "height": meta["height"],
                "has_alpha": meta["has_alpha"],
            })

        pages_data.append({
            "page": page_num,
            "width": round(rect.width, 2),
            "height": round(rect.height, 2),
            "blocks": blocks_out,
            "images": imgs_out,
        })

        if page_num % 20 == 0 or page_num == num_pages:
            print(f"Processed {page_num}/{num_pages} pages (unique xrefs: {len(xref_meta)})")

    # Mark decorative images
    useful_xrefs = set()
    decorative_xrefs = set()
    for p in pages_data:
        for im in p["images"]:
            xref = im["xref"]
            small = im["width"] < MIN_DIM or im["height"] < MIN_DIM
            repeated = xref_pages[xref] > DECORATIVE_PAGE_THRESHOLD
            im["page_count"] = xref_pages[xref]
            im["decorative"] = bool(small or repeated)
            if im["decorative"]:
                decorative_xrefs.add(xref)
            else:
                useful_xrefs.add(xref)

    out_payload = {
        "source_pdf": str(PDF_PATH),
        "total_pages": num_pages,
        "pages_with_text": pages_with_text,
        "total_text_spans": total_text_spans,
        "unique_images_extracted": sum(1 for v in xref_meta.values() if v is not None),
        "useful_unique_images": len(useful_xrefs),
        "decorative_unique_images": len(decorative_xrefs),
        "pages": pages_data,
    }
    TEXT_JSON.write_text(json.dumps(out_payload, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n=== EXTRACTION SUMMARY ===")
    print(f"Total pages: {num_pages}")
    print(f"Pages with text: {pages_with_text}")
    print(f"Total text spans: {total_text_spans}")
    print(f"Unique images extracted: {out_payload['unique_images_extracted']}")
    print(f"Useful unique images: {len(useful_xrefs)}")
    print(f"Decorative unique images: {len(decorative_xrefs)}")
    print(f"Saved: {TEXT_JSON}")


if __name__ == "__main__":
    main()
