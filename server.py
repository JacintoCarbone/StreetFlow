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
import csv
import gzip
import hashlib
import hmac
import html
import io
import json
import mimetypes
import os
import random
import re
import secrets
import sqlite3
import string
import struct
import sys
import tempfile
import threading
import time
import unicodedata
import uuid
import zipfile
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

try:
    from PIL import Image as PILImage, ImageOps as PILImageOps
except Exception:
    PILImage = None
    PILImageOps = None

from email_client import build_order_email, build_test_email, send_email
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
SESSION_TTL_SECONDS = 12 * 3600
LOGIN_MAX_FAILS = 5
LOGIN_WINDOW_SECONDS = 600
LOGIN_FAILS: dict[str, list[float]] = {}
TRYON_HITS: dict[str, list[float]] = {}
TRYON_WINDOW_SECONDS = 3600
CHECKOUT_HITS: dict[str, list[float]] = {}
CHECKOUT_MAX_PER_WINDOW = 15
CHECKOUT_WINDOW_SECONDS = 600

TRUST_PROXY = os.environ.get("TRUST_PROXY", "").strip() == "1"
# Hash SHA-256 del correo autorizado del dueño (nunca en texto plano en el código fuente)
DEFAULT_ADMIN_EMAIL_HASH = "e076b83a270c3259574df59d8e14e3ef4fb7f6e1889fe3d0b581ead538db822b"
ADMIN_MIN_PASSWORD_LEN = 8

ALLOWED_ORDER_STATES = {"pendiente", "aprobado", "enviado", "entregado", "cancelado", "rechazado"}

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
    "email": {
        "enabled": False,
        "provider": "resend",
        "fromEmail": "",
        "ownerEmail": "",
        "smtpHost": "",
        "smtpPort": 587,
        "smtpUser": "",
        "sendCustomerConfirmation": True,
        "sendOwnerAlert": True,
    },
    "analytics": {
        "ga4Id": "",
        "metaPixelId": "",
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

def _chmod_private(path: Path):
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


def _atomic_write_json(path: Path, data, private: bool = False):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
    if private:
        _chmod_private(tmp)
    os.replace(tmp, path)
    if private:
        _chmod_private(path)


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
    _atomic_write_json(SECRETS_FILE, data, private=True)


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


def get_email_secret() -> str:
    env_sec = os.environ.get("EMAIL_SECRET", "").strip()
    if env_sec:
        return env_sec
    return str(load_secrets().get("emailSecret") or "").strip()


def _clean_ga4_id(val: str) -> str:
    s = str(val or "").strip().upper()
    return s if re.match(r"^G-[A-Z0-9]{4,20}$", s) else ""


def _clean_meta_pixel_id(val: str) -> str:
    s = str(val or "").strip()
    return s if re.match(r"^[0-9]{8,20}$", s) else ""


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
    analytics_cfg = s.get("analytics") or DEFAULT_SETTINGS["analytics"]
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
        },
        "analytics": {
            "ga4Id": _clean_ga4_id(analytics_cfg.get("ga4Id", "")),
            "metaPixelId": _clean_meta_pixel_id(analytics_cfg.get("metaPixelId", "")),
        },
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
    _chmod_private(DB_FILE)
    if SECRETS_FILE.exists():
        _chmod_private(SECRETS_FILE)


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

def _hash_email(email: str) -> str:
    norm = str(email or "").strip().lower()
    return hashlib.sha256(f"streetflow-owner:{norm}".encode("utf-8")).hexdigest()


def _expected_admin_email_hash() -> str:
    env_email = os.environ.get("ADMIN_EMAIL", "").strip()
    if env_email:
        return _hash_email(env_email)
    sec = load_secrets()
    stored = str(sec.get("adminEmailHash") or "").strip()
    return stored or DEFAULT_ADMIN_EMAIL_HASH


def verify_admin_email(email: str) -> bool:
    norm = str(email or "").strip().lower()
    if not norm or "@" not in norm or len(norm) > 254:
        return False
    return hmac.compare_digest(_hash_email(norm), _expected_admin_email_hash())


def _hash_password(password: str, salt_hex: str | None = None) -> tuple[str, str]:
    if not salt_hex:
        salt_hex = secrets.token_hex(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), bytes.fromhex(salt_hex), 150_000)
    return dk.hex(), salt_hex


def _hash_session_token(token: str) -> str:
    return hashlib.sha256(f"sf-sess:{token}".encode("utf-8")).hexdigest()


def has_admin_password() -> bool:
    sec = load_secrets()
    return bool(sec.get("adminPasswordHash") and sec.get("adminSalt"))


def verify_admin_password(password: str) -> bool:
    sec = load_secrets()
    h = sec.get("adminPasswordHash")
    s = sec.get("adminSalt")
    if not h or not s:
        # Ejecutar PBKDF2 dummy para evitar timing oracle
        _hash_password(password or "dummy", "00" * 16)
        return False
    # Compatibilidad con hashes previos (120k iteraciones) y nuevos (150k)
    iters = int(sec.get("adminPbkdf2Iter") or 120_000)
    dk = hashlib.pbkdf2_hmac("sha256", (password or "").encode("utf-8"), bytes.fromhex(s), iters).hex()
    return hmac.compare_digest(dk, h)


def verify_admin_credentials(email: str, password: str) -> bool:
    email_ok = verify_admin_email(email)
    pw_ok = verify_admin_password(password)
    return bool(email_ok and pw_ok)


def create_session() -> str:
    now = time.time()
    token = secrets.token_urlsafe(32)
    tok_hash = _hash_session_token(token)
    with _db_conn() as conn:
        conn.execute("DELETE FROM admin_sessions WHERE expires_at < ?", (now,))
        conn.execute(
            "INSERT OR REPLACE INTO admin_sessions (token, expires_at) VALUES (?, ?)",
            (tok_hash, now + SESSION_TTL_SECONDS),
        )
        conn.commit()
    return token


def is_valid_session(token: str | None) -> bool:
    if not token or len(token) < 20:
        return False
    now = time.time()
    tok_hash = _hash_session_token(token)
    with _db_conn() as conn:
        row = conn.execute("SELECT expires_at FROM admin_sessions WHERE token = ?", (tok_hash,)).fetchone()
        if not row or float(row["expires_at"]) < now:
            if row:
                conn.execute("DELETE FROM admin_sessions WHERE token = ?", (tok_hash,))
                conn.commit()
            return False
    return True


def revoke_session(token: str | None):
    if not token:
        return
    tok_hash = _hash_session_token(token)
    with _db_conn() as conn:
        conn.execute("DELETE FROM admin_sessions WHERE token = ?", (tok_hash,))
        conn.commit()


def revoke_other_sessions(keep_token: str | None):
    with _db_conn() as conn:
        if keep_token:
            conn.execute("DELETE FROM admin_sessions WHERE token != ?", (_hash_session_token(keep_token),))
        else:
            conn.execute("DELETE FROM admin_sessions")
        conn.commit()


def _extract_bearer(handler) -> str:
    auth = handler.headers.get("Authorization", "")
    if auth.lower().startswith("bearer "):
        return auth[7:].strip()
    return ""


def _get_client_ip(handler) -> str:
    if TRUST_PROXY:
        xff = (handler.headers.get("X-Forwarded-For") or "").split(",")[0].strip()
        if xff and len(xff) <= 64:
            return xff
    return str(handler.client_address[0])


def _is_https_request(handler) -> bool:
    if TRUST_PROXY:
        xfp = (handler.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        if xfp == "https":
            return True
    pub = str((load_settings().get("mercadopago") or {}).get("publicBaseUrl") or "").strip().lower()
    if pub.startswith("https://") and "localhost" not in pub and "127.0.0.1" not in pub:
        return True
    return False


def _check_same_origin(handler) -> bool:
    origin = (handler.headers.get("Origin") or "").strip()
    if not origin:
        return True
    parsed = urlparse(origin)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    req_host = (handler.headers.get("Host") or "").strip().lower()
    if parsed.netloc.lower() == req_host:
        return True
    pub = str((load_settings().get("mercadopago") or {}).get("publicBaseUrl") or "").strip()
    if pub and urlparse(pub).netloc.lower() == parsed.netloc.lower():
        return True
    return False


def _is_valid_hex(val: str, allow_short: bool = False) -> bool:
    pat = r"^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$" if allow_short else r"^#[0-9a-fA-F]{6}$"
    return bool(re.match(pat, str(val or "").strip()))


def _is_safe_asset_url(val: str) -> bool:
    u = str(val or "").strip()
    if not u:
        return True
    if any(ch in u for ch in ('"', "'", "<", ">", "\r", "\n", "\0")):
        return False
    low = u.lower()
    if low.startswith(("javascript:", "vbscript:", "data:")):
        return False
    if low.startswith("https://"):
        p = urlparse(u)
        return bool(p.hostname)
    if u.startswith("/") or ".." in u or "\\" in u:
        return False
    return bool(re.match(r"^img/[A-Za-z0-9._/-]+$", u))


def _is_safe_public_base_url(val: str) -> bool:
    u = str(val or "").strip()
    if not u:
        return True
    if any(ch in u for ch in ('"', "'", "<", ">", "\r", "\n", " ")):
        return False
    p = urlparse(u)
    return p.scheme == "https" and bool(p.hostname) and not p.query and not p.fragment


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
    env_pub = os.environ.get("PUBLIC_BASE_URL", "").strip().rstrip("/")
    if env_pub and _is_safe_public_base_url(env_pub):
        return env_pub
    configured = str((settings.get("mercadopago") or {}).get("publicBaseUrl") or "").strip().rstrip("/")
    if configured and _is_safe_public_base_url(configured):
        return configured
    raw_host = (handler.headers.get("Host") or "").strip()
    if not re.match(r"^[a-zA-Z0-9.-]+(:\d{1,5})?$", raw_host):
        raw_host = "localhost:8080"
    proto = "http"
    if TRUST_PROXY:
        xfp = (handler.headers.get("X-Forwarded-Proto") or "").split(",")[0].strip().lower()
        if xfp in ("http", "https"):
            proto = xfp
    return f"{proto}://{raw_host}"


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
            "stockDeducted": bool(requested_stock),
            "stockRestored": False,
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

    _dispatch_order_emails_async(order, order_token, base_url)

    resp = {"ok": True, "order": order, "orderToken": order_token}
    if redirect_url:
        resp["redirectUrl"] = redirect_url
        resp["mpReal"] = True
    return 200, resp


def _adjust_stock_for_order_transition(order: dict, prev_state: str, new_state: str):
    """
    Repone stock automáticamente al cancelar/rechazar un pedido que descontó stock,
    o lo vuelve a descontar si se reactiva desde un estado cancelado/rechazado.
    Debe ejecutarse dentro de STATE_LOCK.
    """
    if not order.get("stockDeducted"):
        return
    cancel_states = {"cancelado", "rechazado"}
    items = order.get("items") or []
    if not items:
        return

    if new_state in cancel_states and not order.get("stockRestored"):
        products = load_products()
        pmap = {p["id"]: p for p in products if isinstance(p, dict) and "id" in p}
        changed = False
        for it in items:
            p = pmap.get(it.get("id"))
            sz = str(it.get("size") or "")
            qty = max(1, int(it.get("qty") or 1))
            if p and isinstance(p.get("stock"), dict) and sz in p["stock"]:
                p["stock"][sz] = max(0, int(p["stock"][sz] or 0) + qty)
                changed = True
        if changed:
            save_products(products)
        order["stockRestored"] = True
    elif prev_state in cancel_states and new_state not in cancel_states and order.get("stockRestored"):
        products = load_products()
        pmap = {p["id"]: p for p in products if isinstance(p, dict) and "id" in p}
        changed = False
        for it in items:
            p = pmap.get(it.get("id"))
            sz = str(it.get("size") or "")
            qty = max(1, int(it.get("qty") or 1))
            if p and isinstance(p.get("stock"), dict) and sz in p["stock"]:
                p["stock"][sz] = max(0, int(p["stock"][sz] or 0) - qty)
                changed = True
        if changed:
            save_products(products)
        order["stockRestored"] = False


def _dispatch_order_emails_async(order: dict, order_token: str, base_url: str):
    settings = load_settings()
    email_cfg = settings.get("email") or {}
    if not email_cfg.get("enabled"):
        return
    secret_val = get_email_secret()
    if not secret_val:
        return

    store_name = str((settings.get("store") or {}).get("name") or "STREETFLOW").strip()
    oid = str(order.get("id") or "")
    order_url = f"{base_url.rstrip('/')}/#/pedido/{quote(oid)}?t={quote(order_token)}" if base_url and oid else ""
    cust_email = str((order.get("customer") or {}).get("email") or "").strip()
    owner_email = str(email_cfg.get("ownerEmail") or "").strip()

    def _worker():
        if email_cfg.get("sendCustomerConfirmation", True) and cust_email:
            subj, h_body, t_body = build_order_email(order, store_name, order_url, for_owner=False)
            res = send_email(email_cfg, secret_val, cust_email, subj, h_body, t_body)
            if not res.get("ok"):
                sys.stderr.write(f"[email] Error enviando confirmación cliente {oid}: {res.get('error')}\n")
        if email_cfg.get("sendOwnerAlert", True) and owner_email:
            subj, h_body, t_body = build_order_email(order, store_name, order_url, for_owner=True)
            res = send_email(email_cfg, secret_val, owner_email, subj, h_body, t_body)
            if not res.get("ok"):
                sys.stderr.write(f"[email] Error enviando alerta dueño {oid}: {res.get('error')}\n")

    threading.Thread(target=_worker, daemon=True).start()


def _csv_safe_cell(val) -> str:
    s = str(val if val is not None else "")
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def _export_orders_csv() -> bytes:
    with STATE_LOCK:
        orders = db_list_orders()
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow([
        "ID", "Fecha", "Estado", "Proveedor", "Cliente", "CI", "Email", "Telefono",
        "Entrega", "Direccion", "Ciudad", "Departamento", "MedioPago", "Cuotas",
        "Subtotal", "Descuento", "Envio", "Recargo", "Total", "Cupon", "Productos", "Notas",
    ])
    for o in orders:
        cust = o.get("customer") or {}
        ship = o.get("shipping") or {}
        pay = o.get("payment") or {}
        items_str = " | ".join(
            f"{it.get('qty', 1)}x {it.get('name', '')} ({it.get('color', '')}, {it.get('size', '')})"
            for it in (o.get("items") or [])
        )
        writer.writerow([
            _csv_safe_cell(o.get("id")),
            _csv_safe_cell((o.get("fecha") or "")[:19].replace("T", " ")),
            _csv_safe_cell(o.get("estado")),
            _csv_safe_cell(o.get("provider")),
            _csv_safe_cell(cust.get("nombre")),
            _csv_safe_cell(cust.get("ci")),
            _csv_safe_cell(cust.get("email")),
            _csv_safe_cell(cust.get("telefono")),
            _csv_safe_cell(ship.get("metodo")),
            _csv_safe_cell(ship.get("direccion")),
            _csv_safe_cell(ship.get("ciudad")),
            _csv_safe_cell(ship.get("departamento")),
            _csv_safe_cell(pay.get("metodo")),
            pay.get("cuotas") or 1,
            int(o.get("subtotal") or 0),
            int(o.get("descuento") or 0),
            int(o.get("envio") or 0),
            int(o.get("recargo") or 0),
            int(o.get("total") or 0),
            _csv_safe_cell(o.get("coupon") or ""),
            _csv_safe_cell(items_str),
            _csv_safe_cell(o.get("notas") or ""),
        ])
    return ("\ufeff" + out.getvalue()).encode("utf-8")


def _build_backup_zip() -> bytes:
    """
    Genera un respaldo ZIP seguro de store.db (vía SQLite online backup, sin admin_sessions),
    settings.json y products.json. Nunca incluye secrets.json ni credenciales.
    """
    buf = io.BytesIO()
    tmp_db_path = None
    try:
        with STATE_LOCK:
            if DB_FILE.exists():
                fd, tmp_db_path = tempfile.mkstemp(suffix=".db")
                os.close(fd)
                src = sqlite3.connect(str(DB_FILE), timeout=10)
                dst = sqlite3.connect(tmp_db_path)
                try:
                    src.backup(dst)
                    dst.execute("DELETE FROM admin_sessions")
                    dst.commit()
                finally:
                    dst.close()
                    src.close()
            settings_bytes = SETTINGS_FILE.read_bytes() if SETTINGS_FILE.exists() else None
            products_bytes = PRODUCTS_FILE.read_bytes() if PRODUCTS_FILE.exists() else None

        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            if tmp_db_path and Path(tmp_db_path).exists():
                zf.write(tmp_db_path, arcname="data/store.db")
            if settings_bytes is not None:
                zf.writestr("data/settings.json", settings_bytes)
            if products_bytes is not None:
                zf.writestr("public/data/products.json", products_bytes)
        return buf.getvalue()
    finally:
        if tmp_db_path:
            try:
                os.unlink(tmp_db_path)
            except OSError:
                pass


def _build_robots_txt(base_url: str) -> bytes:
    clean = base_url.rstrip("/")
    lines = [
        "User-agent: *",
        "Allow: /",
        "Disallow: /api/",
        "",
        f"Sitemap: {clean}/sitemap.xml",
        "",
    ]
    return "\n".join(lines).encode("utf-8")


def _build_sitemap_xml(base_url: str) -> bytes:
    clean = base_url.rstrip("/")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    static_urls = [
        ("/", "1.0", "daily"),
        ("/catalogo", "0.9", "daily"),
        ("/marcas", "0.8", "weekly"),
        ("/ayuda", "0.6", "monthly"),
        ("/legales/cambios", "0.4", "monthly"),
        ("/legales/privacidad", "0.4", "monthly"),
        ("/legales/terminos", "0.4", "monthly"),
    ]
    entries = []
    for rel, prio, freq in static_urls:
        loc = html.escape(f"{clean}{rel}")
        entries.append(f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod><changefreq>{freq}</changefreq><priority>{prio}</priority></url>")
    for p in load_products():
        if not isinstance(p, dict) or not p.get("id"):
            continue
        loc = html.escape(f"{clean}/producto/{quote(str(p['id']))}")
        entries.append(f"  <url><loc>{loc}</loc><lastmod>{today}</lastmod><changefreq>weekly</changefreq><priority>0.7</priority></url>")
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(entries)
        + "\n</urlset>\n"
    )
    return xml.encode("utf-8")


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
        prev_state = str(order.get("estado") or "pendiente")
        mapped = _map_mp_status(pay.get("status"))
        if mapped == "aprobado":
            paid_cur = str(pay.get("currency_id") or "").upper()
            try:
                paid_amt = int(round(float(pay.get("transaction_amount") or 0)))
            except (TypeError, ValueError):
                paid_amt = 0
            expected_total = int(order.get("total") or 0)
            if paid_cur != "UYU" or paid_amt < expected_total:
                mapped = "pendiente"
                order["notas"] = f"Revisar pago MP #{pay.get('id')}: monto/moneda ({paid_amt} {paid_cur}) distinto al total ({expected_total} UYU)."
        _adjust_stock_for_order_transition(order, prev_state, mapped)
        order["estado"] = mapped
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


def _probe_image_dims_stdlib(raw: bytes, ext: str) -> tuple[int, int] | None:
    try:
        if ext == "png" and len(raw) >= 24 and raw[12:16] == b"IHDR":
            w, h = struct.unpack(">II", raw[16:24])
            return w, h
        if ext == "jpg":
            i = 2
            n = len(raw)
            while i + 9 < n:
                if raw[i] != 0xFF:
                    break
                marker = raw[i + 1]
                if marker in (0xC0, 0xC1, 0xC2):
                    h, w = struct.unpack(">HH", raw[i + 5 : i + 9])
                    return w, h
                if marker in (0xD8, 0xD9, 0x01) or (0xD0 <= marker <= 0xD7):
                    i += 2
                    continue
                seg_len = struct.unpack(">H", raw[i + 2 : i + 4])[0]
                if seg_len < 2:
                    break
                i += 2 + seg_len
        if ext == "webp" and len(raw) >= 30:
            chunk = raw[12:16]
            if chunk == b"VP8X":
                w = 1 + int.from_bytes(raw[24:27], "little")
                h = 1 + int.from_bytes(raw[27:30], "little")
                return w, h
            if chunk == b"VP8L" and raw[20] == 0x2F:
                bits = int.from_bytes(raw[21:25], "little")
                return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
            if chunk == b"VP8 " and raw[23:26] == b"\x9d\x01\x2a":
                w, h = struct.unpack("<HH", raw[26:30])
                return w & 0x3FFF, h & 0x3FFF
    except Exception:
        return None
    return None


def _sanitize_image_bytes(raw: bytes, max_side: int = 2400, force_jpeg: bool = False) -> tuple[bytes | None, str | None, str | None]:
    """
    Valida magic bytes, bloquea bombas de píxeles, elimina metadatos EXIF/GPS y
    destruye payloads políglotas re-codificando la imagen de forma limpia.
    """
    detected_ext = _detect_image_magic(raw)
    if not detected_ext:
        return None, None, "El archivo no corresponde a una imagen PNG, JPG o WebP válida."

    if PILImage is not None:
        try:
            PILImage.MAX_IMAGE_PIXELS = 25_000_000
            with PILImage.open(io.BytesIO(raw)) as probe:
                probe.verify()
            with PILImage.open(io.BytesIO(raw)) as img:
                if PILImageOps is not None:
                    img = PILImageOps.exif_transpose(img)
                w, h = img.size
                if w <= 0 or h <= 0 or w > 8000 or h > 8000 or (w * h) > 25_000_000:
                    return None, None, "La resolución de la imagen supera el máximo permitido."
                if max(w, h) > max_side:
                    scale = max_side / max(w, h)
                    img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), PILImage.Resampling.LANCZOS)
                out = io.BytesIO()
                if force_jpeg or detected_ext == "jpg":
                    if img.mode not in ("RGB", "L"):
                        img = img.convert("RGB")
                    img.save(out, format="JPEG", quality=88, optimize=True)
                    return out.getvalue(), "jpg", None
                if detected_ext == "png":
                    if img.mode not in ("RGB", "RGBA", "L", "LA"):
                        img = img.convert("RGBA")
                    img.save(out, format="PNG", optimize=True)
                    return out.getvalue(), "png", None
                # webp
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
                img.save(out, format="WEBP", quality=88, method=4)
                return out.getvalue(), "webp", None
        except Exception:
            return None, None, "La imagen está dañada o contiene datos no válidos."

    # Fallback sin Pillow: validar dimensiones máximas en cabecera
    dims = _probe_image_dims_stdlib(raw, detected_ext)
    if dims:
        w, h = dims
        if w <= 0 or h <= 0 or w > 8000 or h > 8000 or (w * h) > 25_000_000:
            return None, None, "La resolución de la imagen supera el máximo permitido."
    return raw, detected_ext, None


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
    clean_bytes, clean_ext, img_err = _sanitize_image_bytes(raw, max_side=2400)
    if img_err or not clean_bytes or not clean_ext:
        return 400, {"ok": False, "error": img_err or "Imagen inválida."}
    UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
    out_name = f"{uuid.uuid4().hex[:12]}.{clean_ext}"
    (UPLOADS_DIR / out_name).write_bytes(clean_bytes)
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
    if sizes:
        out = {k: v for k, v in out.items() if k in sizes}
    return out or None


def sanitize_product_payload(payload: dict, existing: dict | None = None) -> tuple[dict | None, str | None]:
    name = str(payload.get("name") or "").strip()[:140]
    brand = str(payload.get("brand") or "").strip()[:80] or "Sin marca"
    design = str(payload.get("design") or "").strip()[:100] or name
    category = str(payload.get("category") or "").strip()[:60] or "Remeras"
    description = str(payload.get("description") or "").strip()[:800]

    if len(name) < 2:
        return None, "Ingresá un nombre para la prenda."
    try:
        price = int(payload.get("price") or 0)
    except Exception:
        price = 0
    if price <= 0 or price > 10_000_000:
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
        sizes = [s.strip()[:16] for s in sizes.split(",") if s.strip()]
    if not isinstance(sizes, list) or not sizes:
        sizes = ["S", "M", "L", "XL", "XXL"]
    sizes = [str(s).strip()[:16] for s in sizes if str(s).strip()][:20]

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
    if print_url and not _is_safe_asset_url(print_url):
        print_url = None

    colors_in = payload.get("colors")
    colors = []
    if isinstance(colors_in, list):
        for c in colors_in[:12]:
            if not isinstance(c, dict):
                continue
            img = str(c.get("image") or "").strip()
            if not img or not _is_safe_asset_url(img):
                continue
            thumb = str(c.get("thumb") or img).strip()
            if not _is_safe_asset_url(thumb):
                thumb = img
            sheet = str(c.get("sheet") or img).strip()
            if not _is_safe_asset_url(sheet):
                sheet = img
            c_print = str(c.get("print") or print_url or "").strip() or None
            if c_print and not _is_safe_asset_url(c_print):
                c_print = None
            raw_hex = str(c.get("hex") or "#111111").strip()
            safe_hex = raw_hex if _is_valid_hex(raw_hex, allow_short=True) else "#111111"
            colors.append({
                "name": str(c.get("name") or "Negro").strip()[:40],
                "hex": safe_hex,
                "image": img,
                "thumb": thumb,
                "sheet": sheet,
                "print": c_print,
            })

    if not colors and existing and existing.get("colors"):
        colors = existing["colors"]
    if not colors:
        return None, "Subí al menos una foto de la prenda."

    editorial_img = str(payload.get("editorialImage") or "").strip()
    if "editorialImage" not in payload and existing:
        editorial_img = str(existing.get("editorialImage") or "").strip()
    if editorial_img and not _is_safe_asset_url(editorial_img):
        return None, "URL de foto editorial inválida."
    editorial_thumb = str(payload.get("editorialThumb") or editorial_img).strip()
    if "editorialImage" not in payload and existing and existing.get("editorialThumb"):
        editorial_thumb = str(existing.get("editorialThumb") or "").strip()
    if editorial_thumb and not _is_safe_asset_url(editorial_thumb):
        editorial_thumb = editorial_img

    pid = existing["id"] if existing else f"sf-u-{uuid.uuid4().hex[:8]}"
    images = [c["image"] for c in colors]
    if editorial_img and editorial_img not in images:
        images.insert(0, editorial_img)
    if existing:
        for img in existing.get("images") or []:
            if "sheet" in img and img not in images and _is_safe_asset_url(img):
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
            "error": "El probador virtual no está disponible en este momento.",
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
    if len(raw) == 0 or len(raw) > 6 * 1024 * 1024:
        return 400, {"ok": False, "error": "La foto debe ser una imagen JPG/PNG/WebP válida de menos de 6 MB."}

    # Re-codificar para eliminar metadatos EXIF/GPS antes de enviar por HTTPS a la API de IA
    clean_bytes, clean_ext, img_err = _sanitize_image_bytes(raw, max_side=1280, force_jpeg=True)
    if img_err or not clean_bytes or not clean_ext:
        return 400, {"ok": False, "error": img_err or "La foto no es una imagen válida."}
    clean_mime = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}.get(clean_ext, "image/jpeg")
    safe_user_data_url = f"data:{clean_mime};base64,{base64.b64encode(clean_bytes).decode('ascii')}"

    products = load_products()
    prod = next((p for p in products if isinstance(p, dict) and p.get("id") == pid), None)
    if not prod:
        return 404, {"ok": False, "error": "Prenda no encontrada."}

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

    res = tryon_run(provider, api_key, safe_user_data_url, garment_data_url, category=prod.get("category") or "Remeras")
    if not res.get("ok"):
        with STATE_LOCK:
            cur = TRYON_HITS.get(client_ip, [])
            if cur:
                cur.pop()
        return 502, {"ok": False, "error": res.get("error") or "No se pudo generar la prueba virtual."}

    return 200, {"ok": True, "resultUrl": res["resultUrl"], "remaining": remaining}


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
    server_version = "StreetFlow"
    sys_version = ""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def version_string(self):
        return "StreetFlow"

    def list_directory(self, path):
        self.send_json(403, {"ok": False, "error": "Acceso denegado."})
        return None

    def log_message(self, format, *args):
        sys.stderr.write(f"[{self.log_date_time_string()}] {format % args}\n")

    def end_headers(self):
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "strict-origin-when-cross-origin")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
        self.send_header("Cross-Origin-Opener-Policy", "same-origin")
        req_path = unquote(urlparse(getattr(self, "path", "") or "").path)
        if req_path.startswith("/img/uploads/"):
            self.send_header("Content-Security-Policy", "default-src 'none'; sandbox")
        else:
            script_srcs = ["'self'"]
            connect_srcs = ["'self'"]
            try:
                an = (load_settings().get("analytics") or {})
                if _clean_ga4_id(an.get("ga4Id", "")):
                    script_srcs.append("https://www.googletagmanager.com")
                    connect_srcs.extend(["https://www.google-analytics.com", "https://region1.google-analytics.com"])
                if _clean_meta_pixel_id(an.get("metaPixelId", "")):
                    script_srcs.append("https://connect.facebook.net")
                    connect_srcs.append("https://www.facebook.com")
            except Exception:
                pass
            self.send_header(
                "Content-Security-Policy",
                f"default-src 'self'; script-src {' '.join(script_srcs)}; style-src 'self' 'unsafe-inline'; "
                f"img-src 'self' data: https:; connect-src {' '.join(connect_srcs)}; font-src 'self'; "
                f"frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'",
            )
        if _is_https_request(self):
            self.send_header("Strict-Transport-Security", "max-age=31536000; includeSubDomains")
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
        extra_headers: dict[str, str] | None = None,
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
        if extra_headers:
            for hk, hv in extra_headers.items():
                self.send_header(hk, hv)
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

    def _check_origin_or_reject(self) -> bool:
        if not _check_same_origin(self):
            self.send_json(403, {"ok": False, "error": "Origen de solicitud no permitido."})
            return False
        return True

    def _check_auth_rate_limit(self, client_ip: str) -> bool:
        now = time.time()
        with STATE_LOCK:
            recent = [t for t in LOGIN_FAILS.get(client_ip, []) if now - t < LOGIN_WINDOW_SECONDS]
            if recent:
                LOGIN_FAILS[client_ip] = recent
            else:
                LOGIN_FAILS.pop(client_ip, None)
            if len(recent) >= LOGIN_MAX_FAILS:
                self.send_json(429, {"ok": False, "error": "Demasiados intentos fallidos. Esperá unos minutos."})
                return False
        return True

    def _record_auth_fail(self, client_ip: str):
        now = time.time()
        with STATE_LOCK:
            fails = [t for t in LOGIN_FAILS.get(client_ip, []) if now - t < LOGIN_WINDOW_SECONDS]
            fails.append(now)
            LOGIN_FAILS[client_ip] = fails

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
        return super().guess_type(path)

    def _serve_static_file(self, target: Path, rel: str):
        st = target.stat()
        etag = f'W/"{st.st_mtime_ns:x}-{st.st_size:x}"'
        is_long_cache = rel.startswith(("img/", "fonts/", "vendor/"))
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

        if path == "/robots.txt":
            base_url = _derive_base_url(self, load_settings())
            return self._send_bytes(200, _build_robots_txt(base_url), "text/plain; charset=utf-8", cache_control="public, max-age=3600")

        if path == "/sitemap.xml":
            base_url = _derive_base_url(self, load_settings())
            return self._send_bytes(200, _build_sitemap_xml(base_url), "application/xml; charset=utf-8", cache_control="public, max-age=1800")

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
                "requiresEmail": True,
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
            env_email = os.environ.get("EMAIL_SECRET", "").strip()
            stored_email = str(sec.get("emailSecret") or "").strip()
            eff_email = env_email or stored_email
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
                "emailStatus": {
                    "hasSecret": bool(eff_email),
                    "secretMask": mask_secret(eff_email),
                    "envOverride": bool(env_email),
                },
            })

        if path == "/api/admin/orders":
            if not self.require_admin():
                return
            with STATE_LOCK:
                orders = db_list_orders()
            return self.send_json(200, {"ok": True, "orders": orders})

        if path == "/api/admin/orders/export":
            if not self.require_admin():
                return
            csv_bytes = _export_orders_csv()
            stamp = datetime.now().strftime("%Y%m%d")
            return self._send_bytes(
                200,
                csv_bytes,
                "text/csv; charset=utf-8",
                cache_control="no-store",
                compress=False,
                extra_headers={"Content-Disposition": f'attachment; filename="streetflow-pedidos-{stamp}.csv"'},
            )

        if path == "/api/admin/backup":
            if not self.require_admin():
                return
            zip_bytes = _build_backup_zip()
            stamp = datetime.now().strftime("%Y%m%d")
            return self._send_bytes(
                200,
                zip_bytes,
                "application/zip",
                cache_control="no-store",
                compress=False,
                extra_headers={"Content-Disposition": f'attachment; filename="streetflow-backup-{stamp}.zip"'},
            )

        if path == "/api/mp/return":
            order_id = (qs.get("order") or [""])[0].strip()
            if not re.match(r"^SF-[A-Z0-9]{6}$", order_id):
                self.send_response(302)
                self.send_header("Location", "/#/")
                self.end_headers()
                return
            order_tok = (qs.get("t") or [""])[0].strip()
            payment_id = (qs.get("payment_id") or qs.get("collection_id") or [""])[0].strip()
            status_hint = (qs.get("status") or [""])[0].strip().lower()
            if payment_id:
                _sync_mp_payment(order_id, payment_id)
            elif status_hint == "failure" and order_tok:
                with STATE_LOCK:
                    o, stored_tok = db_get_order_with_token(order_id)
                    if o and stored_tok and hmac.compare_digest(order_tok, stored_tok) and o.get("estado") == "pendiente":
                        _adjust_stock_for_order_transition(o, "pendiente", "rechazado")
                        o["estado"] = "rechazado"
                        o["payment"]["mpStatus"] = "rejected"
                        db_insert_order(o, access_token=stored_tok)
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
            rel_parts = Path(rel).parts
            if any(part.startswith(".") or part == ".." for part in rel_parts):
                return self.send_json(403, {"ok": False, "error": "Acceso denegado."})
            target = (PUBLIC_DIR / rel).resolve()
            try:
                target.relative_to(PUBLIC_DIR.resolve())
            except ValueError:
                return self.send_json(403, {"ok": False, "error": "Acceso denegado."})

            if target.is_file():
                return self._serve_static_file(target, rel)

            if re.search(r"\.(js|mjs|css|webp|png|jpg|jpeg|svg|woff2|json|ico|map|env|py|db|sqlite)$", path, re.I):
                self.send_error(404, "File not found")
                return

        # Servir SPA con metadatos Open Graph dinámicos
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

        if not self._check_origin_or_reject():
            return

        if path == "/api/checkout":
            client_ip = _get_client_ip(self)
            now = time.time()
            with STATE_LOCK:
                chits = [t for t in CHECKOUT_HITS.get(client_ip, []) if now - t < CHECKOUT_WINDOW_SECONDS]
                if len(chits) >= CHECKOUT_MAX_PER_WINDOW:
                    return self.send_json(429, {"ok": False, "error": "Demasiados pedidos desde esta conexión. Esperá unos minutos."})
                chits.append(now)
                CHECKOUT_HITS[client_ip] = chits
            payload, err = self.read_json_body(max_bytes=200_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            settings = load_settings()
            base_url = _derive_base_url(self, settings)
            status_code, resp = process_checkout(payload, base_url)
            return self.send_json(status_code, resp)

        if path == "/api/admin/setup":
            if has_admin_password():
                return self.send_json(409, {"ok": False, "error": "El acceso ya está configurado."})
            client_ip = _get_client_ip(self)
            if not self._check_auth_rate_limit(client_ip):
                return
            payload, err = self.read_json_body(max_bytes=20_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            email = str(payload.get("email") or "").strip()
            pw = str(payload.get("password") or "")
            if not verify_admin_email(email):
                self._record_auth_fail(client_ip)
                return self.send_json(403, {"ok": False, "error": "Correo electrónico no autorizado para activar este panel."})
            if len(pw) < ADMIN_MIN_PASSWORD_LEN:
                return self.send_json(400, {"ok": False, "error": f"La contraseña debe tener al menos {ADMIN_MIN_PASSWORD_LEN} caracteres."})
            pw_hash, salt = _hash_password(pw)
            with STATE_LOCK:
                LOGIN_FAILS.pop(client_ip, None)
                sec = load_secrets()
                sec["adminEmailHash"] = _hash_email(email)
                sec["adminPasswordHash"] = pw_hash
                sec["adminSalt"] = salt
                sec["adminPbkdf2Iter"] = 150_000
                save_secrets(sec)
                token = create_session()
            return self.send_json(200, {"ok": True, "token": token})

        if path == "/api/admin/login":
            client_ip = _get_client_ip(self)
            if not self._check_auth_rate_limit(client_ip):
                return
            payload, err = self.read_json_body(max_bytes=20_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            email = str(payload.get("email") or "").strip()
            pw = str(payload.get("password") or "")
            if not verify_admin_credentials(email, pw):
                self._record_auth_fail(client_ip)
                return self.send_json(401, {"ok": False, "error": "Correo electrónico o contraseña incorrectos."})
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
            if len(new_pw) < ADMIN_MIN_PASSWORD_LEN:
                return self.send_json(400, {"ok": False, "error": f"La nueva contraseña debe tener al menos {ADMIN_MIN_PASSWORD_LEN} caracteres."})
            pw_hash, salt = _hash_password(new_pw)
            with STATE_LOCK:
                sec = load_secrets()
                sec["adminPasswordHash"] = pw_hash
                sec["adminSalt"] = salt
                sec["adminPbkdf2Iter"] = 150_000
                save_secrets(sec)
                new_tok = create_session()
                revoke_other_sessions(new_tok)
            return self.send_json(200, {"ok": True, "token": new_tok})

        if path == "/api/tryon":
            payload, err = self.read_json_body(max_bytes=9_000_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})
            client_ip = _get_client_ip(self)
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

        if path == "/api/admin/email/test":
            if not self.require_admin():
                return
            payload, _ = self.read_json_body(max_bytes=20_000)
            s = load_settings()
            ecfg = copy.deepcopy(s.get("email") or DEFAULT_SETTINGS["email"])
            if isinstance((payload or {}).get("email"), dict):
                ecfg.update(payload["email"])
            secret_val = str((payload or {}).get("emailSecret") or "").strip() or get_email_secret()
            to_email = str((payload or {}).get("toEmail") or ecfg.get("ownerEmail") or "").strip()
            if not validate_email(to_email):
                return self.send_json(400, {"ok": False, "error": "Ingresá un correo destinatario válido para la prueba."})
            store_name = str((s.get("store") or {}).get("name") or "STREETFLOW").strip()
            subj, h_body, t_body = build_test_email(store_name)
            res = send_email(ecfg, secret_val, to_email, subj, h_body, t_body)
            if res.get("ok"):
                return self.send_json(200, {"ok": True, "message": f"Correo de prueba enviado a {to_email}."})
            return self.send_json(400, {"ok": False, "error": res.get("error") or "No se pudo enviar el correo de prueba."})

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
            if not cat or price <= 0 or price > 10_000_000:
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

        if not self._check_origin_or_reject():
            return

        if path == "/api/admin/settings":
            if not self.require_admin():
                return
            payload, err = self.read_json_body(max_bytes=500_000)
            if err:
                return self.send_json(400, {"ok": False, "error": err})

            # Validar campos sensibles antes de guardar
            if isinstance(payload.get("theme"), dict):
                for k, v in payload["theme"].items():
                    if k in ("bg", "surface", "text", "accent", "secondary") and not _is_valid_hex(v):
                        return self.send_json(400, {"ok": False, "error": f"Color inválido en tema ({k})."})
            if isinstance(payload.get("store"), dict) and "logoUrl" in payload["store"]:
                if not _is_safe_asset_url(payload["store"]["logoUrl"]):
                    return self.send_json(400, {"ok": False, "error": "URL de logo inválida."})
            if isinstance(payload.get("mercadopago"), dict) and "publicBaseUrl" in payload["mercadopago"]:
                if not _is_safe_public_base_url(payload["mercadopago"]["publicBaseUrl"]):
                    return self.send_json(400, {"ok": False, "error": "La URL pública debe comenzar con https://."})
            if isinstance(payload.get("analytics"), dict):
                ga4_in = str(payload["analytics"].get("ga4Id") or "").strip()
                px_in = str(payload["analytics"].get("metaPixelId") or "").strip()
                if ga4_in and not _clean_ga4_id(ga4_in):
                    return self.send_json(400, {"ok": False, "error": "ID de Google Analytics 4 inválido (ejemplo: G-XXXXXXXXXX)."})
                if px_in and not _clean_meta_pixel_id(px_in):
                    return self.send_json(400, {"ok": False, "error": "ID de Meta Pixel inválido (solo números, 8 a 20 dígitos)."})

            with STATE_LOCK:
                cur = load_settings()
                for section in ("store", "theme", "contact", "commerce", "mercadopago", "tryon", "email", "analytics"):
                    if section in payload and isinstance(payload[section], dict):
                        if section == "commerce":
                            if "coupons" in payload[section]:
                                cur["commerce"]["coupons"] = payload[section]["coupons"]
                            for k, v in payload[section].items():
                                if k == "coupons":
                                    continue
                                if isinstance(v, dict) and isinstance(cur["commerce"].get(k), dict):
                                    cur["commerce"][k].update(v)
                                else:
                                    cur["commerce"][k] = v
                        elif section == "tryon":
                            tr = payload[section]
                            if "enabled" in tr:
                                cur["tryon"]["enabled"] = bool(tr["enabled"])
                            if "provider" in tr and str(tr["provider"]).lower() in ("fashn", "fal"):
                                cur["tryon"]["provider"] = str(tr["provider"]).lower()
                            if "maxPerHour" in tr:
                                try:
                                    cur["tryon"]["maxPerHour"] = max(1, min(30, int(tr["maxPerHour"])))
                                except (TypeError, ValueError):
                                    pass
                        elif section == "email":
                            em = payload[section]
                            if "enabled" in em:
                                cur["email"]["enabled"] = bool(em["enabled"])
                            if "provider" in em and str(em["provider"]).lower() in ("resend", "smtp"):
                                cur["email"]["provider"] = str(em["provider"]).lower()
                            for fld in ("fromEmail", "ownerEmail", "smtpHost", "smtpUser"):
                                if fld in em:
                                    cur["email"][fld] = str(em[fld] or "").strip()[:160]
                            if "smtpPort" in em:
                                try:
                                    cur["email"]["smtpPort"] = max(1, min(65535, int(em["smtpPort"] or 587)))
                                except (TypeError, ValueError):
                                    pass
                            for bfld in ("sendCustomerConfirmation", "sendOwnerAlert"):
                                if bfld in em:
                                    cur["email"][bfld] = bool(em[bfld])
                        elif section == "analytics":
                            an = payload[section]
                            if "ga4Id" in an:
                                cur["analytics"]["ga4Id"] = _clean_ga4_id(an["ga4Id"])
                            if "metaPixelId" in an:
                                cur["analytics"]["metaPixelId"] = _clean_meta_pixel_id(an["metaPixelId"])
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
                if payload.get("clearEmailSecret"):
                    sec.pop("emailSecret", None)
                    sec_changed = True
                elif payload.get("emailSecret"):
                    es = str(payload["emailSecret"]).strip()
                    if es:
                        sec["emailSecret"] = es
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

        if not self._check_origin_or_reject():
            return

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
                prev_state = str(order.get("estado") or "pendiente")
                new_state = str(payload.get("estado") or "").strip().lower()
                if new_state:
                    if new_state not in ALLOWED_ORDER_STATES:
                        return self.send_json(400, {"ok": False, "error": "Estado inválido."})
                    _adjust_stock_for_order_transition(order, prev_state, new_state)
                    order["estado"] = new_state
                if "notas" in payload:
                    order["notas"] = str(payload.get("notas") or "")[:500]
                db_insert_order(order)
            return self.send_json(200, {"ok": True, "order": order})

        return self.send_json(404, {"ok": False, "error": "Endpoint no encontrado."})

    def do_DELETE(self):
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        if not self._check_origin_or_reject():
            return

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
    print(f"StreetFlow Uruguay corriendo en http://localhost:{port}")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nServidor detenido.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
