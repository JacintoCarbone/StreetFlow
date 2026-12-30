// Vista Carrito completo (#/carrito)
import { STORE_CONFIG, formatPrice } from '../config.js';
import { applyCoupon, getCartDetailed, removeFromCart, subscribe, updateCartQty } from '../store.js';
import { esc, icon, toast } from '../ui.js';

export function renderCart(app) {
  function draw() {
    const cart = getCartDetailed();
    if (cart.items.length === 0) {
      app.innerHTML = `
        <section class="section page-section">
          <h1 class="page-title">Tu carrito</h1>
          <div class="empty-state">
            <div class="empty-icon">${icon('bag', 38)}</div>
            <h3>Todavía no sumaste prendas</h3>
            <p class="muted">Explorá el catálogo y armá tu outfit.</p>
            <a href="#/catalogo" class="btn btn-primary btn-lg">Ir al catálogo</a>
          </div>
        </section>`;
      return;
    }

    const shipMsg = cart.freeShippingRemaining > 0
      ? `Te faltan <strong>${formatPrice(cart.freeShippingRemaining)}</strong> para tener envío gratis`
      : `Ya tenés <strong>envío gratis</strong> en este pedido`;
    const estimatedTotal = Math.max(0, cart.subtotal - (cart.comboDiscount || 0) - cart.couponDiscount + cart.shippingIfDelivery);

    app.innerHTML = `
      <section class="section page-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">REVISÁ TU PEDIDO</span>
            <h1 class="page-title">Tu carrito</h1>
          </div>
          <a href="#/catalogo" class="btn btn-ghost btn-sm">← Seguir comprando</a>
        </div>

        <div class="shipping-progress-box wide">
          <div class="shipping-progress-text">${shipMsg}</div>
          <div class="progress-track"><div class="progress-fill" style="width:${cart.freeShippingProgress}%"></div></div>
        </div>

        <div class="cart-page-grid">
          <div class="cart-items-list">
            ${cart.items.map((it) => `
              <div class="cart-row-card">
                <a href="#/producto/${esc(it.id)}" class="cart-row-img">
                  <img src="${esc(it.product.editorialThumb || it.product.thumb)}" alt="${esc(it.product.name)}" />
                </a>
                <div class="cart-row-info">
                  <span class="badge badge-brand">${esc(it.product.brand)}</span>
                  <a href="#/producto/${esc(it.id)}" class="cart-row-title">${esc(it.product.name)}</a>
                  <div class="muted small">Color: <strong>${esc(it.color)}</strong> · Talle: <strong>${esc(it.size)}</strong></div>
                  <div class="muted small">Unitario: ${formatPrice(it.unitPrice)}</div>
                </div>
                <div class="cart-row-actions">
                  <div class="qty-control">
                    <button type="button" data-dec="${it.index}" aria-label="Quitar uno">−</button>
                    <span>${it.qty}</span>
                    <button type="button" data-inc="${it.index}" aria-label="Agregar uno">+</button>
                  </div>
                  <strong class="cart-row-total">${formatPrice(it.lineTotal)}</strong>
                  <button type="button" class="link-danger" data-rem="${it.index}">Quitar</button>
                </div>
              </div>
            `).join('')}
          </div>

          <aside class="summary-card">
            <h3>Resumen</h3>
            <form id="cart-coupon-form" class="coupon-form">
              <input type="text" id="coupon-input" placeholder="Cupón (ej: STREET10)" value="${esc(cart.coupon || '')}" aria-label="Código de cupón" />
              <button type="submit" class="btn btn-outline btn-sm">Aplicar</button>
            </form>
            ${cart.coupon ? `<div class="coupon-applied">Cupón <strong>${esc(cart.coupon)}</strong> aplicado <button type="button" id="btn-clear-coupon" class="link-danger">Quitar</button></div>` : ''}

            <div class="summary-lines">
              <div class="summary-line"><span>Subtotal</span><span>${formatPrice(cart.subtotal)}</span></div>
              ${cart.comboDiscount > 0 ? `<div class="summary-line discount"><span>Combo Conjunto (−${cart.comboPct}%)</span><span>−${formatPrice(cart.comboDiscount)}</span></div>` : ''}
              ${cart.couponDiscount > 0 ? `<div class="summary-line discount"><span>Descuento (${esc(cart.coupon)})</span><span>−${formatPrice(cart.couponDiscount)}</span></div>` : ''}
              <div class="summary-line"><span>Envío estimado</span><span>${cart.shippingIfDelivery === 0 ? 'GRATIS' : formatPrice(cart.shippingIfDelivery)}</span></div>
              <div class="summary-line total"><span>Total estimado</span><strong>${formatPrice(estimatedTotal)}</strong></div>
            </div>

            <div class="muted small">Pagando por transferencia tenés ${STORE_CONFIG.transferDiscountPct}% OFF extra.</div>
            <a href="#/checkout" class="btn btn-primary btn-lg btn-block">Continuar al pago</a>
          </aside>
        </div>
      </section>
    `;

    app.querySelectorAll('[data-dec]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.dec);
        const it = cart.items.find((x) => x.index === idx);
        if (it) updateCartQty(idx, it.qty - 1);
      })
    );
    app.querySelectorAll('[data-inc]').forEach((b) =>
      b.addEventListener('click', () => {
        const idx = Number(b.dataset.inc);
        const it = cart.items.find((x) => x.index === idx);
        if (it) updateCartQty(idx, it.qty + 1);
      })
    );
    app.querySelectorAll('[data-rem]').forEach((b) =>
      b.addEventListener('click', () => removeFromCart(Number(b.dataset.rem)))
    );
    app.querySelector('#cart-coupon-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = app.querySelector('#coupon-input').value;
      const res = applyCoupon(val);
      if (!res.ok) toast(res.error, 'error');
      else if (res.cleared) toast('Cupón quitado', 'info');
      else toast(`¡Cupón ${res.code} aplicado!`, 'success');
    });
    app.querySelector('#btn-clear-coupon')?.addEventListener('click', () => {
      applyCoupon('');
      toast('Cupón quitado', 'info');
    });
  }

  draw();
  const unsub = subscribe(draw);
  return unsub;
}
