// Utilidades de UI: escape HTML, toasts, modal, drawer de carrito, visor 3D modal, guía de talles
import { formatPrice } from './config.js';
import { addToCart, getCartDetailed, getOrderEntries, removeFromCart, updateCartQty } from './store.js';

let currentModalCleanup = null;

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
        <div class="empty-emoji">🛒</div>
        <p>Tu carrito está vacío.</p>
        <a href="#/catalogo" class="btn btn-primary" data-close-drawer>Explorar catálogo</a>
      </div>`;
    body.querySelector('[data-close-drawer]')?.addEventListener('click', closeCartDrawer);
    return;
  }

  const shippingMsg = cart.freeShippingRemaining > 0
    ? `Te faltan <strong>${formatPrice(cart.freeShippingRemaining)}</strong> para envío gratis`
    : `🎉 ¡Tenés <strong>envío gratis</strong>!`;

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

export function open3DViewerModal(product, initialColorHex = null) {
  if (!product) return;
  const startObj = (product.colors || []).find((c) => c.hex === initialColorHex) || product.colors?.[0] || { name: 'Negro', hex: '#111111', print: null };
  const startColor = startObj.hex;
  const colorsHtml = (product.colors || []).map((c) => `
    <button type="button" class="swatch-btn ${c.hex === startColor ? 'active' : ''}"
      data-color-hex="${esc(c.hex)}" data-color-name="${esc(c.name)}" data-color-print="${esc(c.print || '')}"
      title="${esc(c.name)}" aria-label="Color ${esc(c.name)}"
      style="--swatch:${esc(c.hex)}"></button>
  `).join('');

  const html = `
    <div class="viewer-modal-grid">
      <div class="viewer-stage" id="modal-3d-stage">
        <div class="viewer-controls-bar" role="group" aria-label="Opciones del modelo 3D">
          <div class="viewer-seg">
            <button type="button" class="viewer-ctrl-btn active" data-gender="male">Hombre</button>
            <button type="button" class="viewer-ctrl-btn" data-gender="female">Mujer</button>
          </div>
          <button type="button" class="viewer-toggle-btn" id="modal-3d-fullset" aria-pressed="false">Conjunto completo</button>
        </div>
        <div class="viewer-loading">Cargando modelo 3D…</div>
        <span class="viewer-hint">Arrastrá para girar · Rueda para zoom</span>
      </div>
      <div class="viewer-meta">
        <span class="badge badge-brand">${esc(product.brand)}</span>
        <h4>${esc(product.name)}</h4>
        <div class="viewer-price">${formatPrice(product.price)}</div>
        <p class="muted">Modelo 3D de referencia (Hombre / Mujer) para ver calce y caída de la prenda (<strong>${esc(product.category)}</strong>).</p>
        <div class="swatch-row">${colorsHtml}</div>
        <p class="muted small">Seleccioná tu talle:</p>
        <div class="size-pills" id="modal-3d-sizes">
          ${(product.sizes || ['Único']).map((s) => {
            const oos = isSizeOutOfStock(product, s);
            const isFirstAvail = !oos && s === ((product.sizes || ['Único']).find((sz) => !isSizeOutOfStock(product, sz)) || '');
            return `<button type="button" class="size-pill ${isFirstAvail ? 'active' : ''} ${oos ? 'out-of-stock' : ''}" data-size="${esc(s)}" ${oos ? 'disabled title="Sin stock"' : ''}>${esc(s)}</button>`;
          }).join('')}
        </div>
        <div class="viewer-modal-actions">
          <button type="button" class="btn btn-primary btn-block" id="modal-3d-add">Agregar al carrito</button>
          <a href="#/producto/${esc(product.id)}" class="btn btn-ghost btn-block" id="modal-3d-detail">Ver ficha completa</a>
        </div>
      </div>
    </div>
  `;

  let viewerHandle = null;
  let selectedHex = startColor;
  let selectedColorName = startObj.name || 'Negro';
  let selectedPrint = startObj.print || null;
  let selectedSize = (product.sizes || ['Único']).find((sz) => !isSizeOutOfStock(product, sz)) || '';
  let selectedGender = 'male';
  let fullSet = false;

  openModal({
    title: `Vista 3D · ${product.brand}`,
    content: html,
    wide: true,
    mountFn: (container) => {
      const stage = container.querySelector('#modal-3d-stage');
      let cancelled = false;

      import('./three/viewer.js').then(({ mountViewer }) => {
        if (cancelled) return;
        viewerHandle = mountViewer(stage, {
          type: product.model3d || 'tshirt',
          color: selectedHex,
          brand: product.brand,
          print: selectedPrint,
          gender: selectedGender,
          fullSet,
        });
      }).catch((err) => {
        console.error('Error cargando visor 3D:', err);
        stage.innerHTML = `<div class="viewer-loading">No se pudo iniciar WebGL en este navegador.</div>`;
      });

      container.querySelectorAll('[data-gender]').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedGender = btn.dataset.gender;
          container.querySelectorAll('[data-gender]').forEach((b) => b.classList.toggle('active', b === btn));
          viewerHandle?.setGender(selectedGender);
        });
      });

      container.querySelector('#modal-3d-fullset')?.addEventListener('click', (e) => {
        fullSet = !fullSet;
        e.currentTarget.classList.toggle('active', fullSet);
        e.currentTarget.setAttribute('aria-pressed', String(fullSet));
        viewerHandle?.setFullSet(fullSet);
      });

      container.querySelectorAll('.swatch-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          container.querySelectorAll('.swatch-btn').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          selectedHex = btn.dataset.colorHex;
          selectedColorName = btn.dataset.colorName;
          selectedPrint = btn.dataset.colorPrint || null;
          viewerHandle?.setColor(selectedHex, selectedPrint);
        });
      });

      container.querySelectorAll('#modal-3d-sizes .size-pill').forEach((btn) => {
        btn.addEventListener('click', () => {
          if (btn.disabled) return;
          container.querySelectorAll('#modal-3d-sizes .size-pill').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          selectedSize = btn.dataset.size;
        });
      });

      container.querySelector('#modal-3d-add')?.addEventListener('click', () => {
        if (!selectedSize) {
          toast('Sin stock disponible en los talles de esta prenda', 'error');
          return;
        }
        const ok = addToCart({ id: product.id, color: selectedColorName, colorHex: selectedHex, size: selectedSize, qty: 1 });
        if (ok) toast(`Agregaste ${product.name} (${selectedSize}) al carrito`, 'success');
        else toast('Sin stock disponible para ese talle', 'error');
      });

      container.querySelector('#modal-3d-detail')?.addEventListener('click', closeModal);

      return () => {
        cancelled = true;
        viewerHandle?.dispose();
        viewerHandle = null;
      };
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

export function openMyOrdersModal() {
  const entries = getOrderEntries();
  if (entries.length === 0) {
    openModal({
      title: 'Mis pedidos',
      content: `<div class="empty-state compact"><p>Todavía no realizaste pedidos desde este navegador.</p><a href="#/catalogo" class="btn btn-primary" id="orders-go-cat">Ver catálogo</a></div>`,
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
  const secondSrc = product.colors?.[1]?.thumb || product.images?.[1] || '';
  const hasSecond = showSecondImage && Boolean(secondSrc);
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
      <div class="card-media">
        <a href="#/producto/${esc(product.id)}" class="card-img-link" aria-label="${esc(product.name)}">
          <img class="card-img primary" src="${esc(product.thumb)}" alt="${esc(product.name)}" loading="lazy" decoding="async" />
          ${hasSecond ? `<img class="card-img secondary" src="${esc(secondSrc)}" alt="" loading="lazy" decoding="async" aria-hidden="true" />` : ''}
        </a>
        <div class="card-badges">
          <span class="badge badge-brand">${esc(product.brand)}</span>
          ${badges.join('')}
        </div>
        <div class="card-float-actions">
          <button type="button" class="card-icon-btn btn-view-3d" data-view-3d="${esc(product.id)}" title="Ver en 3D" aria-label="Ver ${esc(product.name)} en 3D">3D</button>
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

  root.querySelectorAll('[data-view-3d]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.view3d;
      import('./store.js').then(({ getProduct }) => {
        const p = getProduct(id);
        if (p) open3DViewerModal(p);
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
