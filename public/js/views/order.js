// Vista Confirmación de Pedido (#/pedido/<id>) con confeti CSS simple
import { SITE_SETTINGS, formatPrice, getStoreName, whatsappUrl } from '../config.js';
import { esc } from '../ui.js';

export function renderOrder(app, orderId) {
  app.innerHTML = `<div class="app-loader"><div class="loader-ring"></div><span>Buscando tu pedido…</span></div>`;

  fetch(`/api/orders/${encodeURIComponent(orderId)}`)
    .then(async (res) => {
      if (!res.ok) throw new Error('not found');
      const data = await res.json();
      return data.order;
    })
    .then((order) => {
      if (!order) throw new Error('empty');
      const isApproved = order.estado === 'aprobado' || order.estado === 'enviado' || order.estado === 'entregado';
      const isRejected = order.estado === 'rechazado' || order.estado === 'cancelado';
      const isRealMp = order.provider === 'mercadopago';
      const statusLabel = {
        aprobado: isRealMp ? '✓ PAGO APROBADO · MERCADO PAGO' : '✓ PAGO APROBADO (DEMO)',
        pendiente: isRealMp ? '⏳ PAGO PENDIENTE · MERCADO PAGO' : '⏳ PAGO PENDIENTE',
        enviado: '🚚 PEDIDO ENVIADO',
        entregado: '✓ PEDIDO ENTREGADO',
        rechazado: '✕ PAGO RECHAZADO',
        cancelado: '✕ PEDIDO CANCELADO',
      }[order.estado] || order.estado.toUpperCase();
      const waMsg = `Hola ${getStoreName()}! Hice el pedido ${order.id} por ${formatPrice(order.total)} (${order.payment?.metodo || ''}). Te mando el comprobante / consulta.`;
      const waLink = whatsappUrl(waMsg);
      const instr = order.payment?.instrucciones;

      // Confeti CSS simple (sin librerías)
      const colors = ['#C6FF00', '#FF3D7F', '#FF6B00', '#F4F4F0'];
      const confetti = isApproved
        ? `<div class="confetti-burst" aria-hidden="true">${Array.from({ length: 24 }, (_, i) => {
            const left = (i * 4.1 + (i % 3) * 2) % 100;
            const delay = (i * 0.06).toFixed(2);
            const col = colors[i % colors.length];
            return `<span style="left:${left}%;background:${col};animation-delay:${delay}s"></span>`;
          }).join('')}</div>`
        : '';

      app.innerHTML = `
        <section class="section page-section order-page">
          ${confetti}
          <div class="order-hero-card">
            <div class="order-status-pill ${isApproved ? 'ok' : isRejected ? 'bad' : 'pending'}">
              ${esc(statusLabel)}
            </div>
            <h1>${isApproved ? '¡Gracias por tu compra!' : isRejected ? 'Pago no completado' : '¡Pedido registrado!'}</h1>
            <p class="muted">Número de pedido: <strong class="mono order-code">${esc(order.id)}</strong></p>

            ${instr ? `
            <div class="info-box order-instr">
              <h4>${instr.tipo === 'transferencia' ? 'Datos para transferir ($U)' : instr.tipo === 'abitab' ? 'Pago en Abitab / Redpagos' : 'Instrucciones de retiro'}</h4>
              <p>${esc(instr.mensaje)}</p>
              ${instr.cuenta ? `
                <div class="bank-grid">
                  <div><span>Banco</span><strong>${esc(instr.banco)}</strong></div>
                  <div><span>Tipo de cuenta</span><strong>${esc(instr.tipoCuenta || 'Caja de Ahorro en $U')}</strong></div>
                  <div><span>N.º de cuenta</span><strong class="mono">${esc(instr.cuenta)}</strong></div>
                  <div><span>Titular</span><strong>${esc(instr.titular)}</strong></div>
                </div>` : instr.codigo ? `
                <div class="bank-grid">
                  <div><span>Red de cobranza</span><strong>${esc(instr.redes)}</strong></div>
                  <div><span>Código de pago</span><strong class="mono order-code">${esc(instr.codigo)}</strong></div>
                  <div><span>Titular</span><strong>${esc(instr.titular)}</strong></div>
                </div>` : `
                <p><strong>${esc(instr.direccion)}</strong> · ${esc(instr.horario)}</p>`}
            </div>` : ''}

            <div class="order-details-grid">
              <div>
                <h4>Entrega</h4>
                <p>${esc(order.customer?.nombre)} ${order.customer?.ci ? `· CI ${esc(order.customer.ci)}` : ''}</p>
                <p class="muted small">${esc(order.customer?.email)} · ${esc(order.customer?.telefono)}</p>
                <p class="small">${order.shipping?.metodo === 'envio'
                  ? `${esc(order.shipping.direccion)}, ${esc(order.shipping.ciudad)}, ${esc(order.shipping.departamento || order.shipping.provincia)} (CP ${esc(order.shipping.cp)})`
                  : 'Retiro en Showroom StreetFlow Montevideo (Demo)'}</p>
              </div>
              <div>
                <h4>Pago</h4>
                <p>${esc((order.payment?.metodo || '').toUpperCase())} ${order.payment?.marca ? `· ${esc(order.payment.marca)}` : ''} ${order.payment?.last4 ? `•••• ${esc(order.payment.last4)}` : ''}</p>
                ${order.payment?.mpPaymentId ? `<p class="muted xs">ID Mercado Pago: <span class="mono">${esc(order.payment.mpPaymentId)}</span></p>` : ''}
                ${order.payment?.cuotas > 1 ? `<p class="muted small">${order.payment.cuotas} cuotas de ${formatPrice(order.payment.valorCuota)}</p>` : ''}
                <p class="muted small">Estado: ${esc(order.estado)}</p>
              </div>
            </div>

            <div class="order-items-box">
              <h4>Productos</h4>
              ${(order.items || []).map((it) => `
                <div class="order-item-row">
                  <img src="${esc(it.thumb)}" alt="" />
                  <div class="flex-1">
                    <strong>${esc(it.name)}</strong>
                    <div class="muted xs">${esc(it.brand)} · ${esc(it.color)} · Talle ${esc(it.size)} · ×${it.qty}</div>
                  </div>
                  <strong>${formatPrice(it.lineTotal)}</strong>
                </div>
              `).join('')}
              <div class="summary-lines">
                <div class="summary-line"><span>Subtotal</span><span>${formatPrice(order.subtotal)}</span></div>
                ${order.descuento > 0 ? `<div class="summary-line discount"><span>Descuento</span><span>−${formatPrice(order.descuento)}</span></div>` : ''}
                <div class="summary-line"><span>Envío</span><span>${order.envio === 0 ? 'GRATIS' : formatPrice(order.envio)}</span></div>
                ${order.recargo > 0 ? `<div class="summary-line"><span>Interés cuotas</span><span>+${formatPrice(order.recargo)}</span></div>` : ''}
                <div class="summary-line total"><span>Total</span><strong>${formatPrice(order.total)}</strong></div>
              </div>
            </div>

            <div class="order-actions">
              ${waLink ? `<a href="${esc(waLink)}" target="_blank" rel="noopener" class="btn btn-wa btn-lg">Enviar comprobante por WhatsApp</a>` : ''}
              <a href="#/catalogo" class="btn btn-primary btn-lg">Seguir explorando</a>
              <a href="#/" class="btn btn-ghost btn-lg">Volver al inicio</a>
            </div>
          </div>
        </section>
      `;
    })
    .catch(() => {
      app.innerHTML = `
        <section class="section page-section">
          <div class="empty-state">
            <div class="empty-emoji">🧾</div>
            <h2>Pedido no encontrado</h2>
            <p class="muted">No encontramos un pedido con el código <strong class="mono">${esc(orderId)}</strong>.</p>
            <a href="#/catalogo" class="btn btn-primary">Ir al catálogo</a>
          </div>
        </section>`;
    });

  return null;
}
