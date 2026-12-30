// Vista Home: Hero 3D, tiles de categoría, marquee de marcas, carruseles Destacados y Nuevos drops, beneficios
import { SITE_SETTINGS, STORE_CONFIG, formatPrice, getStoreName } from '../config.js';
import { state } from '../store.js';
import { bindProductCardEvents, esc, renderProductCard } from '../ui.js';

export function renderHome(app) {
  const products = state.products;

  // Categorías con conteo y thumbnail variado (evitando repetir siempre la misma marca/color)
  const catMap = new Map();
  const usedCatBrands = new Set();
  for (const p of products) {
    const c = p.category || 'Otros';
    if (!catMap.has(c)) {
      catMap.set(c, { name: c, count: 0, thumb: p.thumb, pickedBrand: false });
    }
    const entry = catMap.get(c);
    entry.count++;
    if (!entry.pickedBrand && p.brand && !usedCatBrands.has(p.brand)) {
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

  const s = SITE_SETTINGS.store || {};
  const contact = SITE_SETTINGS.contact || {};
  const storeName = getStoreName();
  const marqueeText = s.marqueeText || 'NUEVOS DROPS ✦ ENVÍOS A TODO URUGUAY ✦ 3 CUOTAS SIN INTERÉS ✦ 10% OFF TRANSFERENCIA';
  const transferPct = Number(STORE_CONFIG.transferDiscountPct || 0);
  const showroomLabel = contact.showroomName || 'Showroom Montevideo';
  const zeroInterestInst = Object.entries(STORE_CONFIG.creditInstallments || {})
    .filter(([, rate]) => Number(rate) === 0)
    .map(([n]) => Number(n))
    .sort((a, b) => b - a)[0] || 1;
  const payTitle = zeroInterestInst > 1 ? `${zeroInterestInst} cuotas sin interés` : 'Múltiples medios de pago';
  const payDesc = transferPct > 0
    ? `Pagá con tarjetas, Mercado Pago, Abitab/Redpagos o ${transferPct}% OFF por transferencia.`
    : `Pagá con tarjetas, Mercado Pago, transferencia bancaria o Abitab/Redpagos.`;

  app.innerHTML = `
    <!-- Hero 3D -->
    <section class="hero">
      <div class="hero-bg-word" aria-hidden="true">${esc(storeName)}</div>
      <div class="hero-canvas-wrap" id="hero-3d-wrap" aria-hidden="true">
        <div class="hero-3d-loader" id="hero-3d-loader"><span class="loader-ring"></span></div>
      </div>
      <div class="hero-overlay">
        <div class="hero-sticker">${esc(s.heroSticker || 'DROP 2026 · URUGUAY')}</div>
        <h1 class="hero-title">${esc(s.heroTitle || 'Tu estilo.')}<br/><span>${esc(s.heroTitleAccent || 'En la calle.')}</span></h1>
        <p class="hero-sub">${esc(s.heroSubtitle || `Explorá ${products.length} prendas urbanas filtrando por marca, color o talle. Probá cada prenda en modelos 3D reales antes de sumarla al carrito.`)}</p>
        <div class="hero-ctas">
          <a href="#/catalogo" class="btn btn-primary btn-lg">Ver catálogo</a>
          <a href="#/marcas" class="btn btn-outline btn-lg">Explorar marcas</a>
        </div>
      </div>
    </section>

    <!-- Marquee tape -->
    <div class="marquee-band" aria-label="Novedades y beneficios">
      <div class="marquee-track">
        <span>${esc(marqueeText)} ✦&nbsp;</span>
        <span aria-hidden="true">${esc(marqueeText)} ✦&nbsp;</span>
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
          <div class="benefit-icon">🚚</div>
          <h3>Envío gratis</h3>
          <p>En compras desde ${formatPrice(STORE_CONFIG.freeShippingFrom)} o retiro sin costo en ${esc(showroomLabel)}.</p>
        </div>
        <div class="benefit-card">
          <div class="benefit-icon">💳</div>
          <h3>${esc(payTitle)}</h3>
          <p>${esc(payDesc)}</p>
        </div>
        <div class="benefit-card">
          <div class="benefit-icon">🧍</div>
          <h3>Modelos 3D reales</h3>
          <p>Probá cada prenda en modelos 3D (Hombre / Mujer) y combiná colores y estampas.</p>
        </div>
        <div class="benefit-card">
          <div class="benefit-icon">🔄</div>
          <h3>Cambios simples</h3>
          <p>Cambios de talle dentro de los 30 días de realizada tu compra.</p>
        </div>
      </div>
    </section>
  `;

  bindProductCardEvents(app);

  // Lazy load hero 3D
  let heroHandle = null;
  let cancelled = false;
  const heroWrap = app.querySelector('#hero-3d-wrap');
  if (heroWrap) {
    import('../three/hero.js').then(({ mountHeroScene }) => {
      if (cancelled) return;
      heroHandle = mountHeroScene(heroWrap);
    }).catch(() => { /* fallback sin WebGL */ });
  }

  return () => {
    cancelled = true;
    heroHandle?.dispose();
    heroHandle = null;
  };
}
