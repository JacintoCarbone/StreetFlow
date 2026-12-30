#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
StreetFlow Uruguay - Servidor local / web (solo stdlib)
Sirve archivos estáticos desde public/, gestiona configuración dinámica, catálogo,
panel de administración (#/admin), pedidos en SQLite y pagos con Mercado Pago Uruguay
(Checkout Pro real + Webhook + modo demo).
"""

import base64
import copy
import gzip
import hashlib
import hmac
import html
import json
import mimetypes
import os
import random
import re
import secrets
import sqlite3
import string
import sys
import threading
import time
import unicodedata
import uuid
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

from mp_client import mp_create_preference, mp_get_payment, mp_get_user, verify_mp_webhook_signature
from tryon_client import file_to_data_url, tryon_run, tryon_test_connection

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
DATA_DIR = BASE_DIR / "data"
PRODUCTS_FILE = PUBLIC_DIR / "data" / "products.json"
PRICING_FILE = BASE_DIR / "tools" / "pricing.json"
UPLOADS_DIR = PUBLIC_DIR / "img" / "uploads"

LEGACY_ORDERS_FILE = DATA_DIR / "orders.json"
DB_FILE = DATA_DIR / "store.db"
SETTINGS_FILE = DATA_DIR / "settings.json"
SECRETS_FILE = DATA_DIR / "secrets.json"

STATE_LOCK = threading.Lock()
SESSION_TTL_SECONDS = 24 * 3600
LOGIN_MAX_FAILS = 5
LOGIN_WINDOW_SECONDS = 300
LOGIN_FAILS: dict[str, list[float]] = {}
TRYON_HITS: dict[str, list[float]] = {}
TRYON_WINDOW_SECONDS = 3600

ALLOWED_ORDER_STATES = {"pendiente", "aprobado", "enviado", "entregado", "cancelado", "rechazado"}

CATEGORY_TO_MODEL3D = {
    "Remeras": "tshirt",
    "Buzos": "crewneck",
    "Hoodies": "hoodie",
    "Camperas": "ziphoodie",
    "Joggers": "jogger",
    "Shorts": "shorts",
    "Gorras": "cap",
    "Zapatillas": "sneaker",
    "Accesorios": "bag",
    "Pantalones": "pants",
}

DEFAULT_SETTINGS = {
    "store": {
        "name": "STREETFLOW",
        "tagline": "Drop urbano · Uruguay",
        "logoUrl": "",
        "heroSticker": "DROP 2026 · URUGUAY",
        "heroTitle": "Tu estilo.",
        "heroTitleAccent": "En la calle.",
        "heroSubtitle": "Explorá prendas urbanas filtrando por marca, color o talle. Combiná remeras, hoodies, joggers y camperas con envíos a todo Uruguay.",
        "marqueeText": "NUEVOS DROPS · ENVÍOS A TODO URUGUAY · 3 CUOTAS SIN INTERÉS · 10% OFF TRANSFERENCIA · ABITAB / REDPAGOS · CUPÓN STREET10",
    },
    "theme": {
        "bg": "#0B0B0C",
        "surface": "#141417",
        "text": "#F4F4F0",
        "accent": "#C6FF00",
        "secondary": "#FF3D7F",
    },
    "contact": {
        "phone": "099 123 456",
        "whatsapp": "59899123456",
        "email": "hola@streetflow.com.uy",
        "instagram": "@streetflow.uy",
        "address": "Av. 18 de Julio 1234, Centro, Montevideo",
        "hours": "Lun a Sáb de 11:00 a 20:00 hs",
        "showroomName": "Showroom Montevideo",
    },
    "commerce": {
        "currency": "UYU",
        "locale": "es-UY",
        "shippingCost": 250,
        "freeShippingFrom": 4500,
        "transferDiscountPct": 10,
        "comboDiscountPct": 10,
        "creditInstallments": {"1": 0.0, "3": 0.0, "6": 0.15},
        "coupons": [
            {"code": "STREET10", "percent": 10, "active": True},
        ],
        "bankInfo": {
            "titular": "StreetFlow Uruguay (Demo)",
            "banco": "BROU / Itaú (Demo)",
            "tipoCuenta": "Caja de Ahorro en $U",
            "cuenta": "001548291-00001",
        },
        "enabledMethods": {
            "mercadopago": True,
            "transferencia": True,
            "abitab": True,
            "efectivo": True,
            "debitoDemo": True,
            "creditoDemo": True,
        },
    },
    "mercadopago": {
        "mode": "sandbox",
        "publicKey": "",
        "publicBaseUrl": "",
    },
    "tryon": {
        "enabled": True,
        "provider": "fashn",
        "maxPerHour": 3,
    },
}

# MIME types explícitos
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("image/svg+xml", ".svg")


# --------------------------- Helpers de archivos ---------------------------

def _atomic_write_json(path: Path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp, path)


def _deep_merge(base: dict, override: dict) -> dict:
    out = copy.deepcopy(base)
    if not isinstance(override, dict):
        return out
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = copy.deepcopy(v)
    return out


def slugify(text: str) -> str:
    s = unicodedata.normalize("NFD", str(text or ""))
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    return re.sub(r"[^a-zA-Z0-9]+", "-", s.lower()).strip("-") or "prenda"


def load_settings() -> dict:
    if not SETTINGS_FILE.exists():
        return copy.deepcopy(DEFAULT_SETTINGS)
    try:
        saved = json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
        return _deep_merge(DEFAULT_SETTINGS, saved)
    except Exception:
        return copy.deepcopy(DEFAULT_SETTINGS)


def save_settings(settings: dict):
    merged = _deep_merge(DEFAULT_SETTINGS, settings)
    _atomic_write_json(SETTINGS_FILE, merged)
    return merged


def load_secrets() -> dict:
    if not SECRETS_FILE.exists():
        return {}
    try:
        return json.loads(SECRETS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_secrets(data: dict):
    _atomic_write_json(SECRETS_FILE, data)


def get_mp_token() -> str:
    env_tok = os.environ.get("MP_ACCESS_TOKEN", "").strip()
    if env_tok:
        return env_tok
    return str(load_secrets().get("mpAccessToken") or "").strip()


def get_mp_webhook_secret() -> str:
    env_sec = os.environ.get("MP_WEBHOOK_SECRET", "").strip()
    if env_sec:
        return env_sec
    return str(load_secrets().get("mpWebhookSecret") or "").strip()


def get_tryon_api_key() -> str:
    env_key = os.environ.get("TRYON_API_KEY", "").strip()
    if env_key:
        return env_key
    return str(load_secrets().get("tryonApiKey") or "").strip()


def mask_secret(val: str) -> str:
    s = str(val or "")
    if not s:
        return ""
    if len(s) <= 8:
        return "•" * len(s)
    return f"{s[:6]}••••{s[-4:]}"


def get_public_config() -> dict:
    s = load_settings()
    token = get_mp_token()
    tryon_key = get_tryon_api_key()
    tryon_cfg = s.get("tryon") or DEFAULT_SETTINGS["tryon"]
    commerce = s["commerce"]
    active_coupons = [
        {"code": str(c.get("code", "")).upper(), "percent": int(c.get("percent") or 0)}
        for c in (commerce.get("coupons") or [])
        if c.get("active") and c.get("code") and int(c.get("percent") or 0) > 0
    ]
    return {
        "store": s["store"],
        "theme": s["theme"],
        "contact": s["contact"],
        "commerce": {
            "currency": "UYU",
            "locale": "es-UY",
            "shippingCost": int(commerce.get("shippingCost") or 0),
            "freeShippingFrom": int(commerce.get("freeShippingFrom") or 0),
            "transferDiscountPct": int(commerce.get("transferDiscountPct") or 0),
            "comboDiscountPct": int(commerce.get("comboDiscountPct") or 0),
            "creditInstallments": commerce.get("creditInstallments") or {"1": 0.0, "3": 0.0, "6": 0.15},
            "coupons": active_coupons,
            "bankInfo": commerce.get("bankInfo") or DEFAULT_SETTINGS["commerce"]["bankInfo"],
            "enabledMethods": commerce.get("enabledMethods") or DEFAULT_SETTINGS["commerce"]["enabledMethods"],
        },
        "mercadopago": {
            "configured": bool(token),
            "mode": s["mercadopago"].get("mode", "sandbox"),
            "publicKey": s["mercadopago"].get("publicKey", ""),
            "enabled": bool((commerce.get("enabledMethods") or {}).get("mercadopago", True)),
        },
        "tryon": {
            "enabled": bool(tryon_cfg.get("enabled", True)),
            "configured": bool(tryon_key),
            "provider": str(tryon_cfg.get("provider") or "fashn"),
            "maxPerHour": max(1, int(tryon_cfg.get("maxPerHour") or 3)),
        },
        # Campos de compatibilidad con la versión anterior
        "paymentProvider": "mercadopago" if token else "simulado",
        "currency": "UYU",
        "locale": "es-UY",
        "shippingCost": int(commerce.get("shippingCost") or 0),
        "freeShippingFrom": int(commerce.get("freeShippingFrom") or 0),
        "transferDiscountPct": int(commerce.get("transferDiscountPct") or 0),
        "comboDiscountPct": int(commerce.get("comboDiscountPct") or 0),
        "creditInstallments": commerce.get("creditInstallments") or {"1": 0.0, "3": 0.0, "6": 0.15},
        "coupons": [c["code"] for c in active_coupons],
        "bankInfo": commerce.get("bankInfo") or DEFAULT_SETTINGS["commerce"]["bankInfo"],
    }


def load_products() -> list:
    if not PRODUCTS_FILE.exists():
        return []
    try:
        data = json.loads(PRODUCTS_FILE.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "products" in data:
            return data["products"]
        return data if isinstance(data, list) else []
    except Exception:
        return []


def save_products(products: list):
    _atomic_write_json(PRODUCTS_FILE, products)


# ------------------------------- SQLite Pedidos ----------------------------

def _db_conn():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_FILE), timeout=10)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    with STATE_LOCK:
        with _db_conn() as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS orders (
                    id TEXT PRIMARY KEY,
                    fecha TEXT,
                    estado TEXT,
                    total INTEGER,
                    payment_method TEXT,
                    mp_preference_id TEXT,
                    mp_payment_id TEXT,
                    mp_status TEXT,
                    access_token TEXT,
                    payload_json TEXT
                )
                """
            )
            # Migración suave si la tabla orders ya existía sin access_token
            cols = {r["name"] for r in conn.execute("PRAGMA table_info(orders)").fetchall()}
            if "access_token" not in cols:
                conn.execute("ALTER TABLE orders ADD COLUMN access_token TEXT")

            # Sesiones persistentes de admin (sobreviven reinicios del servidor)
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS admin_sessions (
                    token TEXT PRIMARY KEY,
                    expires_at REAL NOT NULL
                )
                """
            )
            conn.execute("DELETE FROM admin_sessions WHERE expires_at < ?", (time.time(),))
            conn.commit()

            # Migrar pedidos previos desde data/orders.json si existen
            if LEGACY_ORDERS_FILE.exists():
                try:
                    legacy = json.loads(LEGACY_ORDERS_FILE.read_text(encoding="utf-8"))
                    if isinstance(legacy, list):
                        for o in legacy:
                            if not isinstance(o, dict) or not o.get("id"):
                                continue
                            pay = o.get("payment") or {}
                            tok = o.get("accessToken") or secrets.token_urlsafe(18)
                            clean_o = {k: v for k, v in o.items() if k != "accessToken"}
                            conn.execute(
                                """
                                INSERT OR IGNORE INTO orders
                                (id, fecha, estado, total, payment_method, mp_preference_id, mp_payment_id, mp_status, access_token, payload_json)
                                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                                """,
                                (
                                    o["id"],
                                    o.get("fecha", ""),
                                    o.get("estado", "pendiente"),
                                    int(o.get("total") or 0),
                                    pay.get("metodo", ""),
                                    pay.get("mpPreferenceId"),
                                    pay.get("mpPaymentId"),
                                    pay.get("mpStatus"),
                                    tok,
                                    json.dumps(clean_o, ensure_ascii=False),
                                ),
                            )
                        conn.commit()
                except Exception:
                    pass

            # Asegurar que pedidos viejos sin token tengan uno asignado
            missing = conn.execute("SELECT id FROM orders WHERE access_token IS NULL OR access_token = ''").fetchall()
            for r in missing:
                conn.execute("UPDATE orders SET access_token = ? WHERE id = ?", (secrets.token_urlsafe(18), r["id"]))
            if missing:
                conn.commit()


def db_insert_order(order: dict, access_token: str | None = None):
    pay = order.get("payment") or {}
    clean_order = {k: v for k, v in order.items() if k != "accessToken"}
    with _db_conn() as conn:
        if not access_token:
            row = conn.execute("SELECT access_token FROM orders WHERE id = ?", (order["id"],)).fetchone()
            access_token = (row["access_token"] if row and row["access_token"] else None) or order.get("accessToken") or secrets.token_urlsafe(18)
        conn.execute(
            """
            INSERT OR REPLACE INTO orders
            (id, fecha, estado, total, payment_method, mp_preference_id, mp_payment_id, mp_status, access_token, payload_json)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                clean_order["id"],
                clean_order.get("fecha", ""),
                clean_order.get("estado", "pendiente"),
                int(clean_order.get("total") or 0),
                pay.get("metodo", ""),
                pay.get("mpPreferenceId"),
                pay.get("mpPaymentId"),
                pay.get("mpStatus"),
                access_token,
                json.dumps(clean_order, ensure_ascii=False),
            ),
        )
        conn.commit()
    return access_token


def db_get_order(oid: str) -> dict | None:
    with _db_conn() as conn:
        row = conn.execute("SELECT payload_json FROM orders WHERE id = ?", (oid,)).fetchone()
        if not row:
            return None
        return json.loads(row["payload_json"])


def db_get_order_with_token(oid: str) -> tuple[dict | None, str]:
    with _db_conn() as conn:
        row = conn.execute("SELECT payload_json, access_token FROM orders WHERE id = ?", (oid,)).fetchone()
        if not row:
            return None, ""
        return json.loads(row["payload_json"]), str(row["access_token"] or "")


def db_list_orders() -> list[dict]:
    with _db_conn() as conn:
        rows = conn.execute("SELECT payload_json FROM orders ORDER BY fecha DESC").fetchall()
        return [json.loads(r["payload_json"]) for r in rows]


def db_existing_order_ids() -> set[str]:
    with _db_conn() as conn:
        rows = conn.execute("SELECT id FROM orders").fetchall()
        return {r["id"] for r in rows}


# ------------------------------- Auth Admin --------------------------------

def _hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    if not salt_hex:
        salt_hex = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 120_000)
    return dk.hex(), salt_hex


def has_admin_password() -> bool:
    sec = load_secrets()
    return bool(sec.get("adminPasswordHash") and sec.get("adminSalt"))


def verify_admin_password(password: str) -> bool:
    sec = load_secrets()
    h = sec.get("adminPasswordHash")
    s = sec.get("adminSalt")
    if not h or not s:
        return False
    calc, _ = _hash_password(password, s)
    return hmac.compare_digest(calc, h)


def create_session() -> str:
    now = time.time()
    token = secrets.token_urlsafe(32)
    with _db_conn() as conn:
        conn.execute("DELETE FROM admin_sessions WHERE expires_at < ?", (now,))
        conn.execute(
            "INSERT OR REPLACE INTO admin_sessions (token, expires_at) VALUES (?, ?)",
            (token, now + SESSION_TTL_SECONDS),
        )
        conn.commit()
    return token


def is_valid_session(token: str | None) -> bool:
    if not token:
        return False
    now = time.time()
    with _db_conn() as conn:
        row = conn.execute("SELECT expires_at FROM admin_sessions WHERE token = ?", (token,)).fetchone()
        if not row or float(row["expires_at"]) < now:
            if row:
                conn.execute("DELETE FROM admin_sessions WHERE token = ?", (token,))
                conn.commit()
            return False
    return True


def revoke_session(token: str | None):
    if not token:
        return
    with _db_conn() as conn:
        conn.execute("DELETE FROM admin_sessions WHERE token = ?", (token,))
        conn.commit()


def revoke_other_sessions(keep_token: str | None):
    with _db_conn() as conn:
        if keep_token:
            conn.execute("DELETE FROM admin_sessions WHERE token != ?", (keep_token,))
        else:
            conn.execute("DELETE FROM admin_sessions")
        conn.commit()


def _extract_bearer(handler) -> str:
    auth = handler.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return ""


# --------------------------- Validaciones Pago -----------------------------

def luhn_check(digits: str) -> bool:
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    total = 0
    for i, ch in enumerate(digits[::-1]):
        n = int(ch)
        if i % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return total % 10 == 0


def detect_card_brand(digits: str) -> str:
    if re.match(r"^(527572|530570|518965|6042)", digits):
        return "OCA"
    if re.match(r"^589657", digits):
        return "Creditel"
    if re.match(r"^589562", digits):
        return "Líder"
    if re.match(r"^3[47]", digits):
        return "Amex"
    if re.match(r"^4", digits):
        return "Visa"
    if re.match(r"^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)", digits):
        return "Mastercard"
    if re.match(r"^(50|5[6-9]|6\d)", digits):
        return "Maestro"
    return "Desconocida"


def validate_email(email: str) -> bool:
    return bool(re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email or ""))


def generate_order_id(existing_ids: set[str]) -> str:
    alphabet = string.ascii_uppercase + string.digits
    while True:
        oid = "SF-" + "".join(random.choices(alphabet, k=6))
        if oid not in existing_ids:
            return oid


def _derive_base_url(handler, settings: dict) -> str:
    configured = str((settings.get("mercadopago") or {}).get("publicBaseUrl") or "").strip().rstrip("/")
    if configured:
        return configured
    host = handler.headers.get("Host") or "localhost:8080"
    proto = handler.headers.get("X-Forwarded-Proto") or "http"
    return f"{proto}://{host}"


def process_checkout(payload: dict, base_url: str):
    """
    Valida el pedido, recalcula precios desde products.json + settings.json y procesa el pago.
    Nunca guarda ni loguea número completo de tarjeta ni CVV.
    """
    settings = load_settings()
    commerce = settings["commerce"]
    contact = settings["contact"]
    enabled = commerce.get("enabledMethods") or {}
    mp_token = get_mp_token()
    mp_mode = (settings.get("mercadopago") or {}).get("mode", "sandbox")

    shipping_cost_cfg = int(commerce.get("shippingCost") or 0)
    free_shipping_from = int(commerce.get("freeShippingFrom") or 0)
    transfer_disc_pct = int(commerce.get("transferDiscountPct") or 0)
    raw_inst = commerce.get("creditInstallments") or {"1": 0.0, "3": 0.0, "6": 0.15}
    installments = {int(k): float(v) for k, v in raw_inst.items()}
    coupons_map = {
        str(c.get("code", "")).upper(): c
        for c in (commerce.get("coupons") or [])
        if c.get("active") and c.get("code")
    }
    bank_info = commerce.get("bankInfo") or DEFAULT_SETTINGS["commerce"]["bankInfo"]

    errors = {}
    customer = payload.get("customer") or {}
    shipping = payload.get("shipping") or {}
    items = payload.get("items") or []
    payment = payload.get("payment") or {}
    coupon_code = (payload.get("coupon") or "").strip().upper()

    nombre = str(customer.get("nombre") or "").strip()
    email = str(customer.get("email") or "").strip()
    telefono = str(customer.get("telefono") or "").strip()
    ci = re.sub(r"\D", "", str(customer.get("ci") or customer.get("dni") or ""))

    if len(nombre) < 3:
        errors["customer.nombre"] = "Ingresá tu nombre completo."
    if not validate_email(email):
        errors["customer.email"] = "Ingresá un email válido."
    if len(re.sub(r"\D", "", telefono)) < 8:
        errors["customer.telefono"] = "Ingresá un teléfono válido."
    if not (7 <= len(ci) <= 8):
        errors["customer.ci"] = "Ingresá una Cédula de Identidad válida (7 u 8 dígitos)."

    ship_method = str(shipping.get("metodo") or "").strip().lower()
    if ship_method not in ("envio", "retiro"):
        errors["shipping.metodo"] = "Elegí envío a domicilio o retiro en local."

    direccion = str(shipping.get("direccion") or "").strip()
    ciudad = str(shipping.get("ciudad") or "").strip()
    departamento = str(shipping.get("departamento") or shipping.get("provincia") or "").strip()
    cp = str(shipping.get("cp") or "").strip()
    if ship_method == "envio":
        if len(direccion) < 4:
            errors["shipping.direccion"] = "Ingresá tu dirección."
        if len(ciudad) < 2:
            errors["shipping.ciudad"] = "Ingresá tu ciudad o barrio."
        if len(departamento) < 2:
            errors["shipping.departamento"] = "Elegí tu departamento."
        if len(cp) < 4:
            errors["shipping.cp"] = "Ingresá tu código postal."

    products = load_products()
    prod_map = {p["id"]: p for p in products if isinstance(p, dict) and "id" in p}
    if not isinstance(items, list) or len(items) == 0:
        errors["items"] = "El carrito está vacío."

    clean_items = []
    subtotal = 0
    requested_stock: dict[tuple[str, str], int] = {}
    if isinstance(items, list):
        for idx, it in enumerate(items):
            if not isinstance(it, dict):
                errors[f"items.{idx}"] = "Ítem inválido."
                continue
            pid = str(it.get("id") or "")
            prod = prod_map.get(pid)
            if not prod:
                errors[f"items.{idx}"] = f"Producto no encontrado: {pid}"
                continue
            try:
                qty = int(it.get("qty"))
            except Exception:
                qty = 0
            if not (1 <= qty <= 10):
                errors[f"items.{idx}.qty"] = "La cantidad debe ser entre 1 y 10."
                continue
            size = str(it.get("size") or "").strip()
            allowed_sizes = prod.get("sizes") or []
            if allowed_sizes and size not in allowed_sizes:
                errors[f"items.{idx}.size"] = f"Talle inválido para {prod.get('name', pid)}."
                continue
            stock_map = prod.get("stock")
            if isinstance(stock_map, dict) and size in stock_map:
                avail = max(0, int(stock_map.get(size) or 0))
                need = requested_stock.get((pid, size), 0) + qty
                if avail <= 0:
                    errors[f"items.{idx}.stock"] = f"Sin stock en talle {size} para {prod.get('name', pid)}."
                    continue
                if need > avail:
                    errors[f"items.{idx}.stock"] = f"Solo quedan {avail} unidad(es) en talle {size} de {prod.get('name', pid)}."
                    continue
                requested_stock[(pid, size)] = need
            color = str(it.get("color") or "").strip()
            if not color and prod.get("colors"):
                color = prod["colors"][0].get("name", "")
            unit_price = int(prod.get("price") or 0)
            if unit_price <= 0:
                errors[f"items.{idx}.price"] = f"El producto {prod.get('name', pid)} no tiene precio válido."
                continue
            line_total = unit_price * qty
            subtotal += line_total
            clean_items.append({
                "id": pid,
                "name": prod.get("name", ""),
                "brand": prod.get("brand", ""),
                "color": color,
                "size": size,
                "qty": qty,
                "unitPrice": unit_price,
                "lineTotal": line_total,
                "thumb": prod.get("thumb", ""),
            })

    pay_method = str(payment.get("metodo") or "").strip().lower()
    if pay_method not in ("debito", "credito", "mercadopago", "transferencia", "abitab", "efectivo"):
        errors["payment.metodo"] = "Método de pago inválido."
    else:
        enabled_map = {
            "mercadopago": "mercadopago",
            "transferencia": "transferencia",
            "abitab": "abitab",
            "efectivo": "efectivo",
            "debito": "debitoDemo",
            "credito": "creditoDemo",
        }
        if not enabled.get(enabled_map[pay_method], True):
            errors["payment.metodo"] = "Ese medio de pago está deshabilitado actualmente."

    if pay_method == "efectivo" and ship_method != "retiro":
        errors["payment.metodo"] = "El pago en efectivo solo está disponible para retiro en local."

    cuotas = payment.get("cuotas")
    if pay_method == "debito":
        if cuotas not in (None, "", 1, "1"):
            errors["payment.cuotas"] = "La tarjeta de débito no admite cuotas."
        cuotas_num = 1
    elif pay_method == "credito":
        try:
            cuotas_num = int(cuotas) if cuotas not in (None, "") else 1
        except Exception:
            cuotas_num = 0
        if cuotas_num not in installments:
            errors["payment.cuotas"] = "Cantidad de cuotas no disponible."
    else:
        cuotas_num = 1

    card_brand = None
    card_last4 = None
    if pay_method in ("debito", "credito"):
        card = payment.get("card") or {}
        card_digits = re.sub(r"\D", "", str(card.get("number") or ""))
        card_name = str(card.get("name") or "").strip()
        card_exp = str(card.get("exp") or "").strip()
        card_cvv = re.sub(r"\D", "", str(card.get("cvv") or ""))

        if not luhn_check(card_digits):
            errors["payment.card.number"] = "Número de tarjeta inválido."
        else:
            card_brand = detect_card_brand(card_digits)
            card_last4 = card_digits[-4:]

        if len(card_name) < 3:
            errors["payment.card.name"] = "Ingresá el nombre tal como figura en la tarjeta."

        m = re.match(r"^(\d{2})\s*/\s*(\d{2}|\d{4})$", card_exp)
        if not m:
            errors["payment.card.exp"] = "Formato inválido (MM/AA)."
        else:
            mm = int(m.group(1))
            yy = int(m.group(2))
            if yy < 100:
                yy += 2000
            now_dt = datetime.now()
            if not (1 <= mm <= 12):
                errors["payment.card.exp"] = "Mes de vencimiento inválido."
            elif (yy < now_dt.year) or (yy == now_dt.year and mm < now_dt.month):
                errors["payment.card.exp"] = "La tarjeta está vencida."

        expected_cvv_len = 4 if card_brand == "Amex" else 3
        if len(card_cvv) != expected_cvv_len:
            errors["payment.card.cvv"] = f"El código de seguridad debe tener {expected_cvv_len} dígitos."

    if errors:
        return 400, {"ok": False, "errores": errors}

    # Descuentos (combo conjunto + cupón + transferencia), envío y recargo
    combo_disc_pct = int(commerce.get("comboDiscountPct") or 0)
    discount = 0
    discount_details = []

    if combo_disc_pct > 0 and clean_items:
        by_design: dict[str, set[str]] = {}
        for it in clean_items:
            p = prod_map.get(it["id"])
            did = str((p or {}).get("designId") or "").strip()
            if did:
                by_design.setdefault(did, set()).add(it["id"])
        combo_designs = {did for did, pids in by_design.items() if len(pids) >= 2}
        if combo_designs:
            combo_base = sum(
                it["lineTotal"]
                for it in clean_items
                if str((prod_map.get(it["id"]) or {}).get("designId") or "").strip() in combo_designs
            )
            combo_disc = round(combo_base * combo_disc_pct / 100)
            if combo_disc > 0:
                discount += combo_disc
                discount_details.append({"label": f"{combo_disc_pct}% OFF Combo Conjunto", "amount": combo_disc})

    if coupon_code:
        cinfo = coupons_map.get(coupon_code)
        if not cinfo:
            return 400, {"ok": False, "errores": {"coupon": "El cupón ingresado no es válido o está inactivo."}}
        pct = int(cinfo.get("percent") or 0)
        c_disc = round(max(0, subtotal - discount) * pct / 100)
        discount += c_disc
        discount_details.append({"label": f"{pct}% OFF (cupón {coupon_code})", "amount": c_disc})

    after_promos = max(0, subtotal - discount)
    if pay_method == "transferencia" and transfer_disc_pct > 0:
        transfer_disc = round(after_promos * transfer_disc_pct / 100)
        discount += transfer_disc
        discount_details.append({"label": f"{transfer_disc_pct}% OFF por transferencia", "amount": transfer_disc})

    shipping_cost = 0
    if ship_method == "envio":
        shipping_cost = 0 if (free_shipping_from > 0 and subtotal >= free_shipping_from) else shipping_cost_cfg

    surcharge = 0
    if pay_method == "credito" and cuotas_num in installments:
        rate = installments[cuotas_num]
        if rate > 0:
            surcharge = round((subtotal - discount + shipping_cost) * rate)

    total = max(0, subtotal - discount + shipping_cost + surcharge)

    estado = "aprobado"
    provider = "simulado"
    instructions = None
    redirect_url = None
    mp_real = False

    if pay_method in ("debito", "credito"):
        if card_last4 == "0002":
            return 402, {"ok": False, "estado": "rechazado", "motivo": "Fondos insuficientes. Probá con otro medio de pago o tarjeta."}
        if card_last4 == "0069":
            return 402, {"ok": False, "estado": "rechazado", "motivo": "Tarjeta vencida o bloqueada por el banco emisor."}
        estado = "aprobado"
    elif pay_method == "mercadopago":
        card_brand = "Mercado Pago"
        if mp_token:
            estado = "pendiente"
            provider = "mercadopago"
            mp_real = True
        else:
            estado = "aprobado"
    elif pay_method == "transferencia":
        estado = "pendiente"
        instructions = {
            "tipo": "transferencia",
            "mensaje": "Realizá la transferencia por el total exacto y conservá el comprobante.",
            **bank_info,
        }
    elif pay_method == "abitab":
        estado = "pendiente"
        pay_code = "SF-COB-" + "".join(random.choices(string.digits, k=6))
        instructions = {
            "tipo": "abitab",
            "mensaje": "Presentá este código de cobranza en cualquier local Abitab o Redpagos de todo el país.",
            "codigo": pay_code,
            "redes": "Abitab / Redpagos",
            "titular": bank_info.get("titular") or settings["store"]["name"],
        }
    elif pay_method == "efectivo":
        estado = "pendiente"
        instructions = {
            "tipo": "efectivo",
            "mensaje": "Abonás en efectivo ($U) al retirar tu pedido por el local (presentá tu número de pedido).",
            "direccion": f"{contact.get('showroomName', 'Showroom')} - {contact.get('address', '')}",
            "horario": contact.get("hours", ""),
        }

    order_token = secrets.token_urlsafe(18)
    with STATE_LOCK:
        # Re-verificar y descontar stock de forma atómica si hay productos con stock controlado
        if requested_stock:
            fresh_products = load_products()
            fresh_map = {p["id"]: p for p in fresh_products if isinstance(p, dict) and "id" in p}
            stock_errors = {}
            for (pid, size), need in requested_stock.items():
                p = fresh_map.get(pid)
                smap = p.get("stock") if p else None
                if isinstance(smap, dict) and size in smap:
                    avail = max(0, int(smap.get(size) or 0))
                    if need > avail:
                        stock_errors[f"stock.{pid}.{size}"] = f"Stock insuficiente en talle {size} para {p.get('name', pid)}."
            if stock_errors:
                return 400, {"ok": False, "errores": stock_errors}
            for (pid, size), need in requested_stock.items():
                p = fresh_map.get(pid)
                if p and isinstance(p.get("stock"), dict) and size in p["stock"]:
                    p["stock"][size] = max(0, int(p["stock"][size]) - need)
            save_products(fresh_products)

        existing_ids = db_existing_order_ids()
        order_id = generate_order_id(existing_ids)
        showroom_label = f"{contact.get('showroomName', 'Showroom')} — {contact.get('address', 'Montevideo')}".strip(" —")
        order = {
            "id": order_id,
            "fecha": datetime.now(timezone.utc).astimezone().isoformat(),
            "estado": estado,
            "provider": provider,
            "currency": "UYU",
            "items": clean_items,
            "subtotal": subtotal,
            "descuento": discount,
            "descuentosDetalle": discount_details,
            "envio": shipping_cost,
            "recargo": surcharge,
            "total": total,
            "coupon": coupon_code or None,
            "notas": "",
            "customer": {
                "nombre": nombre,
                "email": email,
                "telefono": telefono,
                "ci": ci,
            },
            "shipping": {
                "metodo": ship_method,
                "direccion": direccion if ship_method == "envio" else showroom_label,
                "ciudad": ciudad if ship_method == "envio" else "Montevideo",
                "departamento": departamento if ship_method == "envio" else "Montevideo",
                "cp": cp if ship_method == "envio" else "11100",
            },
            "payment": {
                "metodo": pay_method,
                "marca": card_brand,
                "last4": card_last4,
                "cuotas": cuotas_num,
                "valorCuota": round(total / cuotas_num) if cuotas_num > 1 else total,
                "instrucciones": instructions,
                "mpMode": mp_mode if mp_real else None,
            },
        }
        db_insert_order(order, access_token=order_token)

    if mp_real:
        order_for_mp = {**order, "accessToken": order_token}
        pref = mp_create_preference(mp_token, order_for_mp, settings, base_url)
        if not pref.get("ok"):
            return 502, {"ok": False, "error": f"Error de Mercado Pago: {pref.get('error', 'No se pudo iniciar el pago.')}"}
        redirect_url = pref["sandbox_init_point"] if mp_mode == "sandbox" else pref["init_point"]
        with STATE_LOCK:
            order["payment"]["mpPreferenceId"] = pref["id"]
            order["payment"]["mpInitPoint"] = redirect_url
            db_insert_order(order, access_token=order_token)

    resp = {"ok": True, "order": order, "orderToken": order_token}
    if redirect_url:
        resp["redirectUrl"] = redirect_url
        resp["mpReal"] = True
    return 200, resp


def _map_mp_status(mp_status: str) -> str:
    st = (mp_status or "").lower()
    if st == "approved":
        return "aprobado"
    if st in ("pending", "in_process", "authorized"):
        return "pendiente"
    if st in ("rejected", "cancelled", "refunded", "charged_back"):
        return "rechazado"
    return "pendiente"


def _sync_mp_payment(order_id: str | None, payment_id: str | None):
    token = get_mp_token()
    if not token or not payment_id:
        return
    pay = mp_get_payment(token, payment_id)
    if not pay.get("ok"):
        return
    ext_ref = pay.get("external_reference") or order_id
    if not ext_ref:
        return
    with STATE_LOCK:
        order = db_get_order(ext_ref)
        if not order:
            return
        if order_id and order_id != ext_ref:
            return
        order["estado"] = _map_mp_status(pay.get("status"))
        order["payment"]["mpPaymentId"] = str(pay.get("id"))
        order["payment"]["mpStatus"] = pay.get("status")
        order["payment"]["mpStatusDetail"] = pay.get("status_detail")
        order["payment"]["mpMethod"] = pay.get("payment_method_id")
        db_insert_order(order)


# ---------------------------- Uploads y Productos --------------------------

def _detect_image_magic(raw: bytes) -> str | None:
    if raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if raw.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "webp"
    return None


def handle_upload(payload: dict):
    filename = str(payload.get("filename") or "image.png")
    data_url = str(payload.get("dataUrl") or "")
    m = re.match(r"^data:image/(png|jpeg|jpg|webp);base64,(.+)$", data_url, re.S | re.I)
    if not m:
        return 400, {"ok": False, "error": "Formato de imagen inválido (usá PNG, JPG o WebP; SVG no permitido por seguridad)."}
    b64 = m.group(2)
    try:
        raw = base64.b64decode(b64, validate=True)
    except Exception:
        return 400, {"ok": False, "error": "No se pudo decodificar la imagen."}
    if len(raw) == 0 or len(raw) > 8 * 1024 * 1024:
        return 400, {"ok": False, "error": "La imagen debe pesar menos de 8 MB."}
    detected_ext = _detect_image_magic(raw)
    if not detected_ext:
        return 400, {"ok": False, "error": "El archivo no corresponde a una imagen PNG, JPG o WebP válida."}
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    out_name = f"{uuid.uuid4().hex[:12]}.{detected_ext}"
    (UPLOADS_DIR / out_name).write_bytes(raw)
    _ = filename
    return 200, {"ok": True, "path": f"img/uploads/{out_name}"}


def _parse_stock_map(raw_stock, sizes: list[str]) -> dict[str, int] | None:
    if raw_stock is None or raw_stock == "":
        return None
    out: dict[str, int] = {}
    if isinstance(raw_stock, str):
        for chunk in raw_stock.split(","):
            if ":" not in chunk:
                continue
            k, v = chunk.split(":", 1)
            k = k.strip()
            if not k:
                continue
            try:
                out[k] = max(0, int(v.strip()))
            except ValueError:
                continue
    elif isinstance(raw_stock, dict):
        for k, v in raw_stock.items():
            key = str(k).strip()
            if not key:
                continue
            try:
                out[key] = max(0, int(v))
            except (TypeError, ValueError):
                continue
    # Filtrar solo talles válidos si hay talles definidos
    if sizes:
        out = {k: v for k, v in out.items() if k in sizes}
    return out or None


def sanitize_product_payload(payload: dict, existing: dict | None = None) -> tuple[dict | None, str | None]:
    name = str(payload.get("name") or "").strip()
    brand = str(payload.get("brand") or "").strip() or "Sin marca"
    design = str(payload.get("design") or "").strip() or name
    category = str(payload.get("category") or "").strip() or "Remeras"
    description = str(payload.get("description") or "").strip()

    if len(name) < 2:
        return None, "Ingresá un nombre para la prenda."
    try:
        price = int(payload.get("price") or 0)
    except Exception:
        price = 0
    if price <= 0:
        return None, "El precio debe ser mayor a 0."

    compare_at = None
    if payload.get("compareAtPrice") not in (None, "", 0, "0"):
        try:
            cp = int(payload["compareAtPrice"])
            if cp > price:
                compare_at = cp
        except Exception:
            pass

    sizes = payload.get("sizes")
    if isinstance(sizes, str):
        sizes = [s.strip() for s in sizes.split(",") if s.strip()]
    if not isinstance(sizes, list) or not sizes:
        sizes = ["S", "M", "L", "XL", "XXL"]

    stock_map = _parse_stock_map(payload.get("stock"), sizes)
    if "stock" not in payload and existing and isinstance(existing.get("stock"), dict):
        stock_map = _parse_stock_map(existing.get("stock"), sizes)

    tags = payload.get("tags")
    if not isinstance(tags, list):
        tags = []
    tags = [str(t).strip().lower() for t in tags if str(t).strip().lower() in ("destacado", "nuevo", "oferta")]
    if compare_at and "oferta" not in tags:
        tags.append("oferta")

    print_url = str(payload.get("print") or "").strip() or None
    colors_in = payload.get("colors")
    colors = []
    if isinstance(colors_in, list):
        for c in colors_in:
            if not isinstance(c, dict):
                continue
            img = str(c.get("image") or "").strip()
            if not img:
                continue
            colors.append({
                "name": str(c.get("name") or "Negro").strip(),
                "hex": str(c.get("hex") or "#111111").strip(),
                "image": img,
                "thumb": str(c.get("thumb") or img).strip(),
                "sheet": str(c.get("sheet") or img).strip(),
                "print": str(c.get("print") or print_url or "").strip() or None,
            })

    if not colors and existing and existing.get("colors"):
        colors = existing["colors"]
    if not colors:
        return None, "Subí al menos una foto de la prenda."

    editorial_img = str(payload.get("editorialImage") or "").strip()
    if "editorialImage" not in payload and existing:
        editorial_img = str(existing.get("editorialImage") or "").strip()
    editorial_thumb = str(payload.get("editorialThumb") or editorial_img).strip()
    if "editorialImage" not in payload and existing and existing.get("editorialThumb"):
        editorial_thumb = str(existing.get("editorialThumb") or "").strip()

    pid = existing["id"] if existing else f"sf-u-{uuid.uuid4().hex[:8]}"
    images = [c["image"] for c in colors]
    if editorial_img and editorial_img not in images:
        images.insert(0, editorial_img)
    # Conservar hojas extra si era un producto existente del catálogo
    if existing:
        for img in existing.get("images") or []:
            if "sheet" in img and img not in images:
                images.append(img)

    prod = {
        "id": pid,
        "slug": slugify(name),
        "name": name,
        "brand": brand,
        "design": design,
        "designId": existing.get("designId") if existing else pid,
        "category": category,
        "price": price,
        "currency": "UYU",
        "colors": colors,
        "sizes": sizes,
        "images": images,
        "thumb": colors[0]["thumb"],
        "tags": tags,
        "page": existing.get("page", 999) if existing else 999,
        "description": description or f"{category} de {brand}. Disponible en {' y '.join(c['name'] for c in colors)}.",
    }
    if editorial_img:
        prod["editorialImage"] = editorial_img
        prod["editorialThumb"] = editorial_thumb or editorial_img
    if compare_at:
        prod["compareAtPrice"] = compare_at
    if stock_map:
        prod["stock"] = stock_map
    return prod, None


def handle_tryon(payload: dict, client_ip: str):
    settings = load_settings()
    tryon_cfg = settings.get("tryon") or DEFAULT_SETTINGS["tryon"]
    if not tryon_cfg.get("enabled", True):
        return 403, {"ok": False, "error": "El probador virtual está deshabilitado actualmente."}

    api_key = get_tryon_api_key()
    provider = str(tryon_cfg.get("provider") or "fashn").strip().lower()
    max_per_hour = max(1, int(tryon_cfg.get("maxPerHour") or 3))

    if not api_key:
        return 503, {
            "ok": False,
            "notConfigured": True,
            "error": "El Probador Virtual con IA requiere configurar una API Key (FASHN AI o fal.ai) desde el Panel Admin.",
        }

    pid = str(payload.get("productId") or "").strip()
    color_name = str(payload.get("color") or "").strip()
    user_photo = str(payload.get("photoDataUrl") or "").strip()

    m = re.match(r"^data:image/(png|jpeg|jpg|webp);base64,(.+)$", user_photo, re.S | re.I)
    if not m:
        return 400, {"ok": False, "error": "Subí una foto válida en formato JPG, PNG o WebP."}
    try:
        raw = base64.b64decode(m.group(2), validate=True)
    except Exception:
        return 400, {"ok": False, "error": "No se pudo leer la foto enviada."}
    if len(raw) == 0 or len(raw) > 6 * 1024 * 1024 or not _detect_image_magic(raw):
        return 400, {"ok": False, "error": "La foto debe ser una imagen JPG/PNG/WebP válida de menos de 6 MB."}

    products = load_products()
    prod = next((p for p in products if isinstance(p, dict) and p.get("id") == pid), None)
    if not prod:
        return 404, {"ok": False, "error": "Prenda no encontrada."}

    # Elegir foto plana de la prenda para el color elegido (mejor resultado en Virtual Try-On)
    chosen_color = next((c for c in (prod.get("colors") or []) if c.get("name") == color_name), None)
    if not chosen_color and prod.get("colors"):
        chosen_color = prod["colors"][0]
    garment_rel = (chosen_color or {}).get("image") or prod.get("thumb") or ""
    garment_path = (PUBLIC_DIR / garment_rel.lstrip("/")).resolve()
    try:
        garment_path.relative_to(PUBLIC_DIR.resolve())
    except ValueError:
        return 400, {"ok": False, "error": "Imagen de prenda inválida."}

    garment_data_url = file_to_data_url(garment_path)
    if not garment_data_url:
        return 404, {"ok": False, "error": "No se encontró la foto de la prenda en el servidor."}

    now = time.time()
    with STATE_LOCK:
        hits = [t for t in TRYON_HITS.get(client_ip, []) if now - t < TRYON_WINDOW_SECONDS]
        if len(hits) >= max_per_hour:
            return 429, {
                "ok": False,
                "remaining": 0,
                "error": f"Alcanzaste el límite de {max_per_hour} pruebas virtuales por hora. Volvé a intentar más tarde.",
            }
        hits.append(now)
        TRYON_HITS[client_ip] = hits
        remaining = max(0, max_per_hour - len(hits))

    res = tryon_run(provider, api_key, user_photo, garment_data_url, category=prod.get("category") or "Remeras")
    if not res.get("ok"):
        # Devolver el crédito de rate limit si falló el proveedor
        with STATE_LOCK:
            cur = TRYON_HITS.get(client_ip, [])
            if cur:
                cur.pop()
        return 502, {"ok": False, "error": res.get("error") or "No se pudo generar la prueba virtual."}

    return 200, {"ok": True, "resultUrl": res["resultUrl"], "remaining": remaining, "provider": res.get("provider", provider)}


# ------------------------------- HTTP Handler ------------------------------

def _format_uyu(price: int) -> str:
    return f"$U {int(price or 0):,}".replace(",", ".")


def _render_spa_html(base_url: str, path: str) -> bytes:
    index_path = PUBLIC_DIR / "index.html"
    raw_html = index_path.read_text(encoding="utf-8")
    settings = load_settings()
    store = settings.get("store") or {}
    store_name = str(store.get("name") or "STREETFLOW").strip()
    tagline = str(store.get("heroSubtitle") or store.get("tagline") or "Indumentaria urbana y drops seleccionados en Uruguay.").strip()

    og_title = f"{store_name} — Indumentaria Urbana"
    og_desc = tagline[:200]
    og_type = "website"
    og_url = f"{base_url}{path}" if path and path != "/" else f"{base_url}/"
    og_image = ""

    logo_url = str(store.get("logoUrl") or "").strip()
    if logo_url:
        og_image = logo_url if logo_url.startswith("http") else f"{base_url}/{logo_url.lstrip('/')}"

    if path.startswith("/producto/"):
        pid = unquote(path[len("/producto/"):]).strip("/")
        prod = next((p for p in load_products() if isinstance(p, dict) and p.get("id") == pid), None)
        if prod:
            price_str = _format_uyu(prod.get("price") or 0)
            og_title = f"{prod.get('name', 'Prenda')} ({price_str}) · {store_name}"
            og_desc = str(prod.get("description") or f"{prod.get('brand', '')} · {prod.get('category', '')} · {price_str}")[:200]
            og_type = "product"
            img_rel = (prod.get("images") or [prod.get("thumb") or ""])[0]
            if img_rel:
                og_image = img_rel if img_rel.startswith("http") else f"{base_url}/{img_rel.lstrip('/')}"
    elif not og_image:
        first_prod = next((p for p in load_products() if isinstance(p, dict) and p.get("thumb")), None)
        if first_prod:
            og_image = f"{base_url}/{str(first_prod['thumb']).lstrip('/')}"

    meta_tags = [
        f'<meta property="og:site_name" content="{html.escape(store_name, quote=True)}" />',
        f'<meta property="og:type" content="{html.escape(og_type, quote=True)}" />',
        f'<meta property="og:title" content="{html.escape(og_title, quote=True)}" />',
        f'<meta property="og:description" content="{html.escape(og_desc, quote=True)}" />',
        f'<meta property="og:url" content="{html.escape(og_url, quote=True)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        f'<meta name="twitter:title" content="{html.escape(og_title, quote=True)}" />',
        f'<meta name="twitter:description" content="{html.escape(og_desc, quote=True)}" />',
    ]
    if og_image:
        meta_tags.append(f'<meta property="og:image" content="{html.escape(og_image, quote=True)}" />')
        meta_tags.append(f'<meta name="twitter:image" content="{html.escape(og_image, quote=True)}" />')

    rendered = re.sub(
        r"<title>.*?</title>",
        f"<title>{html.escape(og_title)}</title>",
        raw_html,
        count=1,
        flags=re.S | re.I,
    )
    rendered = re.sub(
        r'<meta\s+name="description"\s+content="[^"]*"\s*/?>',
        f'<meta name="description" content="{html.escape(og_desc, quote=True)}" />',
        rendered,
        count=1,
        flags=re.I,
    )
    inject_block = "\n  ".join(meta_tags) + "\n</head>"
    rendered = rendered.replace("</head>", f"  {inject_block}", 1)
    return rendered.encode("utf-8")


class StreetFlowHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def log_message(self, format, *args):
        sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        super().end_headers()

    def _accepts_gzip(self) -> bool:
        return "gzip" in (self.headers.get("Accept-Encoding") or "").lower()

    def _send_bytes(
        self,
        status_code: int,
        body: bytes,
        content_type: str,
        cache_control: str = "no-store",
        etag: str | None = None,
        compress: bool = True,
    ):
        if etag and self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_control)
            self.end_headers()
            return

        use_gzip = compress and len(body) >= 1024 and self._accepts_gzip()
        payload = gzip.compress(body, compresslevel=5) if use_gzip else body

        self.send_response(status_code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", cache_control)
        if etag:
            self.send_header("ETag", etag)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.end_headers()
        self.wfile.write(payload)

    def send_json(self, status_code: int, payload: dict | list, cache_control: str = "no-store", etag: str | None = None):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(
            status_code,
            body,
            "application/json; charset=utf-8",
            cache_control=cache_control,
            etag=etag,
            compress=True,
        )

    def read_json_body(self, max_bytes: int = 12_000_000):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return None, "Content-Length inválido."
        if length <= 0 or length > max_bytes:
            return None, "Tamaño de solicitud inválido."
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except Exception:
            return None, "JSON inválido."
        if not isinstance(data, dict):
            return None, "Formato JSON inválido."
        return data, None

    def require_admin(self) -> bool:
        token = _extract_bearer(self)
        if not is_valid_session(token):
            self.send_json(401, {"ok": False, "error": "Sesión de administrador inválida o vencida."})
            return False
        return True

    def guess_type(self, path):
        if path.endswith(".js") or path.endswith(".mjs"):
            return "text/javascript; charset=utf-8"
        if path.endswith(".css"):
            return "text/css; charset=utf-8"
        if path.endswith(".webp"):
            return "image/webp"
        if path.endswith(".woff2"):
            return "font/woff2"
        if path.endswith(".json"):
            return "application/json; charset=utf-8"
        if path.endswith(".svg"):
            return "image/svg+xml"
        if path.endswith(".glb"):
            return "model/gltf-binary"
        return super().guess_type(path)

    def _serve_static_file(self, target: Path, rel: str):
        st = target.stat()
        etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
        is_long_cache = rel.startswith(("img/", "fonts/", "models/", "vendor/"))
        cache_control = "public, max-age=604800" if is_long_cache else "no-cache"

        if self.headers.get("If-None-Match") == etag:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", cache_control)
            self.end_headers()
            return

        ctype = self.guess_type(str(target))
        compressible = target.suffix.lower() in (".js", ".mjs", ".css", ".json", ".svg", ".html")
        if compressible and st.st_size < 4 * 1024 * 1024:
            raw = target.read_bytes()
            return self._send_bytes(200, raw, ctype, cache_control=cache_control, etag=etag, compress=True)

        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(st.st_size))
        self.send_header("Cache-Control", cache_control)
        self.send_header("ETag", etag)
        self.end_headers()
        with target.open("rb") as f:
            self.copyfile(f, self.wfile)

    def do_GET(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        qs = parse_qs(parsed.query)

        if path == "/api/products":
            etag = None
            if PRODUCTS_FILE.exists():
                st = PRODUCTS_FILE.stat()
                etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
                if self.headers.get("If-None-Match") == etag:
                    self.send_response(304)
                    self.send_header("ETag", etag)
                    self.send_header("Cache-Control", "no-cache")
                    self.end_headers()
                    return
            return self.send_json(200, load_products(), cache_control="no-cache", etag=etag)

        if path == "/api/config":
            return self.send_json(200, get_public_config(), cache_control="no-store")

        if path == "/api/admin/auth-status":
            token = _extract_bearer(self)
            has_pw = has_admin_password()
            return self.send_json(200, {
                "hasPassword": has_pw,
                "authenticated": has_pw and is_valid_session(token),
            })

        if path == "/api/admin/settings":
            if not self.require_admin():
                return
            sec = load_secrets()
            env_tok = os.environ.get("MP_ACCESS_TOKEN", "").strip()
            stored_tok = str(sec.get("mpAccessToken") or "").strip()
            eff_tok = env_tok or stored_tok
            env_tryon = os.environ.get("TRYON_API_KEY", "").strip()
            stored_tryon = str(sec.get("tryonApiKey") or "").strip()
            eff_tryon = env_tryon or stored_tryon
            return self.send_json(200, {
                "ok": True,
                "settings": load_settings(),
                "mercadopagoStatus": {
                    "hasAccessToken": bool(eff_tok),
                    "accessTokenMask": mask_secret(eff_tok),
                    "hasWebhookSecret": bool(get_mp_webhook_secret()),
                    "envOverride": bool(env_tok),
                },
                "tryonStatus": {
                    "hasApiKey": bool(eff_tryon),
                    "apiKeyMask": mask_secret(eff_tryon),
                    "envOverride": bool(env_tryon),
                },
            })

        if path == "/api/admin/orders":
            if not self.require_admin():
                return
            with STATE_LOCK:
                orders = db_list_orders()
            return self.send_json(200, {"ok": True, "orders": orders})

        if path == "/api/mp/return":
            order_id = (qs.get("order") or [""])[0]
            order_tok = (qs.get("t") or [""])[0]
            payment_id = (qs.get("payment_id") or qs.get("collection_id") or [""])[0]
            status_hint = (qs.get("status") or [""])[0]
            if payment_id:
                _sync_mp_payment(order_id, payment_id)
            elif order_id and status_hint == "failure":
                with STATE_LOCK:
                    o = db_get_order(order_id)
                    if o and o.get("estado") == "pendiente":
                        o["estado"] = "rechazado"
                        o["payment"]["mpStatus"] = "rejected"
                        db_insert_order(o)
            tok_part = f"?t={quote(order_tok)}" if order_tok else ""
            self.send_response(302)
            self.send_header("Location", f"/#/pedido/{quote(order_id)}{tok_part}")
            self.end_headers()
            return

        if path.startswith("/api/orders/"):
            oid = path[len("/api/orders/"):].strip()
            supplied_tok = (qs.get("t") or [""])[0].strip() or (self.headers.get("X-Order-Token") or "").strip()
            is_admin = is_valid_session(_extract_bearer(self))
            with STATE_LOCK:
                order, stored_tok = db_get_order_with_token(oid)
            if not order:
                return self.send_json(404, {"ok": False, "error": "Pedido no encontrado."})
            if not is_admin:
                if not stored_tok or not supplied_tok or not hmac.compare_digest(supplied_tok, stored_tok):
                    return self.send_json(
                        403,
                        {"ok": False, "error": "Comprobante protegido. Abrilo desde tu enlace de confirmación o desde Mis pedidos."},
                    )
            return self.send_json(200, {"ok": True, "order": order})

        if path.startswith("/api/"):
            return self.send_json(404, {"ok": False, "error": "Endpoint no encontrado."})

        rel = path.lstrip("/")
        if rel and rel != "index.html":
            target = (PUBLIC_DIR / rel).resolve()
            try:
                target.relative_to(PUBLIC_DIR.resolve())
            except ValueError:
                return self.send_json(403, {"ok": False, "error": "Acceso denegado."})

            if target.is_file():
                return self._serve_static_file(target, rel)

            if re.search(r"\.(js|mjs|css|webp|png|jpg|jpeg|svg|woff2|json|ico|glb|gltf|bin)$", path, re.I):
                self.send_error(404, "File not found")
                return

        # Servir SPA con metadatos Open Graph dinámicos (ideal para compartir productos por WhatsApp/IG)
        settings = load_settings()
        base_url = _derive_base_url(self, settings)
        html_bytes = _render_spa_html(base_url, path)
        return self._send_bytes(200, html_bytes, "text/html; charset=utf-8", cache_control="no-cache", compress=True)

    def do_POST(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)
        qs = parse_qs(parsed.query)

        if path == "/api/webhooks/mercadopago":
            body, _ = self.read_json_body(max_bytes=200_000)
            data_id = ""
            if body and isinstance(body.get("data"), dict):
                data_id = str(body["data"].get("id") or "")
            if not data_id:
                data_id = (qs.get("data.id") or qs.get("id") or [""])[0]
            topic = (body.get("type") if body else None) or (qs.get("type") or qs.get("topic") or [""])[0]
            secret = get_mp_webhook_secret()
            if secret:
                ok_sig = verify_mp_webhook_signature(
                    self.headers.get("x-signature", ""),
                    self.headers.get("x-request-id", ""),
                    data_id,
                    secret,
                )
                if not ok_sig:
                    return self.send_json(401, {"ok": False, "error": "Firma inválida."})
            if data_id and (not topic or "payment" in str(topic).lower()):
                try:
                    _sync_mp_payment(None, data_id)
                except Exception:
                    pass
            return self.send_json(200, {"ok": True})

        if path == "/api/checkout":
            payload, err = self.read_json_body(max_bytes=200_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            settings = load_settings()
            base_url = _derive_base_url(self, settings)
            status_code, resp = process_checkout(payload, base_url)
            return self.send_json(status_code, resp)

        if path == "/api/admin/setup":
            if has_admin_password():
                return self.send_json(409, {"ok": False, "error": "La contraseña ya está configurada."})
            payload, err = self.read_json_body(max_bytes=20_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            pw = str(payload.get("password") or "")
            if len(pw) < 6:
                return self.send_json(400, {"ok": False, "error": "La contraseña debe tener al menos 6 caracteres."})
            pw_hash, salt = _hash_password(pw)
            with STATE_LOCK:
                sec = load_secrets()
                sec["adminPasswordHash"] = pw_hash
                sec["adminSalt"] = salt
                save_secrets(sec)
                token = create_session()
            return self.send_json(200, {"ok": True, "token": token})

        if path == "/api/admin/login":
            payload, err = self.read_json_body(max_bytes=20_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            client_ip = self.client_address[0]
            now = time.time()
            with STATE_LOCK:
                recent = [t for t in LOGIN_FAILS.get(client_ip, []) if now - t < LOGIN_WINDOW_SECONDS]
                if recent:
                    LOGIN_FAILS[client_ip] = recent
                else:
                    LOGIN_FAILS.pop(client_ip, None)
                if len(recent) >= LOGIN_MAX_FAILS:
                    return self.send_json(429, {"ok": False, "error": "Demasiados intentos fallidos. Esperá unos minutos."})
            pw = str(payload.get("password") or "")
            if not verify_admin_password(pw):
                with STATE_LOCK:
                    fails = [t for t in LOGIN_FAILS.get(client_ip, []) if now - t < LOGIN_WINDOW_SECONDS]
                    fails.append(now)
                    LOGIN_FAILS[client_ip] = fails
                return self.send_json(401, {"ok": False, "error": "Contraseña incorrecta."})
            with STATE_LOCK:
                LOGIN_FAILS.pop(client_ip, None)
                token = create_session()
            return self.send_json(200, {"ok": True, "token": token})

        if path == "/api/admin/logout":
            token = _extract_bearer(self)
            revoke_session(token)
            return self.send_json(200, {"ok": True})

        if path == "/api/admin/password":
            if not self.require_admin():
                return
            payload, err = self.read_json_body(max_bytes=20_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            cur_pw = str(payload.get("currentPassword") or "")
            new_pw = str(payload.get("newPassword") or "")
            if not verify_admin_password(cur_pw):
                return self.send_json(400, {"ok": False, "error": "La contraseña actual no coincide."})
            if len(new_pw) < 6:
                return self.send_json(400, {"ok": False, "error": "La nueva contraseña debe tener al menos 6 caracteres."})
            pw_hash, salt = _hash_password(new_pw)
            cur_tok = _extract_bearer(self)
            with STATE_LOCK:
                sec = load_secrets()
                sec["adminPasswordHash"] = pw_hash
                sec["adminSalt"] = salt
                save_secrets(sec)
                revoke_other_sessions(cur_tok)
            return self.send_json(200, {"ok": True})

        if path == "/api/tryon":
            payload, err = self.read_json_body(max_bytes=9_000_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            client_ip = (self.headers.get("X-Forwarded-For") or "").split(",")[0].strip() or self.client_address[0]
            code, res = handle_tryon(payload, client_ip)
            return self.send_json(code, res)

        if path == "/api/admin/mp/test":
            if not self.require_admin():
                return
            payload, _ = self.read_json_body(max_bytes=20_000)
            tok = str((payload or {}).get("accessToken") or "").strip() or get_mp_token()
            res = mp_get_user(tok)
            return self.send_json(200 if res.get("ok") else 400, res)

        if path == "/api/admin/tryon/test":
            if not self.require_admin():
                return
            payload, _ = self.read_json_body(max_bytes=20_000)
            s = load_settings()
            prov = str((payload or {}).get("provider") or (s.get("tryon") or {}).get("provider") or "fashn").strip()
            key = str((payload or {}).get("apiKey") or "").strip() or get_tryon_api_key()
            res = tryon_test_connection(prov, key)
            return self.send_json(200 if res.get("ok") else 400, res)

        if path == "/api/admin/upload":
            if not self.require_admin():
                return
            payload, err = self.read_json_body(max_bytes=12_000_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            code, res = handle_upload(payload)
            return self.send_json(code, res)

        if path == "/api/admin/products":
            if not self.require_admin():
                return
            payload, err = self.read_json_body(max_bytes=500_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            prod, perr = sanitize_product_payload(payload)
            if perr:
                return self.send_json(400, {"ok": False, "error": perr})
            with STATE_LOCK:
                products = load_products()
                products.insert(0, prod)
                save_products(products)
            return self.send_json(200, {"ok": True, "product": prod})

        if path == "/api/admin/products/bulk-price":
            if not self.require_admin():
                return
            payload, err = self.read_json_body(max_bytes=20_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            cat = str(payload.get("category") or "").strip()
            try:
                price = int(payload.get("price") or 0)
            except Exception:
                price = 0
            if not cat or price <= 0:
                return self.send_json(400, {"ok": False, "error": "Indicá una categoría y un precio mayor a 0."})
            updated = 0
            with STATE_LOCK:
                products = load_products()
                for p in products:
                    if p.get("category") == cat:
                        p["price"] = price
                        updated += 1
                save_products(products)
                if PRICING_FILE.exists():
                    try:
                        pr = json.loads(PRICING_FILE.read_text(encoding="utf-8"))
                        if isinstance(pr, dict):
                            pr[cat] = price
                            _atomic_write_json(PRICING_FILE, pr)
                    except Exception:
                        pass
            return self.send_json(200, {"ok": True, "updated": updated, "category": cat, "price": price})

        return self.send_json(404, {"ok": False, "error": "Endpoint no encontrado."})

    def do_PUT(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path == "/api/admin/settings":
            if not self.require_admin():
                return
            payload, err = self.read_json_body(max_bytes=500_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            with STATE_LOCK:
                cur = load_settings()
                for section in ("store", "theme", "contact", "commerce", "mercadopago", "tryon"):
                    if section in payload and isinstance(payload[section], dict):
                        if section == "commerce":
                            # Preservar reemplazo limpio de lista coupons
                            if "coupons" in payload[section]:
                                cur["commerce"]["coupons"] = payload[section]["coupons"]
                            for k, v in payload[section].items():
                                if k == "coupons":
                                    continue
                                if isinstance(v, dict) and isinstance(cur["commerce"].get(k), dict):
                                    cur["commerce"][k].update(v)
                                else:
                                    cur["commerce"][k] = v
                        else:
                            cur[section].update(payload[section])
                saved = save_settings(cur)

                sec = load_secrets()
                sec_changed = False
                if payload.get("clearMpToken"):
                    sec.pop("mpAccessToken", None)
                    sec_changed = True
                elif payload.get("mpAccessToken"):
                    tok = str(payload["mpAccessToken"]).strip()
                    if tok:
                        sec["mpAccessToken"] = tok
                        sec_changed = True
                if payload.get("clearMpWebhookSecret"):
                    sec.pop("mpWebhookSecret", None)
                    sec_changed = True
                elif payload.get("mpWebhookSecret"):
                    ws = str(payload["mpWebhookSecret"]).strip()
                    if ws:
                        sec["mpWebhookSecret"] = ws
                        sec_changed = True
                if payload.get("clearTryonKey"):
                    sec.pop("tryonApiKey", None)
                    sec_changed = True
                elif payload.get("tryonApiKey"):
                    tk = str(payload["tryonApiKey"]).strip()
                    if tk:
                        sec["tryonApiKey"] = tk
                        sec_changed = True
                if sec_changed:
                    save_secrets(sec)

            return self.send_json(200, {"ok": True, "settings": saved, "publicConfig": get_public_config()})

        if path.startswith("/api/admin/products/"):
            if not self.require_admin():
                return
            pid = path[len("/api/admin/products/"):].strip()
            payload, err = self.read_json_body(max_bytes=500_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            with STATE_LOCK:
                products = load_products()
                idx = next((i for i, p in enumerate(products) if p.get("id") == pid), None)
                if idx is None:
                    return self.send_json(404, {"ok": False, "error": "Prenda no encontrada."})
                updated, perr = sanitize_product_payload(payload, existing=products[idx])
                if perr:
                    return self.send_json(400, {"ok": False, "error": perr})
                products[idx] = updated
                save_products(products)
            return self.send_json(200, {"ok": True, "product": updated})

        return self.send_json(404, {"ok": False, "error": "Endpoint no encontrado."})

    def do_PATCH(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path.startswith("/api/admin/orders/"):
            if not self.require_admin():
                return
            oid = path[len("/api/admin/orders/"):].strip()
            payload, err = self.read_json_body(max_bytes=50_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            with STATE_LOCK:
                order = db_get_order(oid)
                if not order:
                    return self.send_json(404, {"ok": False, "error": "Pedido no encontrado."})
                new_state = str(payload.get("estado") or "").strip().lower()
                if new_state:
                    if new_state not in ALLOWED_ORDER_STATES:
                        return self.send_json(400, {"ok": False, "error": "Estado inválido."})
                    order["estado"] = new_state
                if "notas" in payload:
                    order["notas"] = str(payload.get("notas") or "")[:500]
                db_insert_order(order)
            return self.send_json(200, {"ok": True, "order": order})

        return self.send_json(404, {"ok": False, "error": "Endpoint no encontrado."})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if path.startswith("/api/admin/products/"):
            if not self.require_admin():
                return
            pid = path[len("/api/admin/products/"):].strip()
            with STATE_LOCK:
                products = load_products()
                next_list = [p for p in products if p.get("id") != pid]
                if len(next_list) == len(products):
                    return self.send_json(404, {"ok": False, "error": "Prenda no encontrada."})
                save_products(next_list)
            return self.send_json(200, {"ok": True, "deleted": pid})

        return self.send_json(404, {"ok": False, "error": "Endpoint no encontrado."})


def main():
    env_port = os.environ.get("PORT", "").strip()
    port = 8080
    if env_port:
        try:
            port = int(env_port)
        except ValueError:
            pass
    elif len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            pass
    init_db()
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    if not SETTINGS_FILE.exists():
        save_settings(DEFAULT_SETTINGS)

    default_host = "0.0.0.0" if env_port else "127.0.0.1"
    host = os.environ.get("HOST", default_host)
    server = ThreadingHTTPServer((host, port), StreetFlowHandler)
    print(f"StreetFlow Uruguay corriendo en http://localhost:{port} (Panel admin: http://localhost:{port}/#/admin)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
