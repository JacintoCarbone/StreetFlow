// Vista Producto: galería con zoom + toggle Fotos/3D, selector color (recolorea 3D en vivo), talle, guía de talles, stock, compartir, relacionados
import { SITE_SETTINGS, STORE_CONFIG, formatPrice, getStoreName, whatsappUrl } from '../config.js';
import { addToCart, getProduct, state } from '../store.js';
import { bindProductCardEvents, esc, openCartDrawer, openSizeGuideModal, renderProductCard, toast } from '../ui.js';

export function renderProduct(app, id) {
  const product = getProduct(id);
  if (!product) {
    app.innerHTML = `
      <section class="section page-section">
        <div class="empty-state">
          <div class="empty-emoji">😕</div>
          <h2>Producto no encontrado</h2>
          <p class="muted">Puede que este artículo ya no esté disponible.</p>
          <a href="#/catalogo" class="btn btn-primary">Volver al catálogo</a>
        </div>
      </section>`;
    return null;
  }

  document.title = `${product.name} · ${getStoreName()}`;

  const images = product.images && product.images.length > 0 ? product.images : [product.thumb];
  const colors = product.colors && product.colors.length > 0 ? product.colors : [{ name: 'Negro', hex: '#111111' }];
  const sizes = product.sizes && product.sizes.length > 0 ? product.sizes : ['Único'];
  const stockMap = product.stock && typeof product.stock === 'object' ? product.stock : null;
  const getSizeStock = (sz) => (stockMap && Object.prototype.hasOwnProperty.call(stockMap, sz) ? Math.max(0, Number(stockMap[sz]) || 0) : null);
  const availableSizes = sizes.filter((s) => getSizeStock(s) !== 0);

  let selectedColor = colors[0];
  let selectedSize = availableSizes.length === 1 ? availableSizes[0] : '';
  let qty = 1;
  let mode = 'photos';
  let activeImg = 0;
  let viewerHandle = null;
  let selectedGender = 'male';
  let fullSet = false;
  let disposed = false;

  const sameDesign = state.products.filter((p) => p.id !== product.id && product.designId && p.designId === product.designId);
  const sameBrand = state.products.filter((p) => p.id !== product.id && (!product.designId || p.designId !== product.designId) && p.brand === product.brand);
  const related = [...sameDesign, ...sameBrand].slice(0, 8);

  const zeroInst = Object.entries(STORE_CONFIG.creditInstallments || {})
    .filter(([, rate]) => Number(rate) === 0)
    .map(([n]) => Number(n))
    .sort((a, b) => b - a)[0] || 1;
  const cuotaAmt = zeroInst > 1 ? Math.round((product.price || 0) / zeroInst) : 0;
  const transferPct = Number(STORE_CONFIG.transferDiscountPct || 0);
  const transferPrice = Math.round((product.price || 0) * (1 - transferPct / 100));
  const showroomName = SITE_SETTINGS.contact?.showroomName || 'Showroom Montevideo';
  const hasWhatsapp = Boolean(whatsappUrl());

  app.innerHTML = `
    <section class="section page-section product-detail-page">
      <nav class="breadcrumbs" aria-label="Ruta">
        <a href="#/">Inicio</a> /
        <a href="#/catalogo">Catálogo</a> /
        <a href="#/catalogo?cat=${encodeURIComponent(product.category)}">${esc(product.category)}</a> /
        <span>${esc(product.name)}</span>
      </nav>

      <div class="pd-grid">
        <!-- Media: Fotos / 3D -->
        <div class="pd-media">
          <div class="pd-mode-toggle" role="tablist">
            <button type="button" class="mode-btn active" data-mode="photos" role="tab" aria-selected="true">Fotos</button>
            <button type="button" class="mode-btn" data-mode="3d" role="tab" aria-selected="false">Vista 3D ✦</button>
          </div>

          <div class="pd-stage" id="pd-photo-stage">
            <div class="pd-zoom-box" id="pd-zoom-box">
              <img id="pd-main-img" src="${esc(images[0])}" alt="${esc(product.name)}" />
            </div>
            ${images.length > 1 ? `
              <div class="pd-thumbs">
                ${images.map((src, i) => `
                  <button type="button" class="pd-thumb ${i === 0 ? 'active' : ''}" data-thumb-idx="${i}">
                    <img src="${esc(src)}" alt="Vista ${i + 1}" />
                  </button>
                `).join('')}
              </div>` : ''}
          </div>

          <div class="pd-stage viewer-stage" id="pd-3d-stage" hidden>
            <div class="viewer-controls-bar" role="group" aria-label="Opciones del modelo 3D">
              <div class="viewer-seg">
                <button type="button" class="viewer-ctrl-btn active" data-gender="male">Hombre</button>
                <button type="button" class="viewer-ctrl-btn" data-gender="female">Mujer</button>
              </div>
              <button type="button" class="viewer-toggle-btn" id="pd-3d-fullset" aria-pressed="false">Conjunto completo</button>
            </div>
            <div class="viewer-loading">Cargando modelo 3D…</div>
            <span class="viewer-hint">Arrastrá para girar · Rueda para zoom</span>
            <button type="button" class="viewer-reset-btn" id="pd-3d-reset" title="Centrar vista">↺</button>
          </div>
        </div>

        <!-- Info -->
        <div class="pd-info">
          <div class="pd-badges">
            <a href="#/catalogo?marca=${encodeURIComponent(product.brand)}" class="badge badge-brand">${esc(product.brand)}</a>
            <span class="badge badge-cat">${esc(product.category)}</span>
            ${product.tags?.includes('oferta') ? '<span class="badge badge-sale">OFERTA</span>' : ''}
            ${product.tags?.includes('nuevo') ? '<span class="badge badge-new">NUEVO</span>' : ''}
          </div>

          <h1 class="pd-title">${esc(product.name)}</h1>

          <div class="pd-price-block">
            <div class="pd-price-main">
              <span class="pd-price">${formatPrice(product.price)}</span>
              ${product.compareAtPrice && product.compareAtPrice > product.price ? `<span class="price-old lg">${formatPrice(product.compareAtPrice)}</span>` : ''}
            </div>
            <div class="pd-pay-hints">
              ${transferPct > 0 ? `<span><strong>${formatPrice(transferPrice)}</strong> por transferencia (−${transferPct}%)</span>` : ''}
              ${zeroInst > 1 ? `<span><strong>${zeroInst} cuotas sin interés</strong> de ${formatPrice(cuotaAmt)}</span>` : ''}
            </div>
          </div>

          <p class="pd-desc">${esc(product.description || `${product.category} urbana de ${product.brand}. Corte cómodo y terminaciones de calidad.`)}</p>

          <!-- Color -->
          <div class="pd-option">
            <div class="pd-option-head">
              <span>Color: <strong id="pd-color-label">${esc(selectedColor.name)}</strong></span>
            </div>
            <div class="swatch-row">
              ${colors.map((c, i) => `
                <button type="button" class="swatch-btn lg ${i === 0 ? 'active' : ''}"
                  data-color-idx="${i}" title="${esc(c.name)}" aria-label="Color ${esc(c.name)}"
                  style="--swatch:${esc(c.hex)}"></button>
              `).join('')}
            </div>
          </div>

          <!-- Talle -->
          <div class="pd-option">
            <div class="pd-option-head">
              <span>Talle: <strong id="pd-size-label">${selectedSize ? esc(selectedSize) : (availableSizes.length === 0 ? 'Sin stock' : 'Elegí uno')}</strong></span>
              <button type="button" class="link-btn" id="btn-size-guide">Guía de talles</button>
            </div>
            <div class="size-pills lg" id="pd-sizes">
              ${sizes.map((s) => {
                const st = getSizeStock(s);
                const oos = st === 0;
                return `<button type="button" class="size-pill ${selectedSize === s ? 'active' : ''} ${oos ? 'out-of-stock' : ''}" data-size="${esc(s)}" ${oos ? 'disabled title="Sin stock"' : ''}>${esc(s)}</button>`;
              }).join('')}
            </div>
            <div class="stock-hint" id="pd-stock-hint" hidden></div>
            <div class="field-error" id="pd-size-err" hidden>Elegí un talle antes de agregar al carrito.</div>
          </div>

          <!-- Cantidad + Agregar -->
          <div class="pd-buy-row">
            <div class="qty-control">
              <button type="button" id="pd-qty-dec" aria-label="Disminuir cantidad">−</button>
              <span id="pd-qty-val">1</span>
              <button type="button" id="pd-qty-inc" aria-label="Aumentar cantidad">+</button>
            </div>
            <button type="button" class="btn btn-primary btn-lg flex-1" id="pd-add-btn" ${availableSizes.length === 0 ? 'disabled' : ''}>
              ${availableSizes.length === 0 ? 'Sin stock disponible' : 'Agregá al carrito'}
            </button>
          </div>

          <div class="pd-secondary-actions">
            ${hasWhatsapp ? `<button type="button" class="btn btn-ghost btn-sm" id="pd-wa-btn">💬 Consultar por WhatsApp</button>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" id="pd-share-btn">↗ Compartir prenda</button>
          </div>

          <div class="pd-perks">
            <div>🚚 Envío gratis desde ${formatPrice(STORE_CONFIG.freeShippingFrom)}</div>
            <div>🏪 Retiro sin cargo en ${esc(showroomName)}</div>
            <div>🔄 Cambios de talle por 30 días</div>
          </div>
        </div>
      </div>

      ${related.length > 0 ? `
      <div class="related-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">MISMO DISEÑO &amp; MARCA</span>
            <h2>Completá el conjunto</h2>
          </div>
        </div>
        <div class="product-grid cols-4">
          ${related.map((p) => renderProductCard(p)).join('')}
        </div>
      </div>` : ''}
    </section>
  `;

  bindProductCardEvents(app);

  // Zoom hover en foto
  const zoomBox = app.querySelector('#pd-zoom-box');
  const mainImg = app.querySelector('#pd-main-img');
  if (zoomBox && mainImg) {
    zoomBox.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = zoomBox.getBoundingClientRect();
      const ox = ((e.clientX - r.left) / r.width) * 100;
      const oy = ((e.clientY - r.top) / r.height) * 100;
      mainImg.style.transformOrigin = `${ox}% ${oy}%`;
      mainImg.classList.add('zoomed');
    });
    zoomBox.addEventListener('pointerleave', () => {
      mainImg.classList.remove('zoomed');
    });
  }

  // Miniaturas
  app.querySelectorAll('[data-thumb-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeImg = Number(btn.dataset.thumbIdx);
      mainImg.src = images[activeImg];
      app.querySelectorAll('[data-thumb-idx]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Toggle Fotos / 3D
  const photoStage = app.querySelector('#pd-photo-stage');
  const stage3d = app.querySelector('#pd-3d-stage');
  app.querySelectorAll('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.mode;
      if (nextMode === mode) return;
      mode = nextMode;
      app.querySelectorAll('.mode-btn').forEach((b) => {
        const active = b.dataset.mode === mode;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      if (mode === '3d') {
        photoStage.hidden = true;
        stage3d.hidden = false;
        if (!viewerHandle) {
          import('../three/viewer.js').then(({ mountViewer }) => {
            if (disposed || mode !== '3d') return;
            viewerHandle = mountViewer(stage3d, {
              type: product.model3d || 'tshirt',
              color: selectedColor.hex,
              brand: product.brand,
              print: selectedColor.print || null,
              gender: selectedGender,
              fullSet,
            });
          }).catch(() => {
            stage3d.innerHTML = `<div class="viewer-loading">No se pudo iniciar el visor 3D.</div>`;
          });
        }
      } else {
        stage3d.hidden = true;
        photoStage.hidden = false;
      }
    });
  });

  app.querySelector('#pd-3d-reset')?.addEventListener('click', () => viewerHandle?.resetCamera());

  // Controles Hombre/Mujer y Conjunto completo
  app.querySelectorAll('#pd-3d-stage [data-gender]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedGender = btn.dataset.gender;
      app.querySelectorAll('#pd-3d-stage [data-gender]').forEach((b) => b.classList.toggle('active', b === btn));
      viewerHandle?.setGender(selectedGender);
    });
  });
  app.querySelector('#pd-3d-fullset')?.addEventListener('click', (e) => {
    fullSet = !fullSet;
    e.currentTarget.classList.toggle('active', fullSet);
    e.currentTarget.setAttribute('aria-pressed', String(fullSet));
    viewerHandle?.setFullSet(fullSet);
  });

  // Color (cambia foto principal, miniatura activa y estampa/color 3D en vivo)
  app.querySelectorAll('[data-color-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.colorIdx);
      selectedColor = colors[idx];
      app.querySelector('#pd-color-label').textContent = selectedColor.name;
      app.querySelectorAll('[data-color-idx]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (selectedColor.image && mainImg) {
        mainImg.src = selectedColor.image;
        const matchIdx = images.indexOf(selectedColor.image);
        app.querySelectorAll('[data-thumb-idx]').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.thumbIdx) === matchIdx);
        });
      }
      // Actualizar miniaturas si el color tiene su propia sheet
      if (selectedColor.sheet) {
        const lastThumb = app.querySelector(`[data-thumb-idx="${images.length - 1}"] img`);
        if (lastThumb && images.length > colors.length) {
          lastThumb.src = selectedColor.sheet;
          images[images.length - 1] = selectedColor.sheet;
        }
      }
      viewerHandle?.setColor(selectedColor.hex, selectedColor.print || null);
    });
  });

  // Talle + indicador de stock
  const sizeErr = app.querySelector('#pd-size-err');
  const stockHint = app.querySelector('#pd-stock-hint');
  const qtyVal = app.querySelector('#pd-qty-val');

  function updateStockHint() {
    if (!stockHint) return;
    const avail = selectedSize ? getSizeStock(selectedSize) : null;
    if (avail !== null && avail > 0 && avail <= 3) {
      stockHint.textContent = avail === 1 ? '🔥 ¡Última unidad en este talle!' : `🔥 ¡Últimas ${avail} unidades en este talle!`;
      stockHint.hidden = false;
    } else {
      stockHint.hidden = true;
    }
    const maxQty = avail !== null ? Math.min(10, Math.max(1, avail)) : 10;
    if (qty > maxQty) {
      qty = maxQty;
      if (qtyVal) qtyVal.textContent = String(qty);
    }
  }
  updateStockHint();

  app.querySelectorAll('#pd-sizes [data-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      selectedSize = btn.dataset.size;
      app.querySelector('#pd-size-label').textContent = selectedSize;
      app.querySelectorAll('#pd-sizes [data-size]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      sizeErr.hidden = true;
      updateStockHint();
    });
  });

  app.querySelector('#btn-size-guide')?.addEventListener('click', openSizeGuideModal);

  // Cantidad
  app.querySelector('#pd-qty-dec')?.addEventListener('click', () => {
    qty = Math.max(1, qty - 1);
    qtyVal.textContent = String(qty);
  });
  app.querySelector('#pd-qty-inc')?.addEventListener('click', () => {
    const avail = selectedSize ? getSizeStock(selectedSize) : null;
    const maxQty = avail !== null ? Math.min(10, Math.max(1, avail)) : 10;
    qty = Math.min(maxQty, qty + 1);
    qtyVal.textContent = String(qty);
  });

  // Agregar al carrito
  app.querySelector('#pd-add-btn')?.addEventListener('click', () => {
    if (!selectedSize) {
      sizeErr.hidden = false;
      toast('Elegí un talle primero', 'error');
      return;
    }
    const ok = addToCart({
      id: product.id,
      color: selectedColor.name,
      colorHex: selectedColor.hex,
      size: selectedSize,
      qty,
    });
    if (!ok) {
      toast('Sin stock disponible para ese talle', 'error');
      return;
    }
    toast(`Sumaste ${qty}× ${product.name} (${selectedSize})`, 'success');
    openCartDrawer();
  });

  // Consultar por WhatsApp
  app.querySelector('#pd-wa-btn')?.addEventListener('click', () => {
    const shareUrl = `${window.location.origin}/producto/${encodeURIComponent(product.id)}`;
    const msg = `Hola ${getStoreName()}! Quiero consultar por ${product.name} (${formatPrice(product.price)}) · Color: ${selectedColor.name}${selectedSize ? ` · Talle: ${selectedSize}` : ''}. ${shareUrl}`;
    const url = whatsappUrl(msg);
    if (url) window.open(url, '_blank', 'noopener');
  });

  // Compartir con URL limpia (Open Graph)
  app.querySelector('#pd-share-btn')?.addEventListener('click', async () => {
    const shareUrl = `${window.location.origin}/producto/${encodeURIComponent(product.id)}`;
    const shareData = {
      title: `${product.name} · ${getStoreName()}`,
      text: `${product.name} (${formatPrice(product.price)})`,
      url: shareUrl,
    };
    if (navigator.share) {
      try {
        await navigator.share(shareData);
        return;
      } catch { /* usuario canceló o no soportado */ }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      toast('Enlace copiado para compartir ✓', 'success');
    } catch {
      toast(shareUrl, 'info');
    }
  });

  return () => {
    disposed = true;
    viewerHandle?.dispose();
    viewerHandle = null;
  };
}
