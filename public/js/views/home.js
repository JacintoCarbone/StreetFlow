// Vista Home: Hero Editorial interactivo, tiles de categoría, marquee de marcas, carruseles Destacados y Nuevos drops, beneficios
import { SITE_SETTINGS, STORE_CONFIG, formatPrice, getStoreName } from '../config.js';
import { state } from '../store.js';
import { bindProductCardEvents, esc, icon, renderProductCard } from '../ui.js';

export function renderHome(app) {
  const products = state.products;

  // Categorías con conteo y foto editorial en modelo cuando existe
  const catMap = new Map();
  const usedCatBrands = new Set();
  for (const p of products) {
    const c = p.category || 'Otros';
    if (!catMap.has(c)) {
      catMap.set(c, { name: c, count: 0, thumb: p.editorialThumb || p.thumb, hasEditorial: Boolean(p.editorialThumb), pickedBrand: false });
    }
    const entry = catMap.get(c);
    entry.count++;
    if (p.editorialThumb && !entry.hasEditorial) {
      entry.thumb = p.editorialThumb;
      entry.hasEditorial = true;
    } else if (!entry.hasEditorial && !entry.pickedBrand && p.brand && !usedCatBrands.has(p.brand)) {
      const altColor = (catMap.size % 2 === 0 && p.colors?.[1]?.thumb) ? p.colors[1].thumb : p.thumb;
      entry.thumb = altColor || p.thumb;
      entry.pickedBrand = true;
      usedCatBrands.add(p.brand);
    }
  }
  const categories = [...catMap.values()].sort((a, b) => b.count - a.count).slice(0, 8);

  // Marcas para el marquee
  const brandSet = new Set();
  for (const p of products) {
    if (p.brand && p.brand !== 'Sin marca') brandSet.add(p.brand);
  }
  const brands = [...brandSet].slice(0, 18);
  const marqueeItems = brands.length > 0
    ? [...brands, ...brands]
    : ['NUEVOS DROPS', 'ENVÍOS A TODO URUGUAY', '3 CUOTAS SIN INTERÉS', 'STREETFLOW', 'NUEVOS DROPS', 'ENVÍOS A TODO URUGUAY', '3 CUOTAS SIN INTERÉS', 'STREETFLOW'];

  const featured = products.filter((p) => p.tags?.includes('destacado')).slice(0, 10);
  const featuredList = featured.length >= 4 ? featured : products.slice(0, 8);

  const newest = products.filter((p) => p.tags?.includes('nuevo')).slice(0, 10);
  const newestList = newest.length >= 4 ? newest : products.slice(-8).reverse();

  // Drops curados para el escaparate editorial del Hero (priorizando fotos editoriales en modelo)
  const heroDrops = [];
  const heroSeenCats = new Set();
  const editorialPool = [...featuredList.filter((p) => p.editorialImage), ...featuredList, ...products];
  for (const p of editorialPool) {
    if (heroDrops.length >= 4) break;
    if (!heroSeenCats.has(p.category) && (p.editorialImage || p.images?.[0])) {
      heroDrops.push(p);
      heroSeenCats.add(p.category);
    }
  }
  if (heroDrops.length === 0 && products.length > 0) heroDrops.push(products[0]);

  const s = SITE_SETTINGS.store || {};
  const contact = SITE_SETTINGS.contact || {};
  const storeName = getStoreName();
  const rawMarquee = s.marqueeText || 'NUEVOS DROPS · ENVÍOS A TODO URUGUAY · 3 CUOTAS SIN INTERÉS · 10% OFF TRANSFERENCIA';
  const marqueeText = rawMarquee.replace(/✦/g, '·');
  const transferPct = Number(STORE_CONFIG.transferDiscountPct || 0);
  const comboPct = Number(STORE_CONFIG.comboDiscountPct || 0);
  const showroomLabel = contact.showroomName || 'Showroom Montevideo';
  const zeroInterestInst = Object.entries(STORE_CONFIG.creditInstallments || {})
    .filter(([, rate]) => Number(rate) === 0)
    .map(([n]) => Number(n))
    .sort((a, b) => b - a)[0] || 1;
  const payTitle = zeroInterestInst > 1 ? `${zeroInterestInst} cuotas sin interés` : 'Múltiples medios de pago';
  const payDesc = transferPct > 0
    ? `Pagá con tarjetas, Mercado Pago, Abitab/Redpagos o ${transferPct}% OFF por transferencia.`
    : `Pagá con tarjetas, Mercado Pago, transferencia bancaria o Abitab/Redpagos.`;

  const heroSubText = (s.heroSubtitle && !/3d/i.test(s.heroSubtitle))
    ? s.heroSubtitle
    : `Explorá ${products.length} prendas urbanas filtrando por marca, color o talle. Combiná remeras, hoodies, joggers y camperas con envíos a todo Uruguay.`;

  const firstDrop = heroDrops[0] || null;
  const dropImg = (d) => d.editorialImage || d.images?.[0] || d.thumb;
  const dropThumb = (d) => d.editorialThumb || d.thumb;

  app.innerHTML = `
    <!-- Hero Editorial -->
    <section class="hero hero-editorial">
      <div class="hero-bg-word" aria-hidden="true">${esc(storeName)}</div>
      <div class="hero-grid">
        <div class="hero-copy">
          <div class="hero-sticker">${esc(s.heroSticker || 'DROP 2026 · URUGUAY')}</div>
          <h1 class="hero-title">${esc(s.heroTitle || 'Tu estilo.')}<br/><span>${esc(s.heroTitleAccent || 'En la calle.')}</span></h1>
          <p class="hero-sub">${esc(heroSubText)}</p>
          <div class="hero-ctas">
            <a href="#/catalogo" class="btn btn-primary btn-lg">Ver catálogo</a>
            <a href="#/marcas" class="btn btn-outline btn-lg">Explorar marcas</a>
          </div>
          <div class="hero-stats">
            <div><strong>${products.length}+</strong><span>Prendas</span></div>
            <div><strong>${brands.length}</strong><span>Marcas</span></div>
            <div><strong>${comboPct > 0 ? `${comboPct}% OFF` : `${categories.length}`}</strong><span>${comboPct > 0 ? 'Combo Outfit' : 'Categorías'}</span></div>
          </div>
        </div>

        ${firstDrop ? `
        <div class="hero-showcase" id="hero-showcase">
          <a href="#/producto/${esc(firstDrop.id)}" class="hero-drop-card" id="hero-drop-link">
            <div class="hero-drop-top">
              <span class="badge badge-brand" id="hero-drop-brand">${esc(firstDrop.brand)}</span>
              <span class="badge badge-cat" id="hero-drop-cat">${esc(firstDrop.category)}</span>
            </div>
            <div class="hero-drop-media ${firstDrop.editorialImage ? 'is-editorial' : ''}" id="hero-drop-media">
              <img id="hero-drop-img" src="${esc(dropImg(firstDrop))}" alt="${esc(firstDrop.name)}" />
            </div>
            <div class="hero-drop-foot">
              <div class="hero-drop-info">
                <span class="eyebrow">DROP DESTACADO</span>
                <strong id="hero-drop-name">${esc(firstDrop.name)}</strong>
              </div>
              <div class="hero-drop-price" id="hero-drop-price">${formatPrice(firstDrop.price)}</div>
            </div>
          </a>
          ${heroDrops.length > 1 ? `
          <div class="hero-drop-thumbs" role="tablist" aria-label="Prendas destacadas">
            ${heroDrops.map((d, idx) => `
              <button type="button" class="hero-drop-thumb ${idx === 0 ? 'active' : ''}" data-drop-idx="${idx}" aria-label="${esc(d.name)}">
                <img src="${esc(dropThumb(d))}" alt="${esc(d.category)}" />
                <span>${esc(d.category)}</span>
              </button>
            `).join('')}
          </div>` : ''}
        </div>` : ''}
      </div>
    </section>

    <!-- Marquee tape -->
    <div class="marquee-band" aria-label="Novedades y beneficios">
      <div class="marquee-track">
        <span>${esc(marqueeText)} ·&nbsp;</span>
        <span aria-hidden="true">${esc(marqueeText)} ·&nbsp;</span>
      </div>
    </div>

    <!-- Categorías -->
    <section class="section">
      <div class="section-head">
        <div>
          <span class="eyebrow">COMPRA RÁPIDO</span>
          <h2>Categorías</h2>
        </div>
        <a href="#/catalogo" class="btn btn-ghost btn-sm">Ver todo →</a>
      </div>
      <div class="category-tiles">
        ${categories.map((c) => `
          <a href="#/catalogo?cat=${encodeURIComponent(c.name)}" class="cat-tile">
            <img src="${esc(c.thumb)}" alt="${esc(c.name)}" loading="lazy" />
            <div class="cat-tile-shade"></div>
            <div class="cat-tile-label">
              <h3>${esc(c.name)}</h3>
              <span>${c.count} items</span>
            </div>
          </a>
        `).join('')}
      </div>
    </section>

    <!-- Marquee de marcas clickable -->
    ${brands.length > 0 ? `
    <section class="brands-strip">
      <div class="brands-strip-track">
        ${marqueeItems.map((b) => `
          <a href="#/catalogo?marca=${encodeURIComponent(b)}" class="brand-chip-marquee">${esc(b)}</a>
        `).join('')}
      </div>
    </section>` : ''}

    <!-- Destacados -->
    ${featuredList.length > 0 ? `
    <section class="section">
      <div class="section-head">
        <div>
          <span class="eyebrow">LO MÁS BUSCADO</span>
          <h2>Destacados</h2>
        </div>
        <a href="#/catalogo" class="btn btn-ghost btn-sm">Ver catálogo →</a>
      </div>
      <div class="carousel-row">
        ${featuredList.map((p) => `<div class="carousel-item">${renderProductCard(p)}</div>`).join('')}
      </div>
    </section>` : ''}

    <!-- Nuevos drops -->
    ${newestList.length > 0 ? `
    <section class="section">
      <div class="section-head">
        <div>
          <span class="eyebrow">RECIÉN LLEGADO</span>
          <h2>Nuevos drops</h2>
        </div>
        <a href="#/catalogo?orden=nuevos" class="btn btn-ghost btn-sm">Ver nuevos →</a>
      </div>
      <div class="carousel-row">
        ${newestList.map((p) => `<div class="carousel-item">${renderProductCard(p)}</div>`).join('')}
      </div>
    </section>` : ''}

    <!-- Beneficios -->
    <section class="section benefits-section">
      <div class="benefits-grid">
        <div class="benefit-card">
          <div class="benefit-icon">${icon('truck', 24)}</div>
          <h3>Envío gratis</h3>
          <p>En compras desde ${formatPrice(STORE_CONFIG.freeShippingFrom)} o retiro sin costo en ${esc(showroomLabel)}.</p>
        </div>
        <div class="benefit-card">
          <div class="benefit-icon">${icon('creditCard', 24)}</div>
          <h3>${esc(payTitle)}</h3>
          <p>${esc(payDesc)}</p>
        </div>
        <div class="benefit-card">
          <div class="benefit-icon">${icon('layers', 24)}</div>
          <h3>Conjuntos completos</h3>
          <p>Armá tu outfit combinando remeras, buzos, hoodies, joggers y shorts del mismo diseño.</p>
        </div>
        <div class="benefit-card">
          <div class="benefit-icon">${icon('refresh', 24)}</div>
          <h3>Cambios simples</h3>
          <p>Cambios de talle dentro de los 30 días de realizada tu compra.</p>
        </div>
      </div>
    </section>
  `;

  bindProductCardEvents(app);

  // Selector interactivo del escaparate del Hero
  let activeDrop = 0;
  let timer = null;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  function showDrop(idx) {
    const d = heroDrops[idx];
    if (!d) return;
    activeDrop = idx;
    const link = app.querySelector('#hero-drop-link');
    const img = app.querySelector('#hero-drop-img');
    const media = app.querySelector('#hero-drop-media');
    const brandEl = app.querySelector('#hero-drop-brand');
    const catEl = app.querySelector('#hero-drop-cat');
    const nameEl = app.querySelector('#hero-drop-name');
    const priceEl = app.querySelector('#hero-drop-price');
    if (link) link.href = `#/producto/${encodeURIComponent(d.id)}`;
    if (img) { img.src = dropImg(d); img.alt = d.name; }
    if (media) media.classList.toggle('is-editorial', Boolean(d.editorialImage));
    if (brandEl) brandEl.textContent = d.brand;
    if (catEl) catEl.textContent = d.category;
    if (nameEl) nameEl.textContent = d.name;
    if (priceEl) priceEl.textContent = formatPrice(d.price);
    app.querySelectorAll('[data-drop-idx]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.dropIdx) === idx);
    });
  }

  app.querySelectorAll('[data-drop-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      showDrop(Number(btn.dataset.dropIdx));
      if (timer) { clearInterval(timer); timer = null; }
    });
  });

  if (heroDrops.length > 1 && !reducedMotion) {
    timer = setInterval(() => {
      showDrop((activeDrop + 1) % heroDrops.length);
    }, 4500);
  }

  return () => {
    if (timer) clearInterval(timer);
  };
}
