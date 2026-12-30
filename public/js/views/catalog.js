// Vista Catálogo: búsqueda instantánea, filtros (categoría, marca, color, talle, precio, oferta), orden, chips activos, paginación 12
import { formatPrice } from '../config.js';
import { normalizeText, state } from '../store.js';
import { bindProductCardEvents, esc, icon, renderProductCard } from '../ui.js';

const PAGE_SIZE = 12;

export function renderCatalog(app, initialParams) {
  const products = state.products;

  // Límites de precio globales
  const prices = products.map((p) => Number(p.price) || 0).filter((v) => v > 0);
  const globalMin = prices.length ? Math.min(...prices) : 0;
  const globalMax = prices.length ? Math.max(...prices) : 200000;

  // Estado de filtros leído desde la URL
  const filters = {
    cat: initialParams.get('cat') || '',
    marca: initialParams.get('marca') || '',
    color: initialParams.get('color') || '',
    talle: initialParams.get('talle') || '',
    min: initialParams.get('min') ? Number(initialParams.get('min')) : globalMin,
    max: initialParams.get('max') ? Number(initialParams.get('max')) : globalMax,
    oferta: initialParams.get('oferta') === '1',
    q: initialParams.get('q') || '',
    orden: initialParams.get('orden') || 'relevancia',
  };
  let visibleCount = PAGE_SIZE;
  let brandQuery = '';

  // Sincronizar barra superior
  const navInput = document.getElementById('nav-search-input');
  if (navInput) navInput.value = filters.q;

  function computeFacets() {
    const cats = new Map();
    const brands = new Map();
    const colors = new Map();
    const sizes = new Map();
    for (const p of products) {
      const c = p.category || 'Otros';
      cats.set(c, (cats.get(c) || 0) + 1);
      const b = p.brand || 'Sin marca';
      brands.set(b, (brands.get(b) || 0) + 1);
      for (const col of p.colors || []) {
        if (!colors.has(col.name)) colors.set(col.name, { name: col.name, hex: col.hex, count: 0 });
        colors.get(col.name).count++;
      }
      for (const sz of p.sizes || []) {
        sizes.set(sz, (sizes.get(sz) || 0) + 1);
      }
    }
    return {
      cats: [...cats.entries()].sort((a, b) => b[1] - a[1]),
      brands: [...brands.entries()].sort((a, b) => b[1] - a[1]),
      colors: [...colors.values()].sort((a, b) => b.count - a.count),
      sizes: [...sizes.entries()].sort((a, b) => a[0].localeCompare(b[0], 'es', { numeric: true })),
    };
  }

  const facets = computeFacets();
  const hasAnyOffer = products.some((p) => p.tags?.includes('oferta'));
  const sizeSignatures = new Set(products.map((p) => (p.sizes || []).join('|')));
  const allSameSizes = sizeSignatures.size <= 1;

  function syncUrl() {
    const sp = new URLSearchParams();
    if (filters.cat) sp.set('cat', filters.cat);
    if (filters.marca) sp.set('marca', filters.marca);
    if (filters.color) sp.set('color', filters.color);
    if (filters.talle) sp.set('talle', filters.talle);
    if (filters.min > globalMin) sp.set('min', String(filters.min));
    if (filters.max < globalMax) sp.set('max', String(filters.max));
    if (filters.oferta) sp.set('oferta', '1');
    if (filters.q) sp.set('q', filters.q);
    if (filters.orden && filters.orden !== 'relevancia') sp.set('orden', filters.orden);
    const qs = sp.toString();
    const target = `#/catalogo${qs ? `?${qs}` : ''}`;
    if (window.location.hash !== target) {
      history.replaceState(null, '', target);
    }
  }

  function applyFilters() {
    const qNorm = normalizeText(filters.q);
    const tokens = qNorm ? qNorm.split(/\s+/).filter(Boolean) : [];
    let list = products.filter((p) => {
      if (filters.cat && p.category !== filters.cat) return false;
      if (filters.marca && p.brand !== filters.marca) return false;
      if (filters.color && !(p.colors || []).some((c) => c.name === filters.color)) return false;
      if (filters.talle && !(p.sizes || []).includes(filters.talle)) return false;
      const price = Number(p.price) || 0;
      if (price < filters.min || price > filters.max) return false;
      if (filters.oferta && !p.tags?.includes('oferta')) return false;
      if (tokens.length > 0 && !tokens.every((tok) => p._search.includes(tok))) return false;
      return true;
    });

    switch (filters.orden) {
      case 'precio-asc':
        list.sort((a, b) => (a.price || 0) - (b.price || 0));
        break;
      case 'precio-desc':
        list.sort((a, b) => (b.price || 0) - (a.price || 0));
        break;
      case 'nuevos':
        list.sort((a, b) => (b.tags?.includes('nuevo') ? 1 : 0) - (a.tags?.includes('nuevo') ? 1 : 0) || (b.page || 0) - (a.page || 0));
        break;
      case 'az':
        list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
        break;
      default:
        list.sort((a, b) => (b.tags?.includes('destacado') ? 1 : 0) - (a.tags?.includes('destacado') ? 1 : 0));
        break;
    }
    return list;
  }

  app.innerHTML = `
    <section class="section page-section catalog-page">
      <div class="catalog-top">
        <div>
          <span class="eyebrow">EXPLORÁ SIN ABRUMARTE</span>
          <h1 class="page-title">Catálogo</h1>
        </div>
        <div class="catalog-top-controls">
          <div class="search-inline">
            <input type="search" id="cat-search-input" value="${esc(filters.q)}" placeholder="Buscar prenda, marca, color..." aria-label="Buscar en catálogo" />
          </div>
          <select id="cat-sort" class="sf-select" aria-label="Ordenar productos">
            <option value="relevancia" ${filters.orden === 'relevancia' ? 'selected' : ''}>Relevancia</option>
            <option value="precio-asc" ${filters.orden === 'precio-asc' ? 'selected' : ''}>Menor precio</option>
            <option value="precio-desc" ${filters.orden === 'precio-desc' ? 'selected' : ''}>Mayor precio</option>
            <option value="nuevos" ${filters.orden === 'nuevos' ? 'selected' : ''}>Más nuevos</option>
            <option value="az" ${filters.orden === 'az' ? 'selected' : ''}>A – Z</option>
          </select>
          <button type="button" class="btn btn-outline btn-sm mobile-filter-btn" id="btn-toggle-filters">Filtros</button>
        </div>
      </div>

      <div class="active-chips" id="active-chips"></div>

      <div class="catalog-layout">
        <div class="filter-backdrop" id="filter-backdrop" hidden></div>
        <aside class="filters-panel" id="filters-panel" aria-label="Filtros de búsqueda">
          <div class="filters-mobile-head">
            <h3>Filtros</h3>
            <button type="button" class="icon-btn" id="btn-close-filters" aria-label="Cerrar filtros">${icon('x', 18)}</button>
          </div>

          <details open class="filter-group">
            <summary>Categoría</summary>
            <div class="filter-options" id="filter-cats">
              <button type="button" class="filter-row ${!filters.cat ? 'active' : ''}" data-cat="">
                <span>Todas</span><span class="count">${products.length}</span>
              </button>
              ${facets.cats.map(([name, cnt]) => `
                <button type="button" class="filter-row ${filters.cat === name ? 'active' : ''}" data-cat="${esc(name)}">
                  <span>${esc(name)}</span><span class="count">${cnt}</span>
                </button>
              `).join('')}
            </div>
          </details>

          <details open class="filter-group">
            <summary>Marca</summary>
            ${facets.brands.length > 10 ? `<input type="search" id="brand-filter-search" class="mini-input" placeholder="Filtrar marca..." aria-label="Filtrar marcas" />` : ''}
            <div class="filter-options scrollable" id="filter-brands"></div>
          </details>

          <details open class="filter-group">
            <summary>Color</summary>
            <div class="swatch-filter-grid" id="filter-colors">
              ${facets.colors.map((c) => `
                <button type="button" class="color-chip ${filters.color === c.name ? 'active' : ''}" data-color="${esc(c.name)}" title="${esc(c.name)} (${c.count})">
                  <span class="dot" style="background:${esc(c.hex)}"></span>
                  <span class="cname">${esc(c.name)}</span>
                  <span class="count">${c.count}</span>
                </button>
              `).join('')}
            </div>
          </details>

          ${!allSameSizes ? `
          <details open class="filter-group">
            <summary>Talle</summary>
            <div class="size-filter-pills" id="filter-sizes">
              ${facets.sizes.map(([sz, cnt]) => `
                <button type="button" class="size-pill ${filters.talle === sz ? 'active' : ''}" data-size="${esc(sz)}" title="${cnt} productos">${esc(sz)}</button>
              `).join('')}
            </div>
          </details>` : ''}

          <details open class="filter-group">
            <summary>Precio</summary>
            <div class="price-filter">
              <div class="price-inputs">
                <label>Mín<input type="number" id="price-min" min="${globalMin}" max="${globalMax}" value="${filters.min}" step="100" /></label>
                <label>Máx<input type="number" id="price-max" min="${globalMin}" max="${globalMax}" value="${filters.max}" step="100" /></label>
              </div>
              <div class="dual-range">
                <input type="range" id="range-min" min="${globalMin}" max="${globalMax}" value="${filters.min}" step="100" aria-label="Precio mínimo" />
                <input type="range" id="range-max" min="${globalMin}" max="${globalMax}" value="${filters.max}" step="100" aria-label="Precio máximo" />
              </div>
              <div class="price-range-labels">
                <span id="label-min">${formatPrice(filters.min)}</span>
                <span id="label-max">${formatPrice(filters.max)}</span>
              </div>
            </div>
          </details>

          ${hasAnyOffer ? `
          <div class="filter-group filter-toggle-row">
            <label class="checkbox-row">
              <input type="checkbox" id="filter-oferta" ${filters.oferta ? 'checked' : ''} />
              <span>Solo ofertas</span>
            </label>
          </div>` : ''}

          <button type="button" class="btn btn-ghost btn-block btn-sm" id="btn-clear-all-side">Limpiar filtros</button>
        </aside>

        <div class="catalog-results">
          <div class="results-count" id="results-count"></div>
          <div class="product-grid" id="catalog-grid"></div>
          <div class="load-more-wrap" id="load-more-wrap"></div>
        </div>
      </div>
    </section>
  `;

  function renderBrandsList() {
    const box = app.querySelector('#filter-brands');
    if (!box) return;
    const q = normalizeText(brandQuery);
    const filtered = q ? facets.brands.filter(([name]) => normalizeText(name).includes(q)) : facets.brands;
    box.innerHTML = `
      <button type="button" class="filter-row ${!filters.marca ? 'active' : ''}" data-marca="">
        <span>Todas</span><span class="count">${products.length}</span>
      </button>
      ${filtered.map(([name, cnt]) => `
        <button type="button" class="filter-row ${filters.marca === name ? 'active' : ''}" data-marca="${esc(name)}">
          <span>${esc(name)}</span><span class="count">${cnt}</span>
        </button>
      `).join('')}
    `;
    box.querySelectorAll('[data-marca]').forEach((btn) => {
      btn.addEventListener('click', () => {
        filters.marca = btn.dataset.marca;
        visibleCount = PAGE_SIZE;
        refresh();
      });
    });
  }

  function renderChips() {
    const box = app.querySelector('#active-chips');
    if (!box) return;
    const chips = [];
    if (filters.cat) chips.push({ key: 'cat', label: `Categoría: ${filters.cat}` });
    if (filters.marca) chips.push({ key: 'marca', label: `Marca: ${filters.marca}` });
    if (filters.color) chips.push({ key: 'color', label: `Color: ${filters.color}` });
    if (filters.talle) chips.push({ key: 'talle', label: `Talle: ${filters.talle}` });
    if (filters.min > globalMin || filters.max < globalMax) {
      chips.push({ key: 'precio', label: `${formatPrice(filters.min)} – ${formatPrice(filters.max)}` });
    }
    if (filters.oferta) chips.push({ key: 'oferta', label: 'Solo ofertas' });
    if (filters.q) chips.push({ key: 'q', label: `"${filters.q}"` });

    if (chips.length === 0) {
      box.innerHTML = '';
      return;
    }
    box.innerHTML = `
      ${chips.map((c) => `
        <button type="button" class="chip" data-clear-key="${c.key}">${esc(c.label)} ${icon('x', 12)}</button>
      `).join('')}
      <button type="button" class="chip chip-clear" id="chip-clear-all">Limpiar todo</button>
    `;
    box.querySelectorAll('[data-clear-key]').forEach((b) => {
      b.addEventListener('click', () => {
        const k = b.dataset.clearKey;
        if (k === 'precio') { filters.min = globalMin; filters.max = globalMax; syncPriceInputs(); }
        else if (k === 'oferta') { filters.oferta = false; const cb = app.querySelector('#filter-oferta'); if (cb) cb.checked = false; }
        else if (k === 'q') {
          filters.q = '';
          const ci = app.querySelector('#cat-search-input');
          if (ci) ci.value = '';
          const ni = document.getElementById('nav-search-input');
          if (ni) ni.value = '';
        }
        else filters[k] = '';
        visibleCount = PAGE_SIZE;
        refresh();
      });
    });
    box.querySelector('#chip-clear-all')?.addEventListener('click', clearAll);
  }

  function syncPriceInputs() {
    app.querySelector('#price-min').value = filters.min;
    app.querySelector('#price-max').value = filters.max;
    app.querySelector('#range-min').value = filters.min;
    app.querySelector('#range-max').value = filters.max;
    app.querySelector('#label-min').textContent = formatPrice(filters.min);
    app.querySelector('#label-max').textContent = formatPrice(filters.max);
  }

  function clearAll() {
    filters.cat = '';
    filters.marca = '';
    filters.color = '';
    filters.talle = '';
    filters.min = globalMin;
    filters.max = globalMax;
    filters.oferta = false;
    filters.q = '';
    filters.orden = 'relevancia';
    visibleCount = PAGE_SIZE;
    app.querySelector('#cat-search-input').value = '';
    app.querySelector('#cat-sort').value = 'relevancia';
    const cb = app.querySelector('#filter-oferta');
    if (cb) cb.checked = false;
    syncPriceInputs();
    refresh();
  }

  function refresh() {
    syncUrl();
    renderBrandsList();
    renderChips();

    // Actualizar estados activos de botones
    app.querySelectorAll('#filter-cats [data-cat]').forEach((b) => b.classList.toggle('active', b.dataset.cat === filters.cat));
    app.querySelectorAll('#filter-colors [data-color]').forEach((b) => b.classList.toggle('active', b.dataset.color === filters.color));
    app.querySelectorAll('#filter-sizes [data-size]').forEach((b) => b.classList.toggle('active', b.dataset.size === filters.talle));

    const matched = applyFilters();
    const countEl = app.querySelector('#results-count');
    if (countEl) {
      countEl.textContent = matched.length === 1
        ? '1 producto encontrado'
        : `${matched.length} productos encontrados`;
    }

    const grid = app.querySelector('#catalog-grid');
    const loadMoreWrap = app.querySelector('#load-more-wrap');
    if (matched.length === 0) {
      grid.innerHTML = `
        <div class="empty-state grid-span-all">
          <div class="empty-icon">${icon('search', 36)}</div>
          <h3>No encontramos nada con esos filtros</h3>
          <p class="muted">Probá sacando algún filtro o buscando otro término.</p>
          <button type="button" class="btn btn-primary" id="empty-clear-btn">Limpiar filtros</button>
        </div>`;
      loadMoreWrap.innerHTML = '';
      grid.querySelector('#empty-clear-btn')?.addEventListener('click', clearAll);
      return;
    }

    const slice = matched.slice(0, visibleCount);
    grid.innerHTML = slice.map((p) => renderProductCard(p)).join('');
    bindProductCardEvents(grid);

    const remaining = matched.length - slice.length;
    if (remaining > 0) {
      loadMoreWrap.innerHTML = `
        <button type="button" class="btn btn-outline btn-lg" id="btn-load-more">
          Cargar más (${Math.min(PAGE_SIZE, remaining)} de ${remaining} restantes)
        </button>`;
      loadMoreWrap.querySelector('#btn-load-more')?.addEventListener('click', () => {
        visibleCount += PAGE_SIZE;
        refresh();
      });
    } else {
      loadMoreWrap.innerHTML = matched.length > PAGE_SIZE
        ? `<p class="muted small">Mostrando todos los ${matched.length} productos.</p>`
        : '';
    }
  }

  // Event listeners
  app.querySelectorAll('#filter-cats [data-cat]').forEach((b) =>
    b.addEventListener('click', () => {
      filters.cat = b.dataset.cat;
      visibleCount = PAGE_SIZE;
      refresh();
    })
  );

  app.querySelectorAll('#filter-colors [data-color]').forEach((b) =>
    b.addEventListener('click', () => {
      filters.color = filters.color === b.dataset.color ? '' : b.dataset.color;
      visibleCount = PAGE_SIZE;
      refresh();
    })
  );

  app.querySelectorAll('#filter-sizes [data-size]').forEach((b) =>
    b.addEventListener('click', () => {
      filters.talle = filters.talle === b.dataset.size ? '' : b.dataset.size;
      visibleCount = PAGE_SIZE;
      refresh();
    })
  );

  app.querySelector('#brand-filter-search')?.addEventListener('input', (e) => {
    brandQuery = e.target.value;
    renderBrandsList();
  });

  // Búsqueda con debounce 150ms
  let searchTimer = null;
  app.querySelector('#cat-search-input')?.addEventListener('input', (e) => {
    if (searchTimer) clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      filters.q = e.target.value;
      visibleCount = PAGE_SIZE;
      refresh();
    }, 150);
  });

  app.querySelector('#cat-sort')?.addEventListener('change', (e) => {
    filters.orden = e.target.value;
    refresh();
  });

  app.querySelector('#filter-oferta')?.addEventListener('change', (e) => {
    filters.oferta = e.target.checked;
    visibleCount = PAGE_SIZE;
    refresh();
  });

  const onPriceChange = () => {
    if (filters.min > filters.max) {
      const tmp = filters.min;
      filters.min = filters.max;
      filters.max = tmp;
    }
    syncPriceInputs();
    visibleCount = PAGE_SIZE;
    refresh();
  };
  app.querySelector('#price-min')?.addEventListener('change', (e) => {
    filters.min = Math.max(globalMin, Number(e.target.value) || globalMin);
    onPriceChange();
  });
  app.querySelector('#price-max')?.addEventListener('change', (e) => {
    filters.max = Math.min(globalMax, Number(e.target.value) || globalMax);
    onPriceChange();
  });
  app.querySelector('#range-min')?.addEventListener('input', (e) => {
    filters.min = Math.min(Number(e.target.value), filters.max);
    syncPriceInputs();
  });
  app.querySelector('#range-min')?.addEventListener('change', onPriceChange);
  app.querySelector('#range-max')?.addEventListener('input', (e) => {
    filters.max = Math.max(Number(e.target.value), filters.min);
    syncPriceInputs();
  });
  app.querySelector('#range-max')?.addEventListener('change', onPriceChange);

  app.querySelector('#btn-clear-all-side')?.addEventListener('click', clearAll);

  // Drawer mobile filtros
  const panel = app.querySelector('#filters-panel');
  const backdrop = app.querySelector('#filter-backdrop');
  const openPanel = () => { panel.classList.add('open'); backdrop.hidden = false; document.body.classList.add('no-scroll'); };
  const closePanel = () => { panel.classList.remove('open'); backdrop.hidden = true; document.body.classList.remove('no-scroll'); };
  app.querySelector('#btn-toggle-filters')?.addEventListener('click', openPanel);
  app.querySelector('#btn-close-filters')?.addEventListener('click', closePanel);
  backdrop?.addEventListener('click', closePanel);

  refresh();

  return () => {
    if (searchTimer) clearTimeout(searchTimer);
    document.body.classList.remove('no-scroll');
  };
}
