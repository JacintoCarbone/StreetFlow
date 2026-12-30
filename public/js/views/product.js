// Vista Producto: galería con zoom + lightbox fullscreen, probador IA, asistente de talle, constructor de outfit combo y relacionados
import { trackViewItem } from '../analytics.js';
import { SITE_SETTINGS, STORE_CONFIG, formatPrice, getStoreName, whatsappUrl } from '../config.js';
import { addToCart, getProduct, state } from '../store.js';
import {
  bindProductCardEvents,
  esc,
  icon,
  openCartDrawer,
  openModal,
  openSizeAdvisorModal,
  openSizeGuideModal,
  openTryOnModal,
  renderProductCard,
  toast,
} from '../ui.js';

const TRYON_CATEGORIES = new Set(['Remeras', 'Buzos', 'Hoodies', 'Camperas', 'Joggers', 'Shorts', 'Pantalones']);

function getAvailableSizesFor(p) {
  const sizes = p.sizes && p.sizes.length > 0 ? p.sizes : ['Único'];
  const sm = p.stock && typeof p.stock === 'object' ? p.stock : null;
  if (!sm) return sizes;
  return sizes.filter((s) => !(Object.prototype.hasOwnProperty.call(sm, s) && Number(sm[s]) <= 0));
}

export function renderProduct(app, id) {
  const product = getProduct(id);
  if (!product) {
    app.innerHTML = `
      <section class="section page-section">
        <div class="empty-state">
          <div class="empty-icon">${icon('search', 36)}</div>
          <h2>Producto no encontrado</h2>
          <p class="muted">Puede que este artículo ya no esté disponible.</p>
          <a href="#/catalogo" class="btn btn-primary">Volver al catálogo</a>
        </div>
      </section>`;
    return null;
  }

  document.title = `${product.name} · ${getStoreName()}`;
  trackViewItem(product);

  const images = product.images && product.images.length > 0 ? [...product.images] : [product.thumb];
  const colors = product.colors && product.colors.length > 0 ? product.colors : [{ name: 'Negro', hex: '#111111' }];
  const sizes = product.sizes && product.sizes.length > 0 ? product.sizes : ['Único'];
  const stockMap = product.stock && typeof product.stock === 'object' ? product.stock : null;
  const getSizeStock = (sz) => (stockMap && Object.prototype.hasOwnProperty.call(stockMap, sz) ? Math.max(0, Number(stockMap[sz]) || 0) : null);
  const availableSizes = sizes.filter((s) => getSizeStock(s) !== 0);
  const isEditorialSrc = (src) => Boolean(product.editorialImage && src === product.editorialImage);

  let selectedColor = colors[0];
  let selectedSize = availableSizes.length === 1 ? availableSizes[0] : '';
  let qty = 1;
  let activeImg = 0;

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
  const comboPct = Number(STORE_CONFIG.comboDiscountPct || 0);
  const showroomName = SITE_SETTINGS.contact?.showroomName || 'Showroom Montevideo';
  const hasWhatsapp = Boolean(whatsappUrl());
  const canTryOn = SITE_SETTINGS.tryon?.enabled !== false && TRYON_CATEGORIES.has(product.category);

  // Piezas para el constructor de conjunto (solo si existen otras prendas del mismo designId)
  const comboPieces = sameDesign.length > 0 ? [product, ...sameDesign.slice(0, 5)] : [];

  app.innerHTML = `
    <section class="section page-section product-detail-page">
      <nav class="breadcrumbs" aria-label="Ruta">
        <a href="#/">Inicio</a> /
        <a href="#/catalogo">Catálogo</a> /
        <a href="#/catalogo?cat=${encodeURIComponent(product.category)}">${esc(product.category)}</a> /
        <span>${esc(product.name)}</span>
      </nav>

      <div class="pd-grid">
        <!-- Media: Galería + zoom + pantalla completa -->
        <div class="pd-media">
          <div class="pd-stage" id="pd-photo-stage">
            <div class="pd-zoom-box ${isEditorialSrc(images[0]) ? 'is-editorial' : ''}" id="pd-zoom-box">
              <img id="pd-main-img" src="${esc(images[0])}" alt="${esc(product.name)}" />
              <button type="button" class="pd-expand-btn" id="pd-expand-btn" aria-label="Ampliar imagen" title="Ver en pantalla completa">
                ${icon('expand', 16)}
              </button>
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
              ${comboPieces.length > 1 && comboPct > 0 ? `<span><strong>${comboPct}% OFF adicional</strong> armando conjunto del mismo diseño</span>` : ''}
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
              <div class="pd-size-links">
                <button type="button" class="link-btn inline-icon-label" id="btn-size-advisor">${icon('ruler', 14)} Calcular mi talle</button>
                <button type="button" class="link-btn" id="btn-size-guide">Guía de talles</button>
              </div>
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

          ${canTryOn ? `
            <button type="button" class="btn btn-tryon btn-block" id="pd-tryon-btn">
              ${icon('sparkles', 17)} Probátelo con IA · Subí tu foto
            </button>
          ` : ''}

          <div class="pd-secondary-actions">
            ${hasWhatsapp ? `<button type="button" class="btn btn-ghost btn-sm" id="pd-wa-btn">${icon('message', 15)} Consultar por WhatsApp</button>` : ''}
            <button type="button" class="btn btn-ghost btn-sm" id="pd-share-btn">${icon('share', 15)} Compartir prenda</button>
          </div>

          <div class="pd-perks">
            <div class="pd-perk-row">${icon('truck', 16)}<span>Envío gratis desde ${formatPrice(STORE_CONFIG.freeShippingFrom)}</span></div>
            <div class="pd-perk-row">${icon('store', 16)}<span>Retiro sin cargo en ${esc(showroomName)}</span></div>
            <div class="pd-perk-row">${icon('refresh', 16)}<span>Cambios de talle por 30 días</span></div>
          </div>
        </div>
      </div>

      ${comboPieces.length > 1 ? `
      <div class="outfit-builder" id="outfit-builder">
        <div class="outfit-head">
          <div>
            <span class="eyebrow">CONSTRUCTOR DE CONJUNTO · ${esc(product.design || product.brand)}</span>
            <h2>Armá tu conjunto completo</h2>
            <p class="muted small">Combiná 2 o más prendas de este diseño y obtené <strong>${comboPct}% OFF automático</strong> en el carrito y checkout.</p>
          </div>
          ${comboPct > 0 ? `<span class="outfit-savings-pill" id="outfit-badge">${comboPct}% OFF COMBO</span>` : ''}
        </div>
        <div class="outfit-list">
          ${comboPieces.map((p, idx) => {
            const av = getAvailableSizesFor(p);
            const hasStock = av.length > 0;
            const defaultSize = idx === 0 && selectedSize ? selectedSize : (av[Math.min(1, av.length - 1)] || av[0] || '');
            const checked = hasStock && idx < 2;
            const thumb = p.editorialThumb || p.thumb;
            return `
              <div class="outfit-row ${checked ? 'is-checked' : ''} ${!hasStock ? 'is-oos' : ''}" data-outfit-row="${esc(p.id)}">
                <label class="outfit-check">
                  <input type="checkbox" data-outfit-cb="${esc(p.id)}" ${checked ? 'checked' : ''} ${!hasStock ? 'disabled' : ''} />
                </label>
                <a href="#/producto/${esc(p.id)}" class="outfit-thumb">
                  <img src="${esc(thumb)}" alt="${esc(p.name)}" loading="lazy" />
                </a>
                <div class="outfit-info">
                  <a href="#/producto/${esc(p.id)}" class="outfit-name">${esc(p.name)} ${idx === 0 ? '<span class="badge badge-new">ESTA PRENDA</span>' : ''}</a>
                  <span class="muted xs">${esc(p.category)} · ${esc(p.brand)}</span>
                </div>
                <div class="outfit-size">
                  ${hasStock
                    ? `<select class="sf-select sf-select-sm" data-outfit-size="${esc(p.id)}" aria-label="Talle de ${esc(p.name)}">
                        ${av.map((sz) => `<option value="${esc(sz)}" ${sz === defaultSize ? 'selected' : ''}>Talle ${esc(sz)}</option>`).join('')}
                      </select>`
                    : `<span class="muted xs">Sin stock</span>`}
                </div>
                <strong class="outfit-price">${formatPrice(p.price)}</strong>
              </div>
            `;
          }).join('')}
        </div>
        <div class="outfit-footer">
          <div class="outfit-totals" id="outfit-totals"></div>
          <button type="button" class="btn btn-primary btn-lg" id="outfit-add-btn">Agregar conjunto al carrito</button>
        </div>
      </div>` : ''}

      ${related.length > 0 ? `
      <div class="related-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">MISMO DISEÑO &amp; MARCA</span>
            <h2>También te puede gustar</h2>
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
  function setMainImage(src) {
    if (!mainImg || !src) return;
    mainImg.src = src;
    zoomBox?.classList.toggle('is-editorial', isEditorialSrc(src));
  }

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

  // Lightbox pantalla completa
  app.querySelector('#pd-expand-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    const curSrc = mainImg?.getAttribute('src') || images[activeImg];
    openModal({
      title: `${product.name} · ${selectedColor.name}`,
      wide: true,
      content: `<div class="lightbox-wrap ${isEditorialSrc(curSrc) ? 'is-editorial' : ''}"><img src="${esc(curSrc)}" alt="${esc(product.name)}" /></div>`,
    });
  });

  // Miniaturas
  app.querySelectorAll('[data-thumb-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      activeImg = Number(btn.dataset.thumbIdx);
      setMainImage(images[activeImg]);
      app.querySelectorAll('[data-thumb-idx]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  // Color (cambia foto principal y miniatura activa)
  app.querySelectorAll('[data-color-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.colorIdx);
      selectedColor = colors[idx];
      app.querySelector('#pd-color-label').textContent = selectedColor.name;
      app.querySelectorAll('[data-color-idx]').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      if (selectedColor.image && mainImg) {
        setMainImage(selectedColor.image);
        const matchIdx = images.indexOf(selectedColor.image);
        if (matchIdx >= 0) activeImg = matchIdx;
        app.querySelectorAll('[data-thumb-idx]').forEach((b) => {
          b.classList.toggle('active', Number(b.dataset.thumbIdx) === matchIdx);
        });
      }
      if (selectedColor.sheet) {
        const lastThumb = app.querySelector(`[data-thumb-idx="${images.length - 1}"] img`);
        if (lastThumb && images.length > colors.length) {
          lastThumb.src = selectedColor.sheet;
          images[images.length - 1] = selectedColor.sheet;
        }
      }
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
      stockHint.textContent = avail === 1 ? 'Última unidad disponible en este talle.' : `Últimas ${avail} unidades disponibles en este talle.`;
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

  function selectSize(sz) {
    if (!sz || getSizeStock(sz) === 0) return;
    selectedSize = sz;
    app.querySelector('#pd-size-label').textContent = selectedSize;
    app.querySelectorAll('#pd-sizes [data-size]').forEach((b) => {
      b.classList.toggle('active', b.dataset.size === selectedSize);
    });
    if (sizeErr) sizeErr.hidden = true;
    updateStockHint();
    // Sincronizar también en el constructor de outfit
    const comboSel = app.querySelector(`[data-outfit-size="${CSS.escape(product.id)}"]`);
    if (comboSel) comboSel.value = selectedSize;
  }

  app.querySelectorAll('#pd-sizes [data-size]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      selectSize(btn.dataset.size);
    });
  });

  app.querySelector('#btn-size-advisor')?.addEventListener('click', () => {
    openSizeAdvisorModal(product, selectSize);
  });
  app.querySelector('#btn-size-guide')?.addEventListener('click', openSizeGuideModal);

  // Probador Virtual IA
  app.querySelector('#pd-tryon-btn')?.addEventListener('click', () => {
    openTryOnModal(product, selectedColor);
  });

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

  // Constructor de Outfit / Combo
  const outfitWrap = app.querySelector('#outfit-builder');
  if (outfitWrap && comboPieces.length > 1) {
    const totalsEl = outfitWrap.querySelector('#outfit-totals');
    const addComboBtn = outfitWrap.querySelector('#outfit-add-btn');
    const badgeEl = outfitWrap.querySelector('#outfit-badge');

    function getCheckedPieces() {
      return comboPieces.filter((p) => {
        const cb = outfitWrap.querySelector(`[data-outfit-cb="${CSS.escape(p.id)}"]`);
        return cb && cb.checked && !cb.disabled;
      });
    }

    function updateOutfitSummary() {
      const picked = getCheckedPieces();
      const raw = picked.reduce((acc, p) => acc + (Number(p.price) || 0), 0);
      const activeCombo = picked.length >= 2 && comboPct > 0;
      const discount = activeCombo ? Math.round((raw * comboPct) / 100) : 0;
      const finalTotal = Math.max(0, raw - discount);

      outfitWrap.querySelectorAll('[data-outfit-row]').forEach((row) => {
        const cb = row.querySelector('input[type="checkbox"]');
        row.classList.toggle('is-checked', Boolean(cb && cb.checked));
      });

      if (badgeEl) {
        badgeEl.classList.toggle('active', activeCombo);
        badgeEl.textContent = activeCombo ? `−${comboPct}% OFF APLICADO` : `${comboPct}% OFF CON 2+ PRENDAS`;
      }

      if (picked.length === 0) {
        totalsEl.innerHTML = `<span class="muted small">Marcá al menos una prenda del conjunto.</span>`;
        addComboBtn.disabled = true;
        addComboBtn.textContent = 'Seleccioná prendas';
        return;
      }

      addComboBtn.disabled = false;
      addComboBtn.textContent = picked.length === 1
        ? 'Agregar 1 prenda al carrito'
        : `Agregar conjunto al carrito (${picked.length} prendas)`;

      if (activeCombo) {
        totalsEl.innerHTML = `
          <div class="outfit-price-line">
            <span class="price-old">${formatPrice(raw)}</span>
            <strong class="outfit-final">${formatPrice(finalTotal)}</strong>
          </div>
          <span class="outfit-save-text">Ahorrás ${formatPrice(discount)} (${comboPct}% OFF conjunto)</span>
        `;
      } else {
        totalsEl.innerHTML = `
          <div class="outfit-price-line">
            <strong class="outfit-final">${formatPrice(raw)}</strong>
          </div>
          <span class="muted xs">Sumá 1 prenda más para activar ${comboPct}% OFF automático.</span>
        `;
      }
    }

    outfitWrap.querySelectorAll('[data-outfit-cb]').forEach((cb) => {
      cb.addEventListener('change', updateOutfitSummary);
    });
    updateOutfitSummary();

    addComboBtn.addEventListener('click', () => {
      const picked = getCheckedPieces();
      if (picked.length === 0) return;
      let addedCount = 0;
      for (const p of picked) {
        const sizeSel = outfitWrap.querySelector(`[data-outfit-size="${CSS.escape(p.id)}"]`);
        const sz = sizeSel?.value || getAvailableSizesFor(p)[0] || '';
        if (!sz) continue;
        const pColors = p.colors && p.colors.length ? p.colors : [{ name: 'Negro', hex: '#111111' }];
        const matchedColor = pColors.find((c) => c.name.toLowerCase() === selectedColor.name.toLowerCase()) || pColors[0];
        if (addToCart({
          id: p.id,
          color: matchedColor.name,
          colorHex: matchedColor.hex,
          size: sz,
          qty: 1,
        })) {
          addedCount++;
        }
      }
      if (addedCount > 0) {
        toast(addedCount >= 2 && comboPct > 0
          ? `Sumaste ${addedCount} prendas del conjunto (${comboPct}% OFF activo)`
          : `Sumaste ${addedCount} prenda al carrito`, 'success');
        openCartDrawer();
      } else {
        toast('No se pudieron agregar las prendas por falta de stock', 'error');
      }
    });
  }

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
      toast('Enlace copiado para compartir', 'success');
    } catch {
      toast(shareUrl, 'info');
    }
  });

  return null;
}
