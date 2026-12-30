#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Cliente minimalista de Probador Virtual con IA (Virtual Try-On) usando solo stdlib.
Soporta:
  - FASHN AI API (https://api.fashn.ai/v1/run + polling /v1/status/<id>)
  - fal.ai FASHN v1.5 (https://fal.run/fal-ai/fashn/tryon/v1.5)
Envía la foto del cliente y la prenda en base64 data URI, por lo que funciona
tanto en producción HTTPS como en servidor local sin URL pública.
"""

import base64
import ipaddress
import json
import ssl
import time
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlparse

_TLS_CTX = ssl.create_default_context()

CATEGORY_TO_TRYON = {
    "Remeras": "tops",
    "Buzos": "tops",
    "Hoodies": "tops",
    "Camperas": "tops",
    "Joggers": "bottoms",
    "Shorts": "bottoms",
    "Pantalones": "bottoms",
}


def _is_safe_result_url(url: str) -> bool:
    u = str(url or "").strip()
    if u.startswith("data:image/") and ";base64," in u:
        return True
    parsed = urlparse(u)
    if parsed.scheme != "https" or not parsed.hostname:
        return False
    host = parsed.hostname.lower()
    if host in ("localhost", "127.0.0.1", "::1") or host.endswith(".local"):
        return False
    try:
        ip = ipaddress.ip_address(host)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False
    except ValueError:
        pass
    return True


def _http_json(method: str, url: str, headers: dict, body: dict | None = None, timeout: int = 30):
    if not str(url).startswith("https://"):
        return 0, {"message": "Solo se permiten conexiones HTTPS salientes."}
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req_headers = {"Accept": "application/json", **headers}
    if data is not None:
        req_headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=_TLS_CTX) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return resp.status, (json.loads(raw) if raw else {})
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            payload = json.loads(raw) if raw else {}
        except Exception:
            payload = {"message": raw[:240]}
        return e.code, payload
    except urllib.error.URLError:
        return 0, {"message": "No se pudo conectar con el servicio de IA."}
    except Exception:
        return 0, {"message": "Error de comunicación con el servicio de IA."}


def file_to_data_url(path: Path) -> str | None:
    if not path.is_file():
        return None
    raw = path.read_bytes()
    ext = path.suffix.lower().lstrip(".")
    mime = {
        "webp": "image/webp",
        "png": "image/png",
        "jpg": "image/jpeg",
        "jpeg": "image/jpeg",
    }.get(ext, "image/jpeg")
    b64 = base64.b64encode(raw).decode("ascii")
    return f"data:{mime};base64,{b64}"


def tryon_test_connection(provider: str, api_key: str) -> dict:
    key = (api_key or "").strip()
    prov = (provider or "fashn").strip().lower()
    if not key:
        return {"ok": False, "error": "Ingresá tu API Key de Probador IA."}

    if prov == "fashn":
        st, data = _http_json(
            "GET",
            "https://api.fashn.ai/v1/credits",
            headers={"Authorization": f"Bearer {key}"},
            timeout=15,
        )
        if 200 <= st < 300:
            credits = data.get("credits", data.get("total"))
            msg = "Conexión exitosa con FASHN AI"
            if credits is not None:
                msg += f" · Créditos disponibles: {credits}"
            return {"ok": True, "provider": "fashn", "message": msg, "credits": credits}
        err = data.get("message") or data.get("detail") or f"HTTP {st}"
        if st == 401:
            err = "API Key de FASHN AI inválida o sin permisos."
        return {"ok": False, "status": st, "error": str(err)}

    if prov == "fal":
        if ":" not in key and len(key) < 16:
            return {"ok": False, "error": "La API Key de fal.ai parece incompleta (formato esperado: key_id:key_secret)."}
        return {"ok": True, "provider": "fal", "message": "Credencial de fal.ai lista para usar en el probador."}

    return {"ok": False, "error": f"Proveedor no soportado: {prov}"}


def tryon_run(provider: str, api_key: str, model_data_url: str, garment_data_url: str, category: str = "Remeras") -> dict:
    key = (api_key or "").strip()
    prov = (provider or "fashn").strip().lower()
    if not key:
        return {"ok": False, "notConfigured": True, "error": "El Probador Virtual con IA no está disponible en este momento."}

    tryon_cat = CATEGORY_TO_TRYON.get(category, "auto")

    if prov == "fashn":
        st, data = _http_json(
            "POST",
            "https://api.fashn.ai/v1/run",
            headers={"Authorization": f"Bearer {key}"},
            body={
                "model_name": "tryon-v1.6",
                "inputs": {
                    "model_image": model_data_url,
                    "garment_image": garment_data_url,
                    "category": tryon_cat,
                    "mode": "balanced",
                },
            },
            timeout=25,
        )
        if not (200 <= st < 300) or not data.get("id"):
            err = data.get("message") or data.get("error") or data.get("detail") or f"Error FASHN HTTP {st}"
            return {"ok": False, "status": st, "error": str(err)}

        pred_id = str(data["id"])
        if not all(ch.isalnum() or ch in "-_" for ch in pred_id) or len(pred_id) > 120:
            return {"ok": False, "error": "Respuesta inválida del proveedor de IA."}
        deadline = time.time() + 65
        while time.time() < deadline:
            time.sleep(2.2)
            pst, pdata = _http_json(
                "GET",
                f"https://api.fashn.ai/v1/status/{pred_id}",
                headers={"Authorization": f"Bearer {key}"},
                timeout=15,
            )
            if not (200 <= pst < 300):
                continue
            status = str(pdata.get("status") or "").lower()
            if status == "completed":
                out = pdata.get("output")
                img_url = out[0] if isinstance(out, list) and out else (out if isinstance(out, str) else "")
                if img_url and _is_safe_result_url(img_url):
                    return {"ok": True, "resultUrl": img_url, "provider": "fashn"}
                return {"ok": False, "error": "La IA finalizó sin devolver una imagen válida."}
            if status in ("failed", "canceled", "cancelled"):
                err = pdata.get("error")
                if isinstance(err, dict):
                    err = err.get("message") or err.get("name")
                return {"ok": False, "error": str(err or "No se pudo generar la prueba con esa foto.")}
        return {"ok": False, "error": "La prueba virtual tardó demasiado. Intentá de nuevo en unos segundos."}

    if prov == "fal":
        st, data = _http_json(
            "POST",
            "https://fal.run/fal-ai/fashn/tryon/v1.5",
            headers={"Authorization": f"Key {key}"},
            body={
                "model_image": model_data_url,
                "garment_image": garment_data_url,
                "category": tryon_cat,
                "mode": "balanced",
            },
            timeout=65,
        )
        if 200 <= st < 300:
            images = data.get("images") or []
            img_url = images[0].get("url") if images and isinstance(images[0], dict) else ""
            if img_url and _is_safe_result_url(img_url):
                return {"ok": True, "resultUrl": img_url, "provider": "fal"}
            return {"ok": False, "error": "El servicio de IA respondió sin una imagen válida."}
        err = data.get("detail") or data.get("message") or f"Error fal.ai HTTP {st}"
        return {"ok": False, "status": st, "error": str(err)}

    return {"ok": False, "error": f"Proveedor de IA desconocido: {prov}"}
