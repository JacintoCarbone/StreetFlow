// Utilidades de UI: iconos SVG minimalistas, escape HTML, toasts, modal, drawer de carrito, vista rápida, probador IA, asistente de talle
import { SITE_SETTINGS, STORE_CONFIG, formatPrice } from './config.js';
import { addToCart, getCartDetailed, getOrderEntries, removeFromCart, updateCartQty } from './store.js';

let currentModalCleanup = null;

const SVG_PATHS = {
  truck: '<path d="M10 17h4V5H2v12h3"/><path d="M20 17h2v-3.34a4 4 0 0 0-1.17-2.83L19 9h-5v8h1"/><circle cx="7.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/>',
  creditCard: '<rect width="20" height="14" x="2" y="5" rx="2"/><line x1="2" x2="22" y1="10" y2="10"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  refresh: '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  bag: '<path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  store: '<path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7"/><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M15 22v-4a2 2 0 0 0-2-2h-2a2 2 0 0 0-2 2v4"/><path d="M2 7h20"/><path d="M22 7v3a2 2 0 0 1-2 2 2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 16 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 12 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 8 12a2.7 2.7 0 0 1-1.59-.63.7.7 0 0 0-.82 0A2.7 2.7 0 0 1 4 12a2 2 0 0 1-2-2V7"/>',
  lock: '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  receipt: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/><path d="M13 16H8"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  eye: '<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  expand: '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/>',
  message: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
  alert: '<circle cx="12" cy="12" r="10"/><line x1="12" x2="12" y1="8" y2="12"/><line x1="12" x2="12.01" y1="16" y2="16"/>',
  check: '<polyline points="20 6 9 17 4 12"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  clock: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
  sliders: '<line x1="4" x2="4" y1="21" y2="14"/><line x1="4" x2="4" y1="10" y2="3"/><line x1="12" x2="12" y1="21" y2="12"/><line x1="12" x2="12" y1="8" y2="3"/><line x1="20" x2="20" y1="21" y2="16"/><line x1="20" x2="20" y1="12" y2="3"/><line x1="2" x2="6" y1="14" y2="14"/><line x1="10" x2="14" y1="8" y2="8"/><line x1="18" x2="22" y1="16" y2="16"/>',
  sparkles: '<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/>',
  ruler: '<path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z"/><path d="m14.5 12.5 2-2"/><path d="m11.5 9.5 2-2"/><path d="m8.5 6.5 2-2"/><path d="m17.5 15.5 2-2"/>',
  camera: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
};

export function icon(name, size = 18, className = '') {
  const path = SVG_PATHS[name] || '';
  const cls = className ? ` class="sf-icon ${className}"` : ' class="sf-icon"';
  return `<svg${cls} width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;
}

function isSizeOutOfStock(product, size) {
  const s = product?.stock;
  return Boolean(s && typeof s === 'object' && Object.prototype.hasOwnProperty.call(s, size) && Number(s[size]) <= 0);
}

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function toast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => {
    el.classList.remove('show');
    setTimeout(() => el.remove(), 280);
  }, 3200);
}

export function openModal({ title, content, onClose, wide = false, mountFn = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  const dialog = document.getElementById('modal-dialog');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  if (!backdrop || !dialog || !titleEl || !bodyEl) return;

  if (currentModalCleanup) {
    try { currentModalCleanup(); } catch { /* noop */ }
    currentModalCleanup = null;
  }

  titleEl.textContent = title || '';
  if (typeof content === 'string') {
    bodyEl.innerHTML = content;
  } else if (content instanceof Node) {
    bodyEl.innerHTML = '';
    bodyEl.appendChild(content);
  }
  dialog.classList.toggle('modal-wide', Boolean(wide));
  backdrop.hidden = false;
  document.body.classList.add('no-scroll');

  if (typeof mountFn === 'function') {
    currentModalCleanup = mountFn(bodyEl) || null;
  } else if (typeof onClose === 'function') {
    currentModalCleanup = onClose;
  }
  const origClose = onClose;
  if (mountFn && origClose) {
    const prev = currentModalCleanup;
    currentModalCleanup = () => {
      if (prev) prev();
      origClose();
    };
  }
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  const bodyEl = document.getElementById('modal-body');
  if (!backdrop || backdrop.hidden) return;
  if (currentModalCleanup) {
    try { currentModalCleanup(); } catch { /* noop */ }
    currentModalCleanup = null;
  }
  backdrop.hidden = true;
  if (bodyEl) bodyEl.innerHTML = '';
  if (document.getElementById('cart-drawer')?.hidden) {
    document.body.classList.remove('no-scroll');
  }
}

export function openCartDrawer() {
  const drawer = document.getElementById('cart-drawer');
  const backdrop = document.getElementById('cart-backdrop');
  if (!drawer || !backdrop) return;
  renderCartDrawer();
  backdrop.hidden = false;
  drawer.hidden = false;
  requestAnimationFrame(() => drawer.classList.add('open'));
  document.body.classList.add('no-scroll');
}

export function closeCartDrawer() {
  const drawer = document.getElementById('cart-drawer');
  const backdrop = document.getElementById('cart-backdrop');
  if (!drawer || !backdrop || drawer.hidden) return;
  drawer.classList.remove('open');
  backdrop.hidden = true;
  setTimeout(() => {
    drawer.hidden = true;
    if (document.getElementById('modal-backdrop')?.hidden) {
      document.body.classList.remove('no-scroll');
    }
  }, 240);
}

export function renderCartDrawer() {
  const body = document.getElementById('cart-drawer-body');
  if (!body) return;
  const cart = getCartDetailed();
  if (cart.items.length === 0) {
    body.innerHTML = `
      <div class="empty-state compact">
        <div class="empty-icon">${icon('bag', 34)}</div>
        <p>Tu carrito está vacío.</p>
        <a href="#/catalogo" class="btn btn-primary" data-close-drawer>Explorar catálogo</a>
      </div>`;
    body.querySelector('[data-close-drawer]')?.addEventListener('click', closeCartDrawer);
    return;
  }

  const shippingMsg = cart.freeShippingRemaining > 0
    ? `Te faltan <strong>${formatPrice(cart.freeShippingRemaining)}</strong> para envío gratis`
    : `Tenés <strong>envío gratis</strong> en este pedido`;

  body.innerHTML = `
    <div class="shipping-progress-box">
      <div class="shipping-progress-text">${shippingMsg}</div>
      <div class="progress-track"><div class="progress-fill" style="width:${cart.freeShippingProgress}%"></div></div>
    </div>
    <div class="drawer-items">
      ${cart.items.map((it) => `
        <div class="cart-mini-item">
          <a href="#/producto/${esc(it.id)}" class="cart-mini-thumb" data-close-drawer>
            <img src="${esc(it.product.thumb)}" alt="${esc(it.product.name)}" />
          </a>
          <div class="cart-mini-info">
            <a href="#/producto/${esc(it.id)}" class="cart-mini-name" data-close-drawer>${esc(it.product.name)}</a>
            <div class="cart-mini-meta">
              <span>${esc(it.product.brand)}</span> · <span>${esc(it.color)}</span> · <span>Talle ${esc(it.size)}</span>
            </div>
            <div class="cart-mini-row">
              <div class="qty-control sm">
                <button type="button" data-dec="${it.index}" aria-label="Quitar uno">−</button>
                <span>${it.qty}</span>
                <button type="button" data-inc="${it.index}" aria-label="Agregar uno">+</button>
              </div>
              <strong>${formatPrice(it.lineTotal)}</strong>
              <button type="button" class="link-danger" data-rem="${it.index}" aria-label="Eliminar">Quitar</button>
            </div>
          </div>
        </div>
      `).join('')}
    </div>
    <div class="drawer-footer">
      <div class="summary-line">
        <span>Subtotal</span>
        <strong>${formatPrice(cart.subtotal)}</strong>
      </div>
      ${cart.comboDiscount > 0 ? `
        <div class="summary-line discount">
          <span>Combo Conjunto (−${cart.comboPct}%)</span>
          <span>−${formatPrice(cart.comboDiscount)}</span>
        </div>` : ''}
      ${cart.couponDiscount > 0 ? `
        <div class="summary-line discount">
          <span>Cupón ${esc(cart.coupon)}</span>
          <span>−${formatPrice(cart.couponDiscount)}</span>
        </div>` : ''}
      <div class="drawer-actions">
        <a href="#/checkout" class="btn btn-primary btn-block" data-close-drawer>Finalizar compra</a>
        <a href="#/carrito" class="btn btn-ghost btn-block" data-close-drawer>Ver carrito completo</a>
      </div>
    </div>
  `;

  body.querySelectorAll('[data-close-drawer]').forEach((el) => el.addEventListener('click', closeCartDrawer));
  body.querySelectorAll('[data-dec]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.dec);
      const item = cart.items.find((x) => x.index === idx);
      if (item) updateCartQty(idx, item.qty - 1);
    })
  );
  body.querySelectorAll('[data-inc]').forEach((btn) =>
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.inc);
      const item = cart.items.find((x) => x.index === idx);
      if (item) updateCartQty(idx, item.qty + 1);
    })
  );
  body.querySelectorAll('[data-rem]').forEach((btn) =>
    btn.addEventListener('click', () => removeFromCart(Number(btn.dataset.rem)))
  );
}

export function openQuickViewModal(product) {
  if (!product) return;
  const colors = product.colors?.length ? product.colors : [{ name: 'Negro', hex: '#111111', image: product.thumb }];
  const startObj = colors[0];
  const images = product.images?.length ? product.images : [product.thumb];
  const initialImg = product.editorialImage || startObj.image || images[0];
  const transferPct = Number(STORE_CONFIG.transferDiscountPct || 0);
  const transferPrice = Math.round((product.price || 0) * (1 - transferPct / 100));

  const colorsHtml = colors.map((c, idx) => `
    <button type="button" class="swatch-btn ${idx === 0 ? 'active' : ''}"
      data-color-idx="${idx}" title="${esc(c.name)}" aria-label="Color ${esc(c.name)}"
      style="--swatch:${esc(c.hex)}"></button>
  `).join('');

  const sizes = product.sizes || ['Único'];
  const firstAvail = sizes.find((sz) => !isSizeOutOfStock(product, sz)) || '';

  const html = `
    <div class="qv-modal-grid">
      <div class="qv-media">
        <div class="qv-main-wrap ${product.editorialImage ? 'is-editorial' : ''}">
          <img id="qv-main-img" src="${esc(initialImg)}" alt="${esc(product.name)}" />
        </div>
        ${images.length > 1 ? `
          <div class="qv-thumbs">
            ${images.map((src, i) => `
              <button type="button" class="pd-thumb ${i === 0 ? 'active' : ''}" data-qv-thumb="${i}">
                <img src="${esc(src)}" alt="Vista ${i + 1}" />
              </button>
            `).join('')}
          </div>` : ''}
      </div>
      <div class="viewer-meta">
        <div class="pd-badges">
          <span class="badge badge-brand">${esc(product.brand)}</span>
          <span class="badge badge-cat">${esc(product.category)}</span>
        </div>
        <h4>${esc(product.name)}</h4>
        <div class="viewer-price">${formatPrice(product.price)}</div>
        ${transferPct > 0 ? `<div class="muted small"><strong>${formatPrice(transferPrice)}</strong> por transferencia (−${transferPct}%)</div>` : ''}
        <p class="muted small">${esc(product.description || `${product.category} urbana de ${product.brand}.`)}</p>
        <div>
          <p class="muted small" style="margin:0 0 6px">Color: <strong id="qv-color-label">${esc(startObj.name)}</strong></p>
          <div class="swatch-row">${colorsHtml}</div>
        </div>
        <div>
          <p class="muted small" style="margin:0 0 6px">Seleccioná tu talle:</p>
          <div class="size-pills" id="qv-sizes">
            ${sizes.map((s) => {
              const oos = isSizeOutOfStock(product, s);
              return `<button type="button" class="size-pill ${s === firstAvail ? 'active' : ''} ${oos ? 'out-of-stock' : ''}" data-size="${esc(s)}" ${oos ? 'disabled title="Sin stock"' : ''}>${esc(s)}</button>`;
            }).join('')}
          </div>
        </div>
        <div class="viewer-modal-actions">
          <button type="button" class="btn btn-primary btn-block" id="qv-add">Agregar al carrito</button>
          <a href="#/producto/${esc(product.id)}" class="btn btn-ghost btn-block" id="qv-detail">Ver ficha completa</a>
        </div>
      </div>
    </div>
  `;

  let selectedColor = startObj;
  let selectedSize = firstAvail;

  openModal({
    title: `Vista rápida · ${product.brand}`,
    content: html,
    wide: true,
    mountFn: (container) => {
      const mainWrap = container.querySelector('.qv-main-wrap');
      const mainImg = container.querySelector('#qv-main-img');
      const colorLabel = container.querySelector('#qv-color-label');
      const setQvImage = (src) => {
        if (!mainImg || !src) return;
        mainImg.src = src;
        mainWrap?.classList.toggle('is-editorial', Boolean(product.editorialImage && src === product.editorialImage));
      };

      container.querySelectorAll('[data-qv-thumb]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.qvThumb);
          if (images[idx]) setQvImage(images[idx]);
          container.querySelectorAll('[data-qv-thumb]').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
        });
      });

      container.querySelectorAll('[data-color-idx]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.dataset.colorIdx);
          selectedColor = colors[idx] || startObj;
          if (colorLabel) colorLabel.textContent = selectedColor.name;
          container.querySelectorAll('[data-color-idx]').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          if (selectedColor.image && mainImg) {
            setQvImage(selectedColor.image);
            const matchIdx = images.indexOf(selectedColor.image);
            container.querySelectorAll('[data-qv-thumb]').forEach((b) => {
              b.classList.toggle('active', Number(b.dataset.qvThumb) === matchIdx);
            });
          }
        });
      });

      container.querySelectorAll('#qv-sizes .size-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          container.querySelectorAll('#qv-sizes .size-pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          selectedSize = btn.dataset.size;
        });
      });

      container.querySelector('#qv-add')?.addEventListener('click', () => {
        if (!selectedSize) {
          toast('Sin stock disponible en los talles de esta prenda', 'error');
          return;
        }
        const ok = addToCart({
          id: product.id,
          color: selectedColor.name,
          colorHex: selectedColor.hex,
          size: selectedSize,
          qty: 1,
        });
        if (ok) toast(`Agregaste ${product.name} (${selectedSize}) al carrito`, 'success');
        else toast('Sin stock disponible para ese talle', 'error');
      });

      container.querySelector('#qv-detail')?.addEventListener('click', closeModal);
    },
  });
}

export function openSizeGuideModal() {
  openModal({
    title: 'Guía de talles (cm aproximados)',
    content: `
      <div class="size-guide">
        <h4>Remeras / Buzos / Camperas</h4>
        <table class="sf-table">
          <thead><tr><th>Talle</th><th>Ancho pecho</th><th>Largo</th></tr></thead>
          <tbody>
            <tr><td>S</td><td>52 cm</td><td>68 cm</td></tr>
            <tr><td>M</td><td>55 cm</td><td>71 cm</td></tr>
            <tr><td>L</td><td>58 cm</td><td>74 cm</td></tr>
            <tr><td>XL</td><td>61 cm</td><td>77 cm</td></tr>
            <tr><td>XXL</td><td>64 cm</td><td>79 cm</td></tr>
          </tbody>
        </table>
        <h4>Pantalones / Shorts</h4>
        <table class="sf-table">
          <thead><tr><th>Talle</th><th>Cintura</th><th>Largo pant.</th></tr></thead>
          <tbody>
            <tr><td>38</td><td>38 cm</td><td>100 cm</td></tr>
            <tr><td>40</td><td>40 cm</td><td>102 cm</td></tr>
            <tr><td>42</td><td>42 cm</td><td>104 cm</td></tr>
            <tr><td>44</td><td>44 cm</td><td>106 cm</td></tr>
            <tr><td>46</td><td>46 cm</td><td>108 cm</td></tr>
          </tbody>
        </table>
        <p class="muted small">Tip: si te gusta el fit oversize, elegí un talle más del que usás habitualmente.</p>
      </div>
    `,
  });
}

const SIZE_CHART = [
  { size: 'S', chest: 52, length: 68 },
  { size: 'M', chest: 55, length: 71 },
  { size: 'L', chest: 58, length: 74 },
  { size: 'XL', chest: 61, length: 77 },
  { size: 'XXL', chest: 64, length: 79 },
];

export function openSizeAdvisorModal(product, onSelectSize = null) {
  const allowed = product?.sizes?.length ? product.sizes : ['S', 'M', 'L', 'XL', 'XXL'];
  let height = 174;
  let weight = 72;
  let fit = 'regular';

  function computeRecommendation() {
    // Puntaje antropométrico calibrado para streetwear unisex (S a XXL)
    let score = (height - 158) * 0.045 + (weight - 54) * 0.068;
    if (fit === 'ajustado') score -= 0.7;
    if (fit === 'oversize') score += 0.9;

    let idx = 0;
    if (score < 1.25) idx = 0;
    else if (score < 2.45) idx = 1;
    else if (score < 3.65) idx = 2;
    else if (score < 4.95) idx = 3;
    else idx = 4;

    const target = SIZE_CHART[idx];
    // Mapear al talle más cercano disponible en la prenda
    const matched = allowed.includes(target.size)
      ? target.size
      : (allowed[Math.min(allowed.length - 1, idx)] || allowed[0]);
    const chartRow = SIZE_CHART.find((r) => r.size === matched) || target;
    const oos = product ? isSizeOutOfStock(product, matched) : false;
    return { size: matched, chest: chartRow.chest, length: chartRow.length, oos };
  }

  openModal({
    title: 'Asistente de talle',
    content: `
      <div class="advisor-wrap">
        <p class="muted small">Indicá tu altura, peso y cómo te gusta usar la prenda para calcular el talle ideal.</p>
        <div class="advisor-sliders">
          <div class="advisor-field">
            <div class="advisor-field-head">
              <span>Altura</span>
              <strong id="adv-h-val">${height} cm</strong>
            </div>
            <input type="range" id="adv-h" min="150" max="205" value="${height}" class="sf-range" />
          </div>
          <div class="advisor-field">
            <div class="advisor-field-head">
              <span>Peso</span>
              <strong id="adv-w-val">${weight} kg</strong>
            </div>
            <input type="range" id="adv-w" min="45" max="125" value="${weight}" class="sf-range" />
          </div>
        </div>

        <div class="advisor-fit-block">
          <span class="muted small">¿Cómo preferís el calce?</span>
          <div class="advisor-fit-pills" role="group" aria-label="Preferencia de calce">
            <button type="button" class="size-pill" data-adv-fit="ajustado">Ajustado</button>
            <button type="button" class="size-pill active" data-adv-fit="regular">Regular</button>
            <button type="button" class="size-pill" data-adv-fit="oversize">Oversize</button>
          </div>
        </div>

        <div class="advisor-result" id="adv-result"></div>

        <div class="advisor-actions">
          ${onSelectSize ? `<button type="button" class="btn btn-primary btn-block" id="adv-apply-btn">Seleccionar talle recomendado</button>` : ''}
          <button type="button" class="btn btn-ghost btn-block btn-sm" id="adv-guide-btn">Ver tabla completa de medidas</button>
        </div>
      </div>
    `,
    mountFn: (el) => {
      const hIn = el.querySelector('#adv-h');
      const wIn = el.querySelector('#adv-w');
      const hVal = el.querySelector('#adv-h-val');
      const wVal = el.querySelector('#adv-w-val');
      const resBox = el.querySelector('#adv-result');
      const applyBtn = el.querySelector('#adv-apply-btn');

      let currentRec = computeRecommendation();

      function refresh() {
        currentRec = computeRecommendation();
        const fitLabel = { ajustado: 'calce ajustado', regular: 'calce regular', oversize: 'calce oversize' }[fit];
        resBox.innerHTML = `
          <div class="advisor-badge">${esc(currentRec.size)}</div>
          <div>
            <div class="eyebrow">TALLE RECOMENDADO</div>
            <strong>Talle ${esc(currentRec.size)} · ${esc(fitLabel)}</strong>
            <div class="muted xs">Referencia aproximada: ${currentRec.chest} cm de pecho × ${currentRec.length} cm de largo.</div>
            ${currentRec.oos ? `<div class="field-error" style="margin-top:4px">Este talle figura sin stock actualmente.</div>` : ''}
          </div>
        `;
        if (applyBtn) {
          applyBtn.textContent = currentRec.oos ? `Talle ${currentRec.size} sin stock` : `Seleccionar talle ${currentRec.size}`;
          applyBtn.disabled = currentRec.oos;
        }
      }
      refresh();

      hIn.addEventListener('input', () => {
        height = Number(hIn.value);
        hVal.textContent = `${height} cm`;
        refresh();
      });
      wIn.addEventListener('input', () => {
        weight = Number(wIn.value);
        wVal.textContent = `${weight} kg`;
        refresh();
      });
      el.querySelectorAll('[data-adv-fit]').forEach((btn) => {
        btn.addEventListener('click', () => {
          fit = btn.dataset.advFit;
          el.querySelectorAll('[data-adv-fit]').forEach((b) => b.classList.toggle('active', b === btn));
          refresh();
        });
      });
      applyBtn?.addEventListener('click', () => {
        if (onSelectSize && currentRec && !currentRec.oos) {
          onSelectSize(currentRec.size);
          closeModal();
          toast(`Talle ${currentRec.size} seleccionado`, 'success');
        }
      });
      el.querySelector('#adv-guide-btn')?.addEventListener('click', () => {
        openSizeGuideModal();
      });
    },
  });
}

function compressPhotoFile(file, maxSide = 1200) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer tu foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo no es una imagen válida.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const scale = maxSide / Math.max(width, height);
          width = Math.max(1, Math.round(width * scale));
          height = Math.max(1, Math.round(height * scale));
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.88));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function openTryOnModal(product, selectedColor = null) {
  if (!product) return;
  const colorObj = selectedColor || product.colors?.[0] || { name: 'Negro', hex: '#111111', image: product.thumb };
  const garmentImg = colorObj.image || product.thumb;
  const tryonCfg = SITE_SETTINGS.tryon || {};
  const isConfigured = Boolean(tryonCfg.configured);

  let userDataUrl = '';
  let running = false;

  openModal({
    title: `Probador Virtual IA · ${product.brand}`,
    wide: true,
    content: `
      <div class="tryon-wrap">
        <div class="tryon-grid">
          <div class="tryon-panel">
            <span class="eyebrow">1. PRENDA ELEGIDA</span>
            <div class="tryon-garment-box">
              <img src="${esc(garmentImg)}" alt="${esc(product.name)}" />
              <div class="tryon-garment-meta">
                <strong>${esc(product.name)}</strong>
                <span class="muted xs">Color: ${esc(colorObj.name)} · ${formatPrice(product.price)}</span>
              </div>
            </div>

            <span class="eyebrow" style="margin-top:12px">2. SUBÍ TU FOTO</span>
            <label class="tryon-dropzone" id="tryon-dropzone">
              <input type="file" id="tryon-file" accept="image/jpeg,image/png,image/webp" hidden />
              <div class="tryon-drop-inner" id="tryon-drop-inner">
                ${icon('upload', 26)}
                <strong>Elegí una foto tuya</strong>
                <span class="muted xs">Frente o 3/4, buena luz, fondo simple (JPG/PNG/WebP)</span>
              </div>
              <img id="tryon-user-preview" class="tryon-preview-img" hidden alt="Tu foto" />
            </label>

            ${!isConfigured ? `
              <div class="info-box tryon-setup-note">
                <strong>Activación pendiente (para el dueño):</strong>
                <p class="xs muted" style="margin:4px 0 0">Cargá tu API Key de FASHN AI o fal.ai en <a href="#/admin" class="link-btn" id="tryon-go-admin">Panel Admin → Probador IA</a> para generar pruebas reales con fotos de clientes.</p>
              </div>` : ''}

            <button type="button" class="btn btn-primary btn-block btn-lg" id="tryon-run-btn" disabled>
              ${icon('sparkles', 17)} Generar prueba virtual
            </button>
            <div class="muted xs" id="tryon-status-note">Tu foto se usa únicamente para generar la vista previa y no se almacena en la tienda.</div>
          </div>

          <div class="tryon-panel">
            <span class="eyebrow">3. RESULTADO</span>
            <div class="tryon-result-stage" id="tryon-result-stage">
              <div class="tryon-placeholder">
                ${icon('camera', 34)}
                <p>Subí tu foto a la izquierda y tocá <strong>Generar prueba virtual</strong> para ver cómo te queda esta prenda.</p>
              </div>
            </div>
            <div class="tryon-result-actions" id="tryon-result-actions" hidden>
              <a href="#" download="streetflow-tryon.jpg" class="btn btn-outline btn-sm" id="tryon-download-btn" target="_blank" rel="noopener">
                ${icon('download', 15)} Descargar foto
              </a>
              <button type="button" class="btn btn-ghost btn-sm" id="tryon-retry-btn">Probar otra foto</button>
            </div>
          </div>
        </div>
      </div>
    `,
    mountFn: (el) => {
      const fileInp = el.querySelector('#tryon-file');
      const dropInner = el.querySelector('#tryon-drop-inner');
      const previewImg = el.querySelector('#tryon-user-preview');
      const runBtn = el.querySelector('#tryon-run-btn');
      const stage = el.querySelector('#tryon-result-stage');
      const actions = el.querySelector('#tryon-result-actions');
      const downloadBtn = el.querySelector('#tryon-download-btn');
      const noteEl = el.querySelector('#tryon-status-note');

      el.querySelector('#tryon-go-admin')?.addEventListener('click', closeModal);

      fileInp.addEventListener('change', async () => {
        const f = fileInp.files?.[0];
        if (!f) return;
        try {
          userDataUrl = await compressPhotoFile(f, 1200);
          previewImg.src = userDataUrl;
          previewImg.hidden = false;
          dropInner.hidden = true;
          runBtn.disabled = false;
        } catch (err) {
          toast(err.message || 'No se pudo procesar la foto', 'error');
        }
      });

      el.querySelector('#tryon-retry-btn')?.addEventListener('click', () => {
        fileInp.value = '';
        fileInp.click();
      });

      runBtn.addEventListener('click', async () => {
        if (!userDataUrl || running) return;
        running = true;
        runBtn.disabled = true;
        actions.hidden = true;
        stage.innerHTML = `
          <div class="tryon-loading">
            <div class="loader-ring"></div>
            <strong>Ajustando la prenda a tu foto…</strong>
            <span class="muted xs">Suele demorar entre 10 y 25 segundos.</span>
          </div>`;
        try {
          const res = await fetch('/api/tryon', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              productId: product.id,
              color: colorObj.name,
              photoDataUrl: userDataUrl,
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok || !data.resultUrl) {
            const msg = data.error || 'No se pudo generar la prueba virtual.';
            stage.innerHTML = `
              <div class="tryon-placeholder">
                ${icon('alert', 32)}
                <p>${esc(msg)}</p>
                ${data.notConfigured ? `<a href="#/admin" class="btn btn-outline btn-sm" id="tryon-err-admin">Configurar en Panel Admin</a>` : ''}
              </div>`;
            stage.querySelector('#tryon-err-admin')?.addEventListener('click', closeModal);
            toast(msg, 'error');
            return;
          }
          stage.innerHTML = `<img class="tryon-result-img" src="${esc(data.resultUrl)}" alt="Resultado prueba virtual" />`;
          downloadBtn.href = data.resultUrl;
          actions.hidden = false;
          if (typeof data.remaining === 'number') {
            noteEl.textContent = `Prueba lista. Te quedan ${data.remaining} prueba${data.remaining === 1 ? '' : 's'} disponible${data.remaining === 1 ? '' : 's'} esta hora.`;
          }
          toast('Prueba virtual generada', 'success');
        } catch {
          stage.innerHTML = `<div class="tryon-placeholder">${icon('alert', 32)}<p>Error de conexión al generar la prueba.</p></div>`;
          toast('Error de conexión con el servidor', 'error');
        } finally {
          running = false;
          runBtn.disabled = !userDataUrl;
        }
      });
    },
  });
}

export function openMyOrdersModal() {
  const entries = getOrderEntries();
  if (entries.length === 0) {
    openModal({
      title: 'Mis pedidos',
      content: `<div class="empty-state compact"><div class="empty-icon">${icon('receipt', 32)}</div><p>Todavía no realizaste pedidos desde este navegador.</p><a href="#/catalogo" class="btn btn-primary" id="orders-go-cat">Ver catálogo</a></div>`,
      mountFn: (el) => {
        el.querySelector('#orders-go-cat')?.addEventListener('click', closeModal);
      },
    });
    return;
  }
  openModal({
    title: 'Mis pedidos recientes',
    content: `
      <div class="orders-list">
        ${entries.map(({ id, token }) => `
          <a href="#/pedido/${esc(id)}${token ? `?t=${encodeURIComponent(token)}` : ''}" class="order-link-row" data-close-modal>
            <span class="mono">${esc(id)}</span>
            <span>Ver comprobante →</span>
          </a>
        `).join('')}
      </div>
    `,
    mountFn: (el) => {
      el.querySelectorAll('[data-close-modal]').forEach((a) => a.addEventListener('click', closeModal));
    },
  });
}

export function renderProductCard(product, { showSecondImage = true } = {}) {
  const hasEditorial = Boolean(product.editorialThumb || product.editorialImage);
  const primarySrc = hasEditorial ? (product.editorialThumb || product.editorialImage) : product.thumb;
  const secondSrc = hasEditorial
    ? product.thumb
    : (product.colors?.[1]?.thumb || product.images?.[1] || '');
  const hasSecond = showSecondImage && Boolean(secondSrc) && secondSrc !== primarySrc;
  const firstColor = product.colors?.[0] || { name: 'Negro', hex: '#111111' };
  const badges = [];
  if (product.tags?.includes('oferta')) badges.push('<span class="badge badge-sale">OFERTA</span>');
  else if (product.tags?.includes('nuevo')) badges.push('<span class="badge badge-new">NUEVO</span>');
  else if (product.tags?.includes('destacado')) badges.push('<span class="badge badge-hot">TOP</span>');

  const compareHtml = product.compareAtPrice && product.compareAtPrice > product.price
    ? `<span class="price-old">${formatPrice(product.compareAtPrice)}</span>`
    : '';

  const swatches = (product.colors || []).slice(0, 4).map((c) => `
    <span class="mini-swatch" title="${esc(c.name)}" style="background:${esc(c.hex)}"></span>
  `).join('');

  return `
    <article class="product-card" data-product-id="${esc(product.id)}" data-tilt>
      <div class="card-media ${hasEditorial ? 'has-editorial' : ''}">
        <a href="#/producto/${esc(product.id)}" class="card-img-link" aria-label="${esc(product.name)}">
          <img class="card-img primary ${hasEditorial ? 'editorial' : ''}" src="${esc(primarySrc)}" alt="${esc(product.name)}" loading="lazy" decoding="async" />
          ${hasSecond ? `<img class="card-img secondary" src="${esc(secondSrc)}" alt="" loading="lazy" decoding="async" aria-hidden="true" />` : ''}
        </a>
        <div class="card-badges">
          <span class="badge badge-brand">${esc(product.brand)}</span>
          ${badges.join('')}
        </div>
        <div class="card-float-actions">
          <button type="button" class="card-icon-btn btn-quick-view" data-quick-view="${esc(product.id)}" title="Vista rápida" aria-label="Vista rápida de ${esc(product.name)}">${icon('eye', 17)}</button>
          <button type="button" class="card-icon-btn btn-quick-add" data-quick-add="${esc(product.id)}" title="Agregar rápido" aria-label="Agregar ${esc(product.name)} al carrito">+</button>
        </div>
        <div class="quick-size-popover" hidden data-popover-for="${esc(product.id)}">
          <div class="qsp-title">Elegí tu talle</div>
          <div class="qsp-sizes">
            ${(product.sizes || ['Único']).map((s) => {
              const oos = isSizeOutOfStock(product, s);
              return `<button type="button" class="qsp-btn ${oos ? 'out-of-stock' : ''}" data-qsp-id="${esc(product.id)}" data-qsp-size="${esc(s)}" data-qsp-color="${esc(firstColor.name)}" data-qsp-hex="${esc(firstColor.hex)}" ${oos ? 'disabled title="Sin stock"' : ''}>${esc(s)}</button>`;
            }).join('')}
          </div>
        </div>
      </div>
      <div class="card-body">
        <a href="#/producto/${esc(product.id)}" class="card-title">${esc(product.name)}</a>
        <div class="card-meta-row">
          <div class="card-price">
            <span class="price-now">${formatPrice(product.price)}</span>
            ${compareHtml}
          </div>
          <div class="mini-swatches">${swatches}</div>
        </div>
      </div>
    </article>
  `;
}

export function bindProductCardEvents(root) {
  if (!root) return;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  root.querySelectorAll('[data-quick-view]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.quickView;
      import('./store.js').then(({ getProduct }) => {
        const p = getProduct(id);
        if (p) openQuickViewModal(p);
      });
    });
  });

  root.querySelectorAll('[data-quick-add]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.quickAdd;
      const pop = root.querySelector(`[data-popover-for="${CSS.escape(id)}"]`);
      root.querySelectorAll('.quick-size-popover').forEach((p) => {
        if (p !== pop) p.hidden = true;
      });
      if (pop) pop.hidden = !pop.hidden;
    });
  });

  root.querySelectorAll('.qsp-btn').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const { qspId, qspSize, qspColor, qspHex } = btn.dataset;
      addToCart({ id: qspId, size: qspSize, color: qspColor, colorHex: qspHex, qty: 1 });
      const pop = btn.closest('.quick-size-popover');
      if (pop) pop.hidden = true;
      toast(`Agregado talle ${qspSize} al carrito`, 'success');
    });
  });

  if (!reducedMotion && window.matchMedia?.('(pointer: fine)').matches) {
    root.querySelectorAll('[data-tilt]').forEach((card) => {
      card.addEventListener('pointermove', (e) => {
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / r.width - 0.5;
        const py = (e.clientY - r.top) / r.height - 0.5;
        card.style.setProperty('--ry', `${(px * 7).toFixed(2)}deg`);
        card.style.setProperty('--rx', `${(-py * 7).toFixed(2)}deg`);
      });
      card.addEventListener('pointerleave', () => {
        card.style.setProperty('--ry', '0deg');
        card.style.setProperty('--rx', '0deg');
      });
    });
  }
}
