#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Cliente minimalista de Mercado Pago Uruguay (Checkout Pro) usando solo stdlib.
No guarda ni loguea el Access Token.
"""

import hashlib
import hmac
import json
import re
import ssl
import urllib.error
import urllib.request

MP_API_BASE = "https://api.mercadopago.com"
DEFAULT_TIMEOUT = 15
_TLS_CTX = ssl.create_default_context()


def _mp_request(method: str, path: str, access_token: str, body: dict | None = None, timeout: int = DEFAULT_TIMEOUT):
    if not str(path).startswith("/"):
        return 0, {"message": "Ruta de API inválida."}
    url = f"{MP_API_BASE}{path}"
    data = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Accept": "application/json",
    }
    if data is not None:
        headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=headers, method=method)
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
        return 0, {"message": "No se pudo conectar con Mercado Pago."}
    except Exception:
        return 0, {"message": "Error al comunicarse con Mercado Pago."}


def mp_get_user(access_token: str) -> dict:
    token = (access_token or "").strip()
    if not token:
        return {"ok": False, "error": "Ingresá un Access Token de Mercado Pago."}
    status, data = _mp_request("GET", "/users/me", token)
    if 200 <= status < 300:
        return {
            "ok": True,
            "id": data.get("id"),
            "nickname": data.get("nickname", ""),
            "email": data.get("email", ""),
            "site_id": data.get("site_id", ""),
            "country_id": data.get("country_id", ""),
            "is_test": "test" in str(data.get("nickname", "")).lower(),
        }
    msg = data.get("message") or data.get("error") or f"HTTP {status}"
    if status == 401:
        msg = "Access Token inválido o vencido. Verificá que copiaste la credencial correcta desde Mercado Pago Developers."
    return {"ok": False, "status": status, "error": msg}


def _build_mp_items(order: dict) -> list[dict]:
    """
    Convierte los ítems + descuento + envío + recargo en ítems UYU válidos (> 0)
    cuya suma coincide EXACTAMENTE con order['total'].
    """
    raw_items = order.get("items") or []
    subtotal = int(order.get("subtotal") or 0)
    discount = int(order.get("descuento") or 0)
    envio = int(order.get("envio") or 0)
    recargo = int(order.get("recargo") or 0)
    target_total = int(order.get("total") or 0)

    goods_target = max(1, subtotal - discount)
    factor = (goods_target / subtotal) if subtotal > 0 else 1.0

    mp_items = []
    running = 0
    for it in raw_items:
        qty = max(1, int(it.get("qty") or 1))
        orig_unit = int(it.get("unitPrice") or 0)
        adj_unit = max(1, int(round(orig_unit * factor)))
        title = str(it.get("name") or "Prenda")[:120]
        extra = " · ".join(x for x in (it.get("color"), f"Talle {it.get('size')}" if it.get("size") else "") if x)
        mp_items.append({
            "id": str(it.get("id") or "item"),
            "title": f"{title} ({extra})"[:120] if extra else title,
            "quantity": qty,
            "unit_price": float(adj_unit),
            "currency_id": "UYU",
        })
        running += adj_unit * qty

    if envio > 0:
        mp_items.append({
            "id": "envio",
            "title": "Envío a domicilio",
            "quantity": 1,
            "unit_price": float(envio),
            "currency_id": "UYU",
        })
        running += envio

    if recargo > 0:
        mp_items.append({
            "id": "recargo",
            "title": "Costo de financiación",
            "quantity": 1,
            "unit_price": float(recargo),
            "currency_id": "UYU",
        })
        running += recargo

    # Ajuste fino por redondeo (1-2 pesos) sobre un ítem con cantidad 1 o ítem de ajuste
    diff = target_total - running
    if diff != 0 and mp_items:
        adjusted = False
        for it in reversed(mp_items):
            if it["quantity"] == 1 and (it["unit_price"] + diff) >= 1:
                it["unit_price"] = float(int(round(it["unit_price"] + diff)))
                adjusted = True
                break
        if not adjusted and diff > 0:
            mp_items.append({
                "id": "ajuste",
                "title": "Ajuste de redondeo",
                "quantity": 1,
                "unit_price": float(diff),
                "currency_id": "UYU",
            })

    return mp_items


def _is_public_https(url: str) -> bool:
    u = (url or "").strip().lower()
    if not u.startswith("https://"):
        return False
    if "localhost" in u or "127.0.0.1" in u:
        return False
    return True


def mp_create_preference(access_token: str, order: dict, settings: dict, base_url: str) -> dict:
    token = (access_token or "").strip()
    if not token:
        return {"ok": False, "error": "Mercado Pago no está configurado todavía."}

    clean_base = (base_url or "").strip().rstrip("/")
    order_id = order["id"]
    customer = order.get("customer") or {}
    full_name = str(customer.get("nombre") or "").strip()
    name_parts = full_name.split(" ", 1)
    first_name = name_parts[0] if name_parts else "Cliente"
    last_name = name_parts[1] if len(name_parts) > 1 else ""

    store_name = (settings.get("store") or {}).get("name") or "STREETFLOW"
    descriptor = re.sub(r"[^A-Za-z0-9 ]", "", store_name)[:16].strip() or "STREETFLOW"

    order_token = str(order.get("accessToken") or "").strip()
    tok_qs = f"&t={order_token}" if order_token else ""

    body = {
        "items": _build_mp_items(order),
        "payer": {
            "name": first_name,
            "surname": last_name,
            "email": customer.get("email", ""),
        },
        "external_reference": order_id,
        "statement_descriptor": descriptor,
        "back_urls": {
            "success": f"{clean_base}/api/mp/return?order={order_id}&status=approved{tok_qs}",
            "pending": f"{clean_base}/api/mp/return?order={order_id}&status=pending{tok_qs}",
            "failure": f"{clean_base}/api/mp/return?order={order_id}&status=failure{tok_qs}",
        },
    }

    if _is_public_https(clean_base):
        body["auto_return"] = "approved"
        body["notification_url"] = f"{clean_base}/api/webhooks/mercadopago"

    status, data = _mp_request("POST", "/checkout/preferences", token, body=body)
    if 200 <= status < 300 and data.get("id"):
        return {
            "ok": True,
            "id": data.get("id"),
            "init_point": data.get("init_point"),
            "sandbox_init_point": data.get("sandbox_init_point"),
        }
    msg = data.get("message") or data.get("error") or f"Error HTTP {status}"
    causes = data.get("cause")
    if isinstance(causes, list) and causes:
        detail = causes[0].get("description") or causes[0].get("code")
        if detail:
            msg = f"{msg} ({detail})"
    return {"ok": False, "status": status, "error": msg}


def mp_get_payment(access_token: str, payment_id: str) -> dict:
    token = (access_token or "").strip()
    pid = re.sub(r"\D", "", str(payment_id or ""))
    if not token or not pid:
        return {"ok": False, "error": "Falta token o ID de pago."}
    status, data = _mp_request("GET", f"/v1/payments/{pid}", token)
    if 200 <= status < 300:
        return {
            "ok": True,
            "id": data.get("id"),
            "status": data.get("status"),
            "status_detail": data.get("status_detail"),
            "transaction_amount": data.get("transaction_amount"),
            "currency_id": data.get("currency_id"),
            "external_reference": data.get("external_reference"),
            "payment_type_id": data.get("payment_type_id"),
            "payment_method_id": data.get("payment_method_id"),
        }
    return {"ok": False, "status": status, "error": data.get("message") or f"HTTP {status}"}


def verify_mp_webhook_signature(x_signature: str, x_request_id: str, data_id: str, secret: str) -> bool:
    """Verifica firma HMAC-SHA256 de webhooks de Mercado Pago cuando hay secret configurado."""
    if not secret:
        return True
    if not x_signature or not data_id:
        return False
    ts = ""
    v1 = ""
    for part in x_signature.split(","):
        if "=" not in part:
            continue
        k, v = part.split("=", 1)
        k, v = k.strip(), v.strip()
        if k == "ts":
            ts = v
        elif k == "v1":
            v1 = v
    if not ts or not v1:
        return False
    manifest = f"id:{data_id};request-id:{x_request_id or ''};ts:{ts};"
    expected = hmac.new(secret.encode("utf-8"), manifest.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1)
