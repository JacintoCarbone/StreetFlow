#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Cliente minimalista de notificaciones por email para StreetFlow Uruguay (solo stdlib).
Soporta:
  - Resend API (https://api.resend.com/emails) sobre TLS verificado
  - SMTP con STARTTLS (puerto 587) o SSL implícito (puerto 465)
No guarda ni loguea credenciales.
"""

import html
import json
import smtplib
import ssl
import urllib.error
import urllib.request
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from urllib.parse import quote

_TLS_CTX = ssl.create_default_context()


def _format_uyu(amount: int) -> str:
    return f"$U {int(amount or 0):,}".replace(",", ".")


def _send_via_resend(api_key: str, from_addr: str, to_addr: str, subject: str, html_body: str, text_body: str) -> dict:
    payload = {
        "from": from_addr,
        "to": [to_addr],
        "subject": subject,
        "html": html_body,
        "text": text_body,
    }
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        "https://api.resend.com/emails",
        data=data,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=15, context=_TLS_CTX) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            info = json.loads(raw) if raw else {}
            return {"ok": True, "id": info.get("id", "")}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            err = json.loads(raw)
            msg = err.get("message") or err.get("error") or f"HTTP {e.code}"
        except Exception:
            msg = f"HTTP {e.code}"
        return {"ok": False, "error": f"Resend: {msg}"}
    except Exception:
        return {"ok": False, "error": "No se pudo conectar con Resend."}


def _send_via_smtp(
    host: str,
    port: int,
    user: str,
    password: str,
    from_addr: str,
    to_addr: str,
    subject: str,
    html_body: str,
    text_body: str,
) -> dict:
    if not host or not (1 <= int(port or 0) <= 65535):
        return {"ok": False, "error": "Servidor SMTP o puerto inválido."}
    msg = MIMEMultipart("alternative")
    msg["Subject"] = subject
    msg["From"] = from_addr
    msg["To"] = to_addr
    msg.attach(MIMEText(text_body, "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    try:
        if int(port) == 465:
            with smtplib.SMTP_SSL(host, int(port), timeout=15, context=_TLS_CTX) as srv:
                if user and password:
                    srv.login(user, password)
                srv.sendmail(from_addr, [to_addr], msg.as_string())
        else:
            with smtplib.SMTP(host, int(port), timeout=15) as srv:
                srv.ehlo()
                srv.starttls(context=_TLS_CTX)
                srv.ehlo()
                if user and password:
                    srv.login(user, password)
                srv.sendmail(from_addr, [to_addr], msg.as_string())
        return {"ok": True}
    except smtplib.SMTPAuthenticationError:
        return {"ok": False, "error": "Credenciales SMTP inválidas (si usás Gmail, generá una Contraseña de aplicación)."}
    except Exception:
        return {"ok": False, "error": "No se pudo enviar el correo por SMTP."}


def send_email(email_cfg: dict, secret_val: str, to_addr: str, subject: str, html_body: str, text_body: str) -> dict:
    provider = str(email_cfg.get("provider") or "resend").strip().lower()
    from_addr = str(email_cfg.get("fromEmail") or "").strip()
    to_clean = str(to_addr or "").strip()
    if not to_clean or "@" not in to_clean:
        return {"ok": False, "error": "Correo destinatario inválido."}
    if not from_addr or "@" not in from_addr:
        return {"ok": False, "error": "Configurá un correo remitente válido."}

    if provider == "resend":
        if not secret_val:
            return {"ok": False, "error": "Falta la API Key de Resend."}
        return _send_via_resend(secret_val, from_addr, to_clean, subject, html_body, text_body)

    if provider == "smtp":
        host = str(email_cfg.get("smtpHost") or "").strip()
        port = int(email_cfg.get("smtpPort") or 587)
        user = str(email_cfg.get("smtpUser") or "").strip()
        if not host or not secret_val:
            return {"ok": False, "error": "Faltan datos de conexión SMTP (host y contraseña)."}
        return _send_via_smtp(host, port, user, secret_val, from_addr, to_clean, subject, html_body, text_body)

    return {"ok": False, "error": f"Proveedor de email no soportado: {provider}"}


def build_order_email(order: dict, store_name: str, order_url: str, for_owner: bool = False) -> tuple[str, str, str]:
    oid = str(order.get("id") or "")
    estado = str(order.get("estado") or "pendiente").upper()
    total = _format_uyu(order.get("total") or 0)
    subtotal = _format_uyu(order.get("subtotal") or 0)
    descuento = int(order.get("descuento") or 0)
    envio = int(order.get("envio") or 0)
    cust = order.get("customer") or {}
    ship = order.get("shipping") or {}
    pay = order.get("payment") or {}
    items = order.get("items") or []

    if for_owner:
        subject = f"Nuevo pedido {oid} ({total}) · {store_name}"
        heading = f"Nuevo pedido recibido: {oid}"
        intro = f"{cust.get('nombre', 'Cliente')} realizó un pedido por {total} ({str(pay.get('metodo', '')).upper()})."
    else:
        subject = f"Confirmación de pedido {oid} · {store_name}"
        heading = f"Recibimos tu pedido {oid}"
        intro = f"Hola {cust.get('nombre', '')}, gracias por comprar en {store_name}. Acá tenés el resumen de tu compra."

    rows_html = "".join(
        f"""
        <tr>
          <td style="padding:8px 0;border-bottom:1px solid #26262c;color:#f4f4f0;">
            <strong>{html.escape(str(it.get('name') or ''))}</strong><br/>
            <span style="font-size:12px;color:#a1a1aa;">{html.escape(str(it.get('color') or ''))} · Talle {html.escape(str(it.get('size') or ''))} · x{int(it.get('qty') or 1)}</span>
          </td>
          <td style="padding:8px 0;border-bottom:1px solid #26262c;text-align:right;color:#f4f4f0;white-space:nowrap;">
            {_format_uyu(it.get('lineTotal') or 0)}
          </td>
        </tr>
        """
        for it in items
    )

    instr = pay.get("instrucciones") or {}
    instr_html = ""
    if not for_owner and isinstance(instr, dict) and instr.get("mensaje"):
        extra = ""
        if instr.get("cuenta"):
            extra = (
                f"<br/><strong>Banco:</strong> {html.escape(str(instr.get('banco') or ''))}"
                f" · <strong>Cuenta:</strong> {html.escape(str(instr.get('cuenta') or ''))}"
                f" · <strong>Titular:</strong> {html.escape(str(instr.get('titular') or ''))}"
            )
        elif instr.get("codigo"):
            extra = f"<br/><strong>Código {html.escape(str(instr.get('redes') or 'Abitab/Redpagos'))}:</strong> {html.escape(str(instr.get('codigo') or ''))}"
        elif instr.get("direccion"):
            extra = f"<br/><strong>Retiro:</strong> {html.escape(str(instr.get('direccion') or ''))} ({html.escape(str(instr.get('horario') or ''))})"
        instr_html = (
            f'<div style="margin:16px 0;padding:12px 14px;background:#1c1c22;border:1px solid #2e2e36;border-radius:8px;font-size:13px;color:#d4d4d8;">'
            f"{html.escape(str(instr.get('mensaje') or ''))}{extra}</div>"
        )

    ship_line = (
        f"Envío a {ship.get('direccion', '')}, {ship.get('ciudad', '')}, {ship.get('departamento', '')} (CP {ship.get('cp', '')})"
        if ship.get("metodo") == "envio"
        else f"Retiro en local: {ship.get('direccion', 'Showroom Montevideo')}"
    )

    btn_html = (
        f'<p style="margin:20px 0 0;"><a href="{html.escape(order_url, quote=True)}" '
        f'style="display:inline-block;background:#C6FF00;color:#0B0B0C;font-weight:800;text-decoration:none;padding:11px 18px;border-radius:8px;">'
        f"Ver comprobante del pedido</a></p>"
        if order_url and not for_owner
        else ""
    )

    html_body = f"""<!doctype html>
<html lang="es-UY">
<body style="margin:0;padding:24px;background:#0b0b0c;font-family:Arial,Helvetica,sans-serif;color:#f4f4f0;">
  <div style="max-width:580px;margin:0 auto;background:#141417;border:1px solid #2a2a32;border-radius:12px;padding:24px;">
    <div style="font-size:12px;letter-spacing:1.5px;color:#C6FF00;font-weight:700;text-transform:uppercase;">{html.escape(store_name)} · {html.escape(estado)}</div>
    <h1 style="margin:8px 0 10px;font-size:22px;color:#f4f4f0;">{html.escape(heading)}</h1>
    <p style="margin:0 0 16px;color:#d4d4d8;font-size:14px;line-height:1.5;">{html.escape(intro)}</p>
    {instr_html}
    <table style="width:100%;border-collapse:collapse;font-size:14px;margin-top:8px;">
      {rows_html}
    </table>
    <div style="margin-top:14px;font-size:14px;color:#d4d4d8;">
      <div>Subtotal: <strong>{subtotal}</strong></div>
      {f'<div style="color:#38e57d;">Descuentos: <strong>-{_format_uyu(descuento)}</strong></div>' if descuento > 0 else ''}
      <div>Envío: <strong>{'GRATIS' if envio == 0 else _format_uyu(envio)}</strong></div>
      <div style="margin-top:8px;font-size:18px;color:#C6FF00;">Total: <strong>{total}</strong></div>
    </div>
    <div style="margin-top:16px;padding-top:14px;border-top:1px solid #26262c;font-size:13px;color:#a1a1aa;">
      <div><strong>Cliente:</strong> {html.escape(str(cust.get('nombre') or ''))} · CI {html.escape(str(cust.get('ci') or '-'))}</div>
      <div><strong>Contacto:</strong> {html.escape(str(cust.get('email') or ''))} · {html.escape(str(cust.get('telefono') or ''))}</div>
      <div><strong>Entrega:</strong> {html.escape(ship_line)}</div>
      <div><strong>Pago:</strong> {html.escape(str(pay.get('metodo') or '').upper())}</div>
    </div>
    {btn_html}
  </div>
</body>
</html>"""

    lines = [
        f"{store_name} - {heading}",
        intro,
        "",
        "Productos:",
        *[
            f"- {it.get('name')} ({it.get('color')}, Talle {it.get('size')}) x{it.get('qty')} = {_format_uyu(it.get('lineTotal') or 0)}"
            for it in items
        ],
        "",
        f"Subtotal: {subtotal}",
    ]
    if descuento > 0:
        lines.append(f"Descuentos: -{_format_uyu(descuento)}")
    lines.append(f"Envio: {'GRATIS' if envio == 0 else _format_uyu(envio)}")
    lines.append(f"Total: {total}")
    lines.append(f"Entrega: {ship_line}")
    lines.append(f"Estado: {estado}")
    if order_url and not for_owner:
        lines.append(f"Comprobante: {order_url}")
    text_body = "\n".join(lines)
    return subject, html_body, text_body


def build_test_email(store_name: str) -> tuple[str, str, str]:
    subject = f"Prueba de notificaciones · {store_name}"
    html_body = (
        f'<div style="background:#0b0b0c;color:#f4f4f0;padding:24px;font-family:Arial,sans-serif;">'
        f'<div style="max-width:500px;margin:0 auto;background:#141417;border:1px solid #C6FF00;border-radius:10px;padding:20px;">'
        f'<h2 style="margin:0 0 8px;color:#C6FF00;">{html.escape(store_name)}</h2>'
        f'<p style="margin:0;color:#d4d4d8;">La conexión de correo funciona correctamente. Ya podés enviar confirmaciones de compra a clientes y recibir alertas de nuevos pedidos.</p>'
        f"</div></div>"
    )
    text_body = f"{store_name}: La conexión de correo funciona correctamente."
    return subject, html_body, text_body
