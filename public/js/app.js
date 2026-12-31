// Router principal SPA por hash y wiring global de StreetFlow
import { applySiteSettings, getStoreName, syncServerConfig } from './config.js';
import { cartCount, loadProducts, subscribe } from './store.js';
import { closeCartDrawer, closeModal, esc, icon, openCartDrawer, openMyOrdersModal, renderCartDrawer } from './ui.js';
import { renderHome } from './views/home.js';
import { renderCatalog } from './views/catalog.js';
import { renderProduct } from './views/product.js';
import { renderCart } from './views/cart.js';
import { renderCheckout } from './views/checkout.js';
import { renderOrder } from './views/order.js';
import { renderLegalPage } from './views/legal.js';
import { syncAnalytics, trackPageView } from './analytics.js';

let currentCleanup = null;

function getBasePath() {
  try {
    const baseHref = document.querySelector('base')?.getAttribute('href') || '/';
    const url = new URL(baseHref, window.location.origin);
    return url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`;
  } catch {
    return '/';
  }
}

function normalizeCleanPathToHash() {
  if (window.location.hash) return;
  const basePath = getBasePath();
  const fullPath = window.location.pathname || '/';
  let rel = fullPath;
  if (basePath !== '/' && fullPath.startsWith(basePath)) {
    rel = '/' + fullPath.slice(basePath.length);
  }
  if (rel !== '/' && rel !== '/index.html') {
    const target = `${basePath}#${rel}${window.location.search || ''}`;
    history.replaceState(null, '', target);
  }
}

function parseHash() {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [pathPart, queryPart = ''] = raw.split('?');
  const path = pathPart.startsWith('/') ? pathPart : `/${pathPart}`;
  const params = new URLSearchParams(queryPart);
  return { path, params, raw };
}

function updateActiveNav(path) {
  document.querySelectorAll('.nav-links a[data-nav]').forEach((a) => {
    const k = a.dataset.nav;
    const active =
      (k === 'home' && path === '/') ||
      (k === 'catalog' && (path.startsWith('/catalogo') || path.startsWith('/producto'))) ||
      (k === 'brands' && path.startsWith('/marcas'));
    a.classList.toggle('active', active);
  });
}

function updateCartBadge() {
  const badge = document.getElementById('cart-count');
  const count = cartCount();
  if (badge) {
    badge.textContent = String(count);
    badge.classList.toggle('has-items', count > 0);
  }
  const drawer = document.getElementById('cart-drawer');
  if (drawer && !drawer.hidden) renderCartDrawer();
}

function renderBrandsPage(app) {
  import('./store.js').then(({ state }) => {
    const map = new Map();
    for (const p of state.products) {
      const b = p.brand || 'Sin marca';
      const thumb = p.editorialThumb || p.thumb;
      if (!map.has(b)) map.set(b, { brand: b, count: 0, thumb });
      else if (p.editorialThumb && !map.get(b).hasEditorial) {
        map.get(b).thumb = p.editorialThumb;
        map.get(b).hasEditorial = true;
      }
      if (p.editorialThumb) map.get(b).hasEditorial = true;
      map.get(b).count++;
    }
    const list = [...map.values()].sort((a, b) => b.count - a.count);
    app.innerHTML = `
      <section class="section page-section">
        <div class="section-head">
          <div>
            <span class="eyebrow">EXPLORAR POR</span>
            <h1 class="page-title">Marcas</h1>
          </div>
          <a href="#/catalogo" class="btn btn-ghost">Ver todo (${state.products.length})</a>
        </div>
        <div class="brands-grid">
          ${list.map((b) => `
            <a href="#/catalogo?marca=${encodeURIComponent(b.brand)}" class="brand-tile">
              <div class="brand-tile-img"><img src="${esc(b.thumb)}" alt="${esc(b.brand)}" loading="lazy" /></div>
              <div class="brand-tile-meta">
                <h3>${esc(b.brand)}</h3>
                <span>${b.count} prenda${b.count === 1 ? '' : 's'}</span>
              </div>
            </a>
          `).join('')}
        </div>
      </section>
    `;
  });
  return null;
}

async function route() {
  const app = document.getElementById('app');
  if (!app) return;
  closeModal();

  if (currentCleanup) {
    try { currentCleanup(); } catch (e) { console.error(e); }
    currentCleanup = null;
  }

  const { path, params } = parseHash();
  updateActiveNav(path);
  applySiteSettings();
  const storeName = getStoreName();

  // Cerrar menú mobile al navegar
  const mobileMenu = document.getElementById('mobile-menu');
  const menuBtn = document.getElementById('btn-mobile-menu');
  if (mobileMenu && !mobileMenu.hidden) {
    mobileMenu.hidden = true;
    menuBtn?.setAttribute('aria-expanded', 'false');
  }

  if (path === '/') {
    document.title = `${storeName} — Indumentaria Urbana`;
    currentCleanup = renderHome(app);
  } else if (path === '/catalogo') {
    document.title = `Catálogo · ${storeName}`;
    currentCleanup = renderCatalog(app, params);
  } else if (path === '/marcas') {
    document.title = `Marcas · ${storeName}`;
    currentCleanup = renderBrandsPage(app);
  } else if (path.startsWith('/producto/')) {
    const id = decodeURIComponent(path.slice('/producto/'.length));
    currentCleanup = renderProduct(app, id);
  } else if (path === '/carrito') {
    document.title = `Carrito · ${storeName}`;
    currentCleanup = renderCart(app);
  } else if (path === '/checkout') {
    document.title = `Checkout · ${storeName}`;
    currentCleanup = renderCheckout(app);
  } else if (path.startsWith('/pedido/')) {
    const id = decodeURIComponent(path.slice('/pedido/'.length));
    document.title = `Pedido ${id} · ${storeName}`;
    currentCleanup = renderOrder(app, id, params);
  } else if (path === '/ayuda') {
    document.title = `Preguntas frecuentes · ${storeName}`;
    currentCleanup = renderLegalPage(app, 'ayuda');
  } else if (path === '/legales/cambios') {
    document.title = `Cambios y devoluciones · ${storeName}`;
    currentCleanup = renderLegalPage(app, 'cambios');
  } else if (path === '/legales/privacidad') {
    document.title = `Política de privacidad · ${storeName}`;
    currentCleanup = renderLegalPage(app, 'privacidad');
  } else if (path === '/legales/terminos') {
    document.title = `Términos y condiciones · ${storeName}`;
    currentCleanup = renderLegalPage(app, 'terminos');
  } else if (path === '/admin') {
    document.title = `Acceso · ${storeName}`;
    const mod = await import('./views/admin.js');
    currentCleanup = mod.renderAdmin(app);
  } else {
    document.title = `${storeName}`;
    app.innerHTML = `
      <section class="section page-section">
        <div class="empty-state">
          <div class="empty-icon">${icon('compass', 38)}</div>
          <h2>Página no encontrada</h2>
          <p class="muted">No encontramos la sección que buscabas.</p>
          <a href="#/" class="btn btn-primary">Volver al inicio</a>
        </div>
      </section>`;
  }

  if (path !== '/admin') {
    trackPageView(path);
  }

  window.scrollTo({ top: 0, behavior: 'instant' });
}

function bindGlobalUi() {
  document.getElementById('btn-open-cart')?.addEventListener('click', openCartDrawer);
  document.getElementById('btn-close-cart')?.addEventListener('click', closeCartDrawer);
  document.getElementById('cart-backdrop')?.addEventListener('click', closeCartDrawer);
  document.getElementById('btn-my-orders')?.addEventListener('click', openMyOrdersModal);

  document.getElementById('modal-close')?.addEventListener('click', closeModal);
  document.getElementById('modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'modal-backdrop') closeModal();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      closeCartDrawer();
      document.querySelectorAll('.quick-size-popover').forEach((p) => { p.hidden = true; });
    }
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.product-card')) {
      document.querySelectorAll('.quick-size-popover').forEach((p) => { p.hidden = true; });
    }
  });

  const handleSearch = (inputId) => (e) => {
    e.preventDefault();
    const q = (document.getElementById(inputId)?.value || '').trim();
    window.location.hash = q ? `#/catalogo?q=${encodeURIComponent(q)}` : '#/catalogo';
  };
  document.getElementById('nav-search-form')?.addEventListener('submit', handleSearch('nav-search-input'));
  document.getElementById('mobile-search-form')?.addEventListener('submit', handleSearch('mobile-search-input'));

  const menuBtn = document.getElementById('btn-mobile-menu');
  const mobileMenu = document.getElementById('mobile-menu');
  menuBtn?.addEventListener('click', () => {
    const isHidden = mobileMenu.hidden;
    mobileMenu.hidden = !isHidden;
    menuBtn.setAttribute('aria-expanded', String(isHidden));
  });

  subscribe(updateCartBadge);
}

async function init() {
  normalizeCleanPathToHash();
  bindGlobalUi();
  const app = document.getElementById('app');
  if (app) {
    app.innerHTML = `<div class="app-loader"><div class="loader-ring"></div><span>Cargando StreetFlow…</span></div>`;
  }
  await Promise.all([syncServerConfig(), loadProducts()]);
  syncAnalytics();
  updateCartBadge();
  window.addEventListener('hashchange', route);
  route();
}

init();
