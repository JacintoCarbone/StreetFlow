// Panel de Administración completo para el dueño (#/admin)
// Permite editar nombre, logo, colores en vivo, contacto, envíos, datos bancarios,
// cupones, Mercado Pago Uruguay real, ropa/catálogo y pedidos sin tocar código.
import { applyThemeVars, formatPrice, ingestPublicConfig } from '../config.js';
import { normalizeText, reloadProducts, state } from '../store.js';
import { closeModal, esc, openModal, toast } from '../ui.js';

const SESSION_KEY = 'sf_admin_token';
const CATEGORIES = ['Remeras', 'Buzos', 'Hoodies', 'Camperas', 'Joggers', 'Shorts', 'Gorras', 'Zapatillas', 'Accesorios'];
const PALETTES = [
  { name: 'Verde Ácido Street', bg: '#0B0B0C', surface: '#141417', text: '#F4F4F0', accent: '#C6FF00', secondary: '#FF3D7F' },
  { name: 'Rojo Hype', bg: '#0C0B0B', surface: '#171414', text: '#F7F5F2', accent: '#FF2E43', secondary: '#FFC400' },
  { name: 'Azul Eléctrico', bg: '#090C12', surface: '#121824', text: '#F2F6FF', accent: '#00D1FF', secondary: '#FF3D7F' },
  { name: 'Naranja Urbano', bg: '#0C0B0A', surface: '#171513', text: '#FAF7F2', accent: '#FF7A00', secondary: '#C6FF00' },
  { name: 'Blanco Minimal', bg: '#F4F4F1', surface: '#FFFFFF', text: '#111113', accent: '#111113', secondary: '#FF3D7F' },
];
const ORDER_STATES = ['pendiente', 'aprobado', 'enviado', 'entregado', 'rechazado', 'cancelado'];

function getToken() {
  try { return sessionStorage.getItem(SESSION_KEY) || ''; } catch { return ''; }
}
function setToken(tok) {
  try {
    if (tok) sessionStorage.setItem(SESSION_KEY, tok);
    else sessionStorage.removeItem(SESSION_KEY);
  } catch { /* noop */ }
}

async function apiFetch(url, { method = 'GET', body = null } = {}) {
  const headers = {};
  const tok = getToken();
  if (tok) headers['Authorization'] = `Bearer ${tok}`;
  if (body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
    cache: 'no-store',
  });
  let data = {};
  try { data = await res.json(); } catch { /* noop */ }
  return { ok: res.ok, status: res.status, data };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo.'));
    reader.readAsDataURL(file);
  });
}

async function uploadImageFile(file) {
  if (!file) throw new Error('Elegí una imagen.');
  if (file.size > 8 * 1024 * 1024) throw new Error('La imagen pesa más de 8 MB.');
  const dataUrl = await readFileAsDataUrl(file);
  const res = await apiFetch('/api/admin/upload', {
    method: 'POST',
    body: { filename: file.name, dataUrl },
  });
  if (!res.ok || !res.data.ok) throw new Error(res.data.error || 'Error al subir la imagen.');
  return res.data.path;
}

async function downloadAdminFile(url, fallbackFilename) {
  const headers = {};
  const tok = getToken();
  if (tok) headers['Authorization'] = `Bearer ${tok}`;
  const res = await fetch(url, { headers, cache: 'no-store' });
  if (!res.ok) {
    let errMsg = 'No se pudo descargar el archivo.';
    try {
      const d = await res.json();
      if (d?.error) errMsg = d.error;
    } catch { /* noop */ }
    throw new Error(errMsg);
  }
  const blob = await res.blob();
  const cd = res.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename="([^"]+)"/i);
  const filename = m ? m[1] : fallbackFilename;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objUrl), 2000);
}

export function renderAdmin(app) {
  let activeTab = 'orders';
  let settings = null;
  let mpStatus = { hasAccessToken: false, accessTokenMask: '', hasWebhookSecret: false, envOverride: false };
  let tryonStatus = { hasApiKey: false, apiKeyMask: '', envOverride: false, provider: 'fashn' };
  let emailStatus = { hasSecret: false, secretMask: '', envOverride: false };
  let orders = [];
  let orderFilter = 'todos';
  let catalogQuery = '';
  let catalogCat = '';
  let catalogPage = 1;
  let mpTestMsg = null;
  let tryonTestMsg = null;
  let emailTestMsg = null;

  async function boot() {
    app.innerHTML = `<div class="app-loader"><div class="loader-ring"></div><span>Cargando panel de administración…</span></div>`;
    const auth = await apiFetch('/api/admin/auth-status');
    if (!auth.ok) {
      app.innerHTML = `<section class="section page-section"><div class="empty-state"><h3>No se pudo conectar con el servidor local</h3></div></section>`;
      return;
    }
    if (!auth.data.hasPassword) {
      renderSetup();
      return;
    }
    if (!auth.data.authenticated) {
      renderLogin();
      return;
    }
    await loadAdminData();
    renderDashboard();
  }

  function renderSetup() {
    app.innerHTML = `
      <section class="section page-section admin-auth-wrap">
        <div class="admin-auth-card">
          <span class="eyebrow">PRIMER INGRESO</span>
          <h1>Configurá tu acceso</h1>
          <p class="muted">Ingresá el correo electrónico autorizado y creá una contraseña segura para administrar la tienda.</p>
          <form id="admin-setup-form" class="admin-form-stack">
            <label class="field">Correo electrónico autorizado
              <input type="email" id="setup-email" required autocomplete="email" placeholder="tu@correo.com" />
            </label>
            <label class="field">Nueva contraseña (mín. 8 caracteres)
              <input type="password" id="setup-pw1" required minlength="8" autocomplete="new-password" placeholder="Elegí una contraseña segura" />
            </label>
            <label class="field">Repetí la contraseña
              <input type="password" id="setup-pw2" required minlength="8" autocomplete="new-password" placeholder="Volvé a escribirla" />
            </label>
            <div class="field-error" id="setup-err" hidden></div>
            <button type="submit" class="btn btn-primary btn-lg btn-block">Activar acceso</button>
          </form>
        </div>
      </section>
    `;
    app.querySelector('#admin-setup-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = app.querySelector('#setup-email').value.trim();
      const pw1 = app.querySelector('#setup-pw1').value;
      const pw2 = app.querySelector('#setup-pw2').value;
      const err = app.querySelector('#setup-err');
      if (pw1 !== pw2) {
        err.textContent = 'Las contraseñas no coinciden.';
        err.hidden = false;
        return;
      }
      const res = await apiFetch('/api/admin/setup', { method: 'POST', body: { email, password: pw1 } });
      if (!res.ok) {
        err.textContent = res.data.error || 'No se pudo configurar el acceso.';
        err.hidden = false;
        return;
      }
      setToken(res.data.token);
      toast('Acceso activado. Bienvenido', 'success');
      await loadAdminData();
      renderDashboard();
    });
  }

  function renderLogin() {
    app.innerHTML = `
      <section class="section page-section admin-auth-wrap">
        <div class="admin-auth-card">
          <span class="eyebrow">ACCESO RESTRINGIDO</span>
          <h1>Iniciar sesión</h1>
          <p class="muted">Ingresá tu correo electrónico autorizado y contraseña.</p>
          <form id="admin-login-form" class="admin-form-stack">
            <label class="field">Correo electrónico
              <input type="email" id="login-email" required autocomplete="email" placeholder="tu@correo.com" />
            </label>
            <label class="field">Contraseña
              <input type="password" id="login-pw" required autocomplete="current-password" placeholder="Tu contraseña" />
            </label>
            <div class="field-error" id="login-err" hidden></div>
            <button type="submit" class="btn btn-primary btn-lg btn-block">Ingresar</button>
          </form>
          <a href="#/" class="btn btn-ghost btn-block">← Volver a la tienda</a>
        </div>
      </section>
    `;
    app.querySelector('#admin-login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = app.querySelector('#login-email').value.trim();
      const pw = app.querySelector('#login-pw').value;
      const err = app.querySelector('#login-err');
      const res = await apiFetch('/api/admin/login', { method: 'POST', body: { email, password: pw } });
      if (!res.ok) {
        err.textContent = res.data.error || 'Correo electrónico o contraseña incorrectos.';
        err.hidden = false;
        return;
      }
      setToken(res.data.token);
      toast('Sesión iniciada', 'success');
      await loadAdminData();
      renderDashboard();
    });
  }

  async function loadAdminData() {
    const [sRes, oRes] = await Promise.all([
      apiFetch('/api/admin/settings'),
      apiFetch('/api/admin/orders'),
    ]);
    if (sRes.status === 401 || oRes.status === 401) {
      setToken('');
      renderLogin();
      return false;
    }
    if (sRes.ok) {
      settings = sRes.data.settings;
      mpStatus = sRes.data.mercadopagoStatus || mpStatus;
      tryonStatus = sRes.data.tryonStatus || tryonStatus;
      emailStatus = sRes.data.emailStatus || emailStatus;
    }
    if (oRes.ok) {
      orders = oRes.data.orders || [];
    }
    return true;
  }

  async function saveSettingsPatch(patch, successMsg = 'Cambios guardados') {
    const res = await apiFetch('/api/admin/settings', { method: 'PUT', body: patch });
    if (res.status === 401) {
      setToken('');
      renderLogin();
      return false;
    }
    if (!res.ok) {
      toast(res.data.error || 'No se pudieron guardar los cambios.', 'error');
      return false;
    }
    settings = res.data.settings;
    if (res.data.publicConfig) ingestPublicConfig(res.data.publicConfig);
    await reloadStatusOnly();
    toast(successMsg, 'success');
    return true;
  }

  async function reloadStatusOnly() {
    const sRes = await apiFetch('/api/admin/settings');
    if (sRes.ok) {
      settings = sRes.data.settings;
      mpStatus = sRes.data.mercadopagoStatus || mpStatus;
      tryonStatus = sRes.data.tryonStatus || tryonStatus;
      emailStatus = sRes.data.emailStatus || emailStatus;
    }
  }

  function renderDashboard() {
    if (!settings) return;
    const tabs = [
      { id: 'orders', label: `Pedidos (${orders.length})` },
      { id: 'brand', label: 'Tienda y colores' },
      { id: 'contact', label: 'Contacto y envíos' },
      { id: 'mp', label: 'Mercado Pago' },
      { id: 'tryon', label: 'Probador IA' },
      { id: 'comms', label: 'Emails y SEO' },
      { id: 'catalog', label: `Ropa (${state.products.length})` },
      { id: 'security', label: 'Seguridad' },
    ];

    app.innerHTML = `
      <section class="section page-section admin-page">
        <div class="admin-topbar">
          <div>
            <span class="eyebrow">PANEL DE CONTROL</span>
            <h1 class="page-title">${esc(settings.store.name)} · Admin</h1>
          </div>
          <div class="admin-top-actions">
            <a href="#/" class="btn btn-outline btn-sm">Ver tienda ↗</a>
            <button type="button" class="btn btn-ghost btn-sm" id="admin-logout-btn">Cerrar sesión</button>
          </div>
        </div>

        <nav class="admin-tabs" role="tablist">
          ${tabs.map((t) => `
            <button type="button" role="tab" class="admin-tab ${activeTab === t.id ? 'active' : ''}"
              data-admin-tab="${t.id}" aria-selected="${activeTab === t.id}">${esc(t.label)}</button>
          `).join('')}
        </nav>

        <div class="admin-content" id="admin-tab-body"></div>
      </section>
    `;

    app.querySelector('#admin-logout-btn').addEventListener('click', async () => {
      await apiFetch('/api/admin/logout', { method: 'POST' });
      setToken('');
      toast('Sesión cerrada', 'info');
      renderLogin();
    });

    app.querySelectorAll('[data-admin-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.adminTab;
        renderDashboard();
      });
    });

    const body = app.querySelector('#admin-tab-body');
    if (activeTab === 'orders') renderOrdersTab(body);
    else if (activeTab === 'brand') renderBrandTab(body);
    else if (activeTab === 'contact') renderContactTab(body);
    else if (activeTab === 'mp') renderMpTab(body);
    else if (activeTab === 'tryon') renderTryonTab(body);
    else if (activeTab === 'comms') renderCommsTab(body);
    else if (activeTab === 'catalog') renderCatalogTab(body);
    else if (activeTab === 'security') renderSecurityTab(body);
  }

  // ---------------------------- TAB 1: PEDIDOS ----------------------------
  function renderOrdersTab(body) {
    const approvedTotal = orders
      .filter((o) => ['aprobado', 'enviado', 'entregado'].includes(o.estado))
      .reduce((acc, o) => acc + (Number(o.total) || 0), 0);
    const pendingCount = orders.filter((o) => o.estado === 'pendiente').length;
    const filtered = orderFilter === 'todos' ? orders : orders.filter((o) => o.estado === orderFilter);

    body.innerHTML = `
      <div class="admin-kpis">
        <div class="kpi-card"><span>Pedidos totales</span><strong>${orders.length}</strong></div>
        <div class="kpi-card"><span>Facturado aprobado</span><strong>${formatPrice(approvedTotal)}</strong></div>
        <div class="kpi-card"><span>Pendientes</span><strong>${pendingCount}</strong></div>
        <div class="kpi-card"><span>Prendas en catálogo</span><strong>${state.products.length}</strong></div>
      </div>

      <div class="admin-card">
        <div class="admin-card-head">
          <h2>Pedidos recibidos</h2>
          <div class="admin-inline-actions">
            <select id="admin-order-filter" class="sf-select">
              <option value="todos" ${orderFilter === 'todos' ? 'selected' : ''}>Todos los estados</option>
              ${ORDER_STATES.map((st) => `<option value="${st}" ${orderFilter === st ? 'selected' : ''}>${st}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-outline btn-sm" id="btn-export-csv">Exportar CSV</button>
            <button type="button" class="btn btn-outline btn-sm" id="btn-download-backup">Backup (.zip)</button>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-refresh-orders">↻ Actualizar</button>
          </div>
        </div>

        ${filtered.length === 0
          ? `<div class="empty-state compact"><p class="muted">Todavía no hay pedidos en esta vista.</p></div>`
          : `<div class="admin-table-wrap">
              <table class="sf-table admin-table">
                <thead>
                  <tr><th>Pedido</th><th>Fecha</th><th>Cliente</th><th>Pago</th><th>Total</th><th>Estado</th><th>Acción</th></tr>
                </thead>
                <tbody>
                  ${filtered.map((o) => `
                    <tr>
                      <td class="mono"><strong>${esc(o.id)}</strong>${o.stockRestored ? ' <span class="badge badge-cat">Stock repuesto</span>' : ''}</td>
                      <td class="xs">${esc((o.fecha || '').slice(0, 16).replace('T', ' '))}</td>
                      <td>${esc(o.customer?.nombre || '')}<div class="muted xs">${esc(o.customer?.email || '')}</div></td>
                      <td>${esc((o.payment?.metodo || '').toUpperCase())}${o.provider === 'mercadopago' ? ' <span class="badge badge-new">MP</span>' : ''}</td>
                      <td><strong>${formatPrice(o.total)}</strong></td>
                      <td>
                        <select class="sf-select sf-select-sm" data-order-state="${esc(o.id)}">
                          ${ORDER_STATES.map((st) => `<option value="${st}" ${o.estado === st ? 'selected' : ''}>${st}</option>`).join('')}
                        </select>
                      </td>
                      <td><button type="button" class="btn btn-ghost btn-sm" data-order-view="${esc(o.id)}">Ver</button></td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>`}
      </div>
    `;

    body.querySelector('#admin-order-filter').addEventListener('change', (e) => {
      orderFilter = e.target.value;
      renderOrdersTab(body);
    });
    body.querySelector('#btn-export-csv').addEventListener('click', async () => {
      try {
        await downloadAdminFile('/api/admin/orders/export', 'streetflow-pedidos.csv');
        toast('CSV de pedidos descargado', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    body.querySelector('#btn-download-backup').addEventListener('click', async () => {
      try {
        await downloadAdminFile('/api/admin/backup', 'streetflow-backup.zip');
        toast('Backup ZIP descargado (sin claves secretas)', 'success');
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    body.querySelector('#btn-refresh-orders').addEventListener('click', async () => {
      await loadAdminData();
      renderDashboard();
      toast('Pedidos actualizados', 'info');
    });
    body.querySelectorAll('[data-order-state]').forEach((sel) => {
      sel.addEventListener('change', async () => {
        const oid = sel.dataset.orderState;
        const res = await apiFetch(`/api/admin/orders/${encodeURIComponent(oid)}`, {
          method: 'PATCH',
          body: { estado: sel.value },
        });
        if (res.ok) {
          const updated = res.data.order;
          const idx = orders.findIndex((x) => x.id === oid);
          const prevRestored = idx >= 0 ? Boolean(orders[idx].stockRestored) : false;
          if (idx >= 0 && updated) orders[idx] = updated;
          if (updated && Boolean(updated.stockRestored) !== prevRestored) {
            await reloadProducts();
            toast(
              updated.stockRestored
                ? `Pedido ${oid} → ${sel.value} (stock repuesto automáticamente)`
                : `Pedido ${oid} → ${sel.value} (stock descontado nuevamente)`,
              'success'
            );
            renderOrdersTab(body);
          } else {
            toast(`Pedido ${oid} → ${sel.value}`, 'success');
          }
        } else {
          toast(res.data.error || 'Error actualizando estado', 'error');
        }
      });
    });
    body.querySelectorAll('[data-order-view]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const o = orders.find((x) => x.id === btn.dataset.orderView);
        if (!o) return;
        openModal({
          title: `Pedido ${o.id}`,
          wide: true,
          content: `
            <div class="order-details-grid">
              <div>
                <h4>Cliente</h4>
                <p><strong>${esc(o.customer?.nombre)}</strong> · CI ${esc(o.customer?.ci || '-')}</p>
                <p class="muted small">${esc(o.customer?.email)} · ${esc(o.customer?.telefono)}</p>
              </div>
              <div>
                <h4>Entrega</h4>
                <p>${o.shipping?.metodo === 'envio'
                  ? `${esc(o.shipping.direccion)}, ${esc(o.shipping.ciudad)}, ${esc(o.shipping.departamento)} (CP ${esc(o.shipping.cp)})`
                  : 'Retiro en local'}</p>
                <p class="muted small">Pago: ${esc((o.payment?.metodo || '').toUpperCase())} ${o.payment?.mpPaymentId ? `· MP #${esc(o.payment.mpPaymentId)}` : ''}</p>
              </div>
            </div>
            <div class="order-items-box" style="margin-top:16px">
              ${(o.items || []).map((it) => `
                <div class="order-item-row">
                  <img src="${esc(it.thumb)}" alt="" />
                  <div class="flex-1"><strong>${esc(it.name)}</strong><div class="muted xs">${esc(it.color)} · Talle ${esc(it.size)} · ×${it.qty}</div></div>
                  <strong>${formatPrice(it.lineTotal)}</strong>
                </div>
              `).join('')}
              <div class="summary-line total"><span>Total</span><strong>${formatPrice(o.total)}</strong></div>
            </div>
          `,
        });
      });
    });
  }

  // ------------------------ TAB 2: TIENDA Y COLORES ------------------------
  function renderBrandTab(body) {
    const s = settings.store;
    const t = settings.theme;
    body.innerHTML = `
      <form id="admin-brand-form" class="admin-card admin-form-stack">
        <h2>Identidad de la tienda</h2>
        <div class="form-grid-2">
          <label class="field">Nombre de la tienda
            <input type="text" name="name" value="${esc(s.name)}" required />
          </label>
          <label class="field">Frase corta (footer)
            <input type="text" name="tagline" value="${esc(s.tagline)}" />
          </label>
          <label class="field">Etiqueta chica del inicio
            <input type="text" name="heroSticker" value="${esc(s.heroSticker)}" />
          </label>
          <label class="field">Título inicio (línea 1)
            <input type="text" name="heroTitle" value="${esc(s.heroTitle)}" />
          </label>
          <label class="field">Título inicio (línea 2 destacada)
            <input type="text" name="heroTitleAccent" value="${esc(s.heroTitleAccent)}" />
          </label>
          <label class="field span-2">Subtítulo inicio
            <input type="text" name="heroSubtitle" value="${esc(s.heroSubtitle)}" />
          </label>
          <label class="field span-2">Cinta deslizante (marquee)
            <input type="text" name="marqueeText" value="${esc(s.marqueeText)}" />
          </label>
        </div>

        <div class="admin-logo-box">
          <div>
            <strong>Logo propio (opcional)</strong>
            <p class="muted xs">Si no subís imagen, se usa automáticamente el nombre de la tienda con tipografía urbana.</p>
          </div>
          <div class="admin-logo-controls">
            ${s.logoUrl ? `<img src="${esc(s.logoUrl)}" alt="Logo actual" class="admin-logo-preview" id="logo-preview" />` : `<span class="muted xs" id="logo-preview-empty">Sin imagen (texto automático)</span>`}
            <label class="btn btn-outline btn-sm">Subir logo
              <input type="file" id="admin-logo-file" accept="image/png,image/jpeg,image/webp" hidden />
            </label>
            ${s.logoUrl ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-clear-logo">Usar texto</button>` : ''}
          </div>
        </div>

        <hr class="admin-hr" />
        <h2>Colores en vivo</h2>
        <p class="muted small">Elegí una paleta lista o ajustá cada color y mirá el cambio al instante en toda la web.</p>
        <div class="palette-presets">
          ${PALETTES.map((p, i) => `
            <button type="button" class="palette-btn" data-palette-idx="${i}">
              <span class="palette-dots">
                <i style="background:${p.bg}"></i>
                <i style="background:${p.accent}"></i>
                <i style="background:${p.secondary}"></i>
              </span>
              ${esc(p.name)}
            </button>
          `).join('')}
        </div>

        <div class="color-pickers-grid">
          <label class="color-field">Fondo<input type="color" name="bg" value="${esc(t.bg)}" /></label>
          <label class="color-field">Tarjetas<input type="color" name="surface" value="${esc(t.surface)}" /></label>
          <label class="color-field">Texto<input type="color" name="text" value="${esc(t.text)}" /></label>
          <label class="color-field">Acento principal<input type="color" name="accent" value="${esc(t.accent)}" /></label>
          <label class="color-field">Acento secundario<input type="color" name="secondary" value="${esc(t.secondary)}" /></label>
        </div>

        <div class="admin-save-row">
          <button type="submit" class="btn btn-primary btn-lg">Guardar nombre y colores</button>
        </div>
      </form>
    `;

    const form = body.querySelector('#admin-brand-form');
    const livePreview = () => {
      applyThemeVars({
        bg: form.bg.value,
        surface: form.surface.value,
        text: form.text.value,
        accent: form.accent.value,
        secondary: form.secondary.value,
      });
    };
    ['bg', 'surface', 'text', 'accent', 'secondary'].forEach((k) => {
      form[k].addEventListener('input', livePreview);
    });
    body.querySelectorAll('[data-palette-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pal = PALETTES[Number(btn.dataset.paletteIdx)];
        form.bg.value = pal.bg;
        form.surface.value = pal.surface;
        form.text.value = pal.text;
        form.accent.value = pal.accent;
        form.secondary.value = pal.secondary;
        livePreview();
      });
    });

    body.querySelector('#admin-logo-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        toast('Subiendo logo…', 'info');
        const path = await uploadImageFile(file);
        settings.store.logoUrl = path;
        const ok = await saveSettingsPatch({ store: { ...settings.store, logoUrl: path } }, 'Logo actualizado');
        if (ok) renderBrandTab(body);
      } catch (err) {
        toast(err.message, 'error');
      }
    });
    body.querySelector('#btn-clear-logo')?.addEventListener('click', async () => {
      const ok = await saveSettingsPatch({ store: { ...settings.store, logoUrl: '' } }, 'Volviste al logo de texto');
      if (ok) renderBrandTab(body);
    });

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const ok = await saveSettingsPatch({
        store: {
          name: form.name.value.trim() || 'STREETFLOW',
          tagline: form.tagline.value.trim(),
          logoUrl: settings.store.logoUrl || '',
          heroSticker: form.heroSticker.value.trim(),
          heroTitle: form.heroTitle.value.trim(),
          heroTitleAccent: form.heroTitleAccent.value.trim(),
          heroSubtitle: form.heroSubtitle.value.trim(),
          marqueeText: form.marqueeText.value.trim(),
        },
        theme: {
          bg: form.bg.value,
          surface: form.surface.value,
          text: form.text.value,
          accent: form.accent.value,
          secondary: form.secondary.value,
        },
      }, 'Nombre y colores guardados');
      if (ok) {
        document.title = `Panel Admin · ${settings.store.name}`;
        renderDashboard();
      }
    });
  }

  // ----------------------- TAB 3: CONTACTO Y ENVÍOS ------------------------
  function renderContactTab(body) {
    const c = settings.contact;
    const com = settings.commerce;
    const bank = com.bankInfo || {};
    const coupons = Array.isArray(com.coupons) ? com.coupons : [];

    body.innerHTML = `
      <form id="admin-contact-form" class="admin-card admin-form-stack">
        <h2>Contacto y local</h2>
        <div class="form-grid-2">
          <label class="field">Teléfono visible
            <input type="text" name="phone" value="${esc(c.phone)}" placeholder="Ej: 099 123 456" />
          </label>
          <label class="field">WhatsApp (solo números con código país)
            <input type="text" name="whatsapp" value="${esc(c.whatsapp)}" placeholder="Ej: 59899123456" />
          </label>
          <label class="field">Email de contacto
            <input type="email" name="email" value="${esc(c.email)}" placeholder="hola@tutienda.com.uy" />
          </label>
          <label class="field">Instagram
            <input type="text" name="instagram" value="${esc(c.instagram)}" placeholder="@tutienda.uy" />
          </label>
          <label class="field">Nombre del showroom / retiro
            <input type="text" name="showroomName" value="${esc(c.showroomName)}" />
          </label>
          <label class="field">Horarios
            <input type="text" name="hours" value="${esc(c.hours)}" />
          </label>
          <label class="field span-2">Dirección
            <input type="text" name="address" value="${esc(c.address)}" />
          </label>
        </div>

        <hr class="admin-hr" />
        <h2>Envíos y descuentos</h2>
        <div class="form-grid-2">
          <label class="field">Costo de envío ($U)
            <input type="number" name="shippingCost" min="0" value="${Number(com.shippingCost || 0)}" />
          </label>
          <label class="field">Envío gratis desde ($U)
            <input type="number" name="freeShippingFrom" min="0" value="${Number(com.freeShippingFrom || 0)}" />
          </label>
          <label class="field">% OFF por transferencia
            <input type="number" name="transferDiscountPct" min="0" max="50" value="${Number(com.transferDiscountPct || 0)}" />
          </label>
          <label class="field">% OFF Combo conjunto (2+ prendas mismo diseño)
            <input type="number" name="comboDiscountPct" min="0" max="50" value="${Number(com.comboDiscountPct ?? 10)}" />
          </label>
        </div>

        <hr class="admin-hr" />
        <h2>Cuenta bancaria (Transferencia Uruguay)</h2>
        <div class="form-grid-2">
          <label class="field">Banco
            <input type="text" name="banco" value="${esc(bank.banco || '')}" placeholder="Ej: BROU / Itaú / Santander" />
          </label>
          <label class="field">Tipo de cuenta
            <input type="text" name="tipoCuenta" value="${esc(bank.tipoCuenta || '')}" placeholder="Caja de Ahorro en $U" />
          </label>
          <label class="field">Número de cuenta
            <input type="text" name="cuenta" value="${esc(bank.cuenta || '')}" />
          </label>
          <label class="field">Titular
            <input type="text" name="titular" value="${esc(bank.titular || '')}" />
          </label>
        </div>

        <div class="admin-save-row">
          <button type="submit" class="btn btn-primary btn-lg">Guardar contacto, envíos y banco</button>
        </div>
      </form>

      <div class="admin-card admin-form-stack" style="margin-top:20px">
        <h2>Cupones de descuento</h2>
        <div class="coupons-list">
          ${coupons.length === 0 ? `<span class="muted small">Sin cupones creados.</span>` : coupons.map((cp, i) => `
            <div class="coupon-row">
              <strong class="mono">${esc(cp.code)}</strong>
              <span>${Number(cp.percent)}% OFF</span>
              <label class="checkbox-row xs">
                <input type="checkbox" data-cp-toggle="${i}" ${cp.active ? 'checked' : ''} /> Activo
              </label>
              <button type="button" class="link-danger" data-cp-del="${i}">Eliminar</button>
            </div>
          `).join('')}
        </div>
        <form id="admin-coupon-add" class="coupon-add-row">
          <input type="text" id="new-cp-code" placeholder="CÓDIGO (ej: VERANO15)" required />
          <input type="number" id="new-cp-pct" placeholder="% OFF" min="1" max="80" required />
          <button type="submit" class="btn btn-outline btn-sm">+ Agregar cupón</button>
        </form>
      </div>
    `;

    const form = body.querySelector('#admin-contact-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveSettingsPatch({
        contact: {
          phone: form.phone.value.trim(),
          whatsapp: form.whatsapp.value.replace(/\D/g, ''),
          email: form.email.value.trim(),
          instagram: form.instagram.value.trim(),
          showroomName: form.showroomName.value.trim(),
          hours: form.hours.value.trim(),
          address: form.address.value.trim(),
        },
        commerce: {
          shippingCost: Number(form.shippingCost.value) || 0,
          freeShippingFrom: Number(form.freeShippingFrom.value) || 0,
          transferDiscountPct: Number(form.transferDiscountPct.value) || 0,
          comboDiscountPct: Number(form.comboDiscountPct.value) || 0,
          bankInfo: {
            banco: form.banco.value.trim(),
            tipoCuenta: form.tipoCuenta.value.trim(),
            cuenta: form.cuenta.value.trim(),
            titular: form.titular.value.trim(),
          },
        },
      }, 'Datos de contacto y envíos guardados');
    });

    body.querySelectorAll('[data-cp-toggle]').forEach((cb) => {
      cb.addEventListener('change', async () => {
        const next = coupons.map((x, idx) => idx === Number(cb.dataset.cpToggle) ? { ...x, active: cb.checked } : x);
        await saveSettingsPatch({ commerce: { coupons: next } }, 'Cupón actualizado');
        renderContactTab(body);
      });
    });
    body.querySelectorAll('[data-cp-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const next = coupons.filter((_, idx) => idx !== Number(btn.dataset.cpDel));
        await saveSettingsPatch({ commerce: { coupons: next } }, 'Cupón eliminado');
        renderContactTab(body);
      });
    });
    body.querySelector('#admin-coupon-add').addEventListener('submit', async (e) => {
      e.preventDefault();
      const code = body.querySelector('#new-cp-code').value.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
      const percent = Number(body.querySelector('#new-cp-pct').value);
      if (!code || !(percent >= 1 && percent <= 80)) {
        toast('Ingresá un código válido y porcentaje entre 1 y 80.', 'error');
        return;
      }
      const next = [...coupons.filter((x) => x.code.toUpperCase() !== code), { code, percent, active: true }];
      await saveSettingsPatch({ commerce: { coupons: next } }, `Cupón ${code} agregado`);
      renderContactTab(body);
    });
  }

  // ------------------------- TAB 4: MERCADO PAGO ---------------------------
  function renderMpTab(body) {
    const mp = settings.mercadopago || {};
    const em = settings.commerce?.enabledMethods || {};
    const statusClass = mpStatus.hasAccessToken ? (mp.mode === 'production' ? 'ok' : 'pending') : 'neutral';
    const statusText = mpStatus.hasAccessToken
      ? (mp.mode === 'production' ? 'CONECTADO · COBROS REALES' : 'CONECTADO · PRUEBAS (SANDBOX)')
      : 'SIN CONFIGURAR · MODO DEMO';

    body.innerHTML = `
      <div class="admin-card admin-form-stack">
        <div class="mp-status-banner ${statusClass}">
          <strong>${statusText}</strong>
          ${mpStatus.hasAccessToken ? `<span class="mono xs">Token guardado: ${esc(mpStatus.accessTokenMask)} ${mpStatus.envOverride ? '(por variable de entorno)' : ''}</span>` : '<span class="xs">Cargá tu Access Token para empezar a cobrar con Mercado Pago Uruguay.</span>'}
        </div>

        <details class="mp-guide">
          <summary>¿Cómo obtengo mi Access Token de Mercado Pago Uruguay? (Guía rápida)</summary>
          <ol>
            <li>Entrá a <strong>mercadopago.com.uy/developers</strong> e iniciá sesión con tu cuenta de Mercado Pago.</li>
            <li>Creá una aplicación (o elegí una existente) y seleccioná <strong>Checkout Pro</strong>.</li>
            <li>En el menú izquierdo, abrí <strong>Credenciales de prueba</strong> (para probar) o <strong>Credenciales de producción</strong> (para cobrar de verdad).</li>
            <li>Copiá el <strong>Access Token</strong> (empieza con <code>APP_USR-...</code> o <code>TEST-...</code>), pegalo abajo, guardá y tocá <strong>"Probar conexión"</strong>.</li>
          </ol>
        </details>

        <form id="admin-mp-form" class="admin-form-stack">
          <div class="form-grid-2">
            <label class="field">Modo de operación
              <select name="mode" class="sf-select">
                <option value="sandbox" ${mp.mode === 'sandbox' ? 'selected' : ''}>Pruebas (Sandbox — sin cobro real)</option>
                <option value="production" ${mp.mode === 'production' ? 'selected' : ''}>Producción (Cobros reales en $U)</option>
              </select>
            </label>
            <label class="field">URL pública HTTPS (solo al subir a internet)
              <input type="text" name="publicBaseUrl" value="${esc(mp.publicBaseUrl || '')}" placeholder="https://tutienda.com.uy (vacío en local)" />
            </label>
            <label class="field span-2">Access Token ${mpStatus.hasAccessToken ? '(dejar vacío para conservar el guardado)' : ''}
              <input type="password" name="mpAccessToken" autocomplete="off" placeholder="APP_USR-..." />
            </label>
            <label class="field">Public Key (opcional)
              <input type="text" name="publicKey" value="${esc(mp.publicKey || '')}" placeholder="APP_USR-..." />
            </label>
            <label class="field">Webhook Secret (opcional, para producción)
              <input type="password" name="mpWebhookSecret" autocomplete="off" placeholder="${mpStatus.hasWebhookSecret ? '•••• guardado ••••' : 'Clave secreta del webhook'}" />
            </label>
          </div>

          ${mpTestMsg ? `<div class="info-box ${mpTestMsg.ok ? 'mp-test-ok' : 'mp-test-err'}">${esc(mpTestMsg.text)}</div>` : ''}

          <div class="admin-inline-actions">
            <button type="submit" class="btn btn-primary btn-lg">Guardar Mercado Pago</button>
            <button type="button" class="btn btn-outline" id="btn-mp-test">Probar conexión</button>
            ${mpStatus.hasAccessToken && !mpStatus.envOverride ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-mp-clear">Quitar token</button>` : ''}
          </div>
        </form>

        <hr class="admin-hr" />
        <h2>Medios de pago visibles en el checkout</h2>
        <div class="method-toggles-grid" id="method-toggles">
          ${[
            ['mercadopago', 'Mercado Pago (Checkout Pro)'],
            ['transferencia', 'Transferencia bancaria'],
            ['abitab', 'Abitab / Redpagos'],
            ['efectivo', 'Efectivo al retirar en local'],
            ['debitoDemo', 'Tarjeta débito (simulada demo)'],
            ['creditoDemo', 'Tarjeta crédito (simulada demo)'],
          ].map(([k, lbl]) => `
            <label class="checkbox-row">
              <input type="checkbox" data-method-key="${k}" ${em[k] !== false ? 'checked' : ''} />
              <span>${lbl}</span>
            </label>
          `).join('')}
        </div>
        <div>
          <button type="button" class="btn btn-ghost btn-sm" id="btn-save-methods">Guardar medios habilitados</button>
        </div>
      </div>
    `;

    const form = body.querySelector('#admin-mp-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patch = {
        mercadopago: {
          mode: form.mode.value,
          publicKey: form.publicKey.value.trim(),
          publicBaseUrl: form.publicBaseUrl.value.trim().replace(/\/+$/, ''),
        },
      };
      if (form.mpAccessToken.value.trim()) patch.mpAccessToken = form.mpAccessToken.value.trim();
      if (form.mpWebhookSecret.value.trim()) patch.mpWebhookSecret = form.mpWebhookSecret.value.trim();
      mpTestMsg = null;
      const ok = await saveSettingsPatch(patch, 'Configuración de Mercado Pago guardada');
      if (ok) renderMpTab(body);
    });

    body.querySelector('#btn-mp-test').addEventListener('click', async () => {
      const typed = form.mpAccessToken.value.trim();
      toast('Probando conexión con Mercado Pago…', 'info');
      const res = await apiFetch('/api/admin/mp/test', {
        method: 'POST',
        body: typed ? { accessToken: typed } : {},
      });
      if (res.ok && res.data.ok) {
        mpTestMsg = {
          ok: true,
          text: `Conexión exitosa! Cuenta: ${res.data.nickname || res.data.email} · País: ${res.data.country_id || res.data.site_id} ${res.data.is_test ? '(Usuario de prueba)' : '(Cuenta real)'}`,
        };
      } else {
        mpTestMsg = { ok: false, text: `${res.data.error || 'No se pudo validar el token.'}` };
      }
      renderMpTab(body);
    });

    body.querySelector('#btn-mp-clear')?.addEventListener('click', async () => {
      mpTestMsg = null;
      const ok = await saveSettingsPatch({ clearMpToken: true }, 'Token eliminado · tienda en modo demo');
      if (ok) renderMpTab(body);
    });

    body.querySelector('#btn-save-methods').addEventListener('click', async () => {
      const enabledMethods = {};
      body.querySelectorAll('[data-method-key]').forEach((cb) => {
        enabledMethods[cb.dataset.methodKey] = cb.checked;
      });
      await saveSettingsPatch({ commerce: { enabledMethods } }, 'Medios de pago actualizados');
    });
  }

  // ------------------------- TAB 5: PROBADOR IA ----------------------------
  function renderTryonTab(body) {
    const tr = settings.tryon || { enabled: true, provider: 'fashn', maxPerHour: 3 };
    const isEnabled = tr.enabled !== false;
    const statusClass = tryonStatus.hasApiKey ? (isEnabled ? 'ok' : 'pending') : 'neutral';
    const statusText = tryonStatus.hasApiKey
      ? (isEnabled ? `ACTIVO · ${(tr.provider || 'fashn').toUpperCase()}` : 'CONFIGURADO · PAUSADO EN TIENDA')
      : 'PENDIENTE DE API KEY';

    body.innerHTML = `
      <div class="admin-card admin-form-stack">
        <div class="mp-status-banner ${statusClass}">
          <strong>${statusText}</strong>
          ${tryonStatus.hasApiKey
            ? `<span class="mono xs">API Key guardada: ${esc(tryonStatus.apiKeyMask)} ${tryonStatus.envOverride ? '(por variable de entorno TRYON_API_KEY)' : ''}</span>`
            : '<span class="xs">Cargá tu API Key de FASHN AI o fal.ai para que los clientes puedan probarse las prendas con su foto.</span>'}
        </div>

        <details class="mp-guide">
          <summary>¿Cómo obtengo mi API Key del Probador Virtual IA? (Guía rápida)</summary>
          <ol>
            <li><strong>Opción recomendada — FASHN AI:</strong> entrá a <code>app.fashn.ai/api</code>, creá una cuenta, cargá créditos (aprox. USD 0.075 por prueba) y generá una API Key.</li>
            <li><strong>Opción alternativa — fal.ai:</strong> entrá a <code>fal.ai/dashboard/keys</code>, creá una API Key y seleccioná el proveedor <strong>fal.ai (FASHN v1.5)</strong> abajo.</li>
            <li>Pegá tu API Key en el campo de abajo, guardá y tocá <strong>"Probar conexión"</strong>.</li>
            <li>Las fotos de clientes se procesan en memoria y <strong>no se guardan</strong> en tu servidor; además tenés límite por IP por hora para controlar costos.</li>
          </ol>
        </details>

        <form id="admin-tryon-form" class="admin-form-stack">
          <label class="checkbox-row">
            <input type="checkbox" name="enabled" ${isEnabled ? 'checked' : ''} />
            <span>Mostrar botón <strong>"Probátelo con IA"</strong> en las fichas de remeras, buzos, hoodies, camperas, joggers y shorts</span>
          </label>

          <div class="form-grid-2">
            <label class="field">Proveedor de IA
              <select name="provider" class="sf-select">
                <option value="fashn" ${(tr.provider || 'fashn') === 'fashn' ? 'selected' : ''}>FASHN AI (Recomendado)</option>
                <option value="fal" ${tr.provider === 'fal' ? 'selected' : ''}>fal.ai (FASHN v1.5)</option>
              </select>
            </label>
            <label class="field">Máximo de pruebas por IP / hora
              <input type="number" name="maxPerHour" min="1" max="30" value="${Number(tr.maxPerHour || 3)}" />
            </label>
            <label class="field span-2">API Key ${tryonStatus.hasApiKey ? '(dejar vacío para conservar la guardada)' : ''}
              <input type="password" name="tryonApiKey" autocomplete="off" placeholder="fa-... o clave de fal.ai" />
            </label>
          </div>

          ${tryonTestMsg ? `<div class="info-box ${tryonTestMsg.ok ? 'mp-test-ok' : 'mp-test-err'}">${esc(tryonTestMsg.text)}</div>` : ''}

          <div class="admin-inline-actions">
            <button type="submit" class="btn btn-primary btn-lg">Guardar Probador IA</button>
            <button type="button" class="btn btn-outline" id="btn-tryon-test">Probar conexión</button>
            ${tryonStatus.hasApiKey && !tryonStatus.envOverride ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-tryon-clear">Quitar API Key</button>` : ''}
          </div>
        </form>
      </div>
    `;

    const form = body.querySelector('#admin-tryon-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patch = {
        tryon: {
          enabled: form.enabled.checked,
          provider: form.provider.value,
          maxPerHour: Math.max(1, Math.min(30, Number(form.maxPerHour.value) || 3)),
        },
      };
      if (form.tryonApiKey.value.trim()) patch.tryonApiKey = form.tryonApiKey.value.trim();
      tryonTestMsg = null;
      const ok = await saveSettingsPatch(patch, 'Configuración de Probador IA guardada');
      if (ok) renderTryonTab(body);
    });

    body.querySelector('#btn-tryon-test').addEventListener('click', async () => {
      const typed = form.tryonApiKey.value.trim();
      toast('Validando conexión con el proveedor de IA…', 'info');
      const res = await apiFetch('/api/admin/tryon/test', {
        method: 'POST',
        body: { provider: form.provider.value, ...(typed ? { apiKey: typed } : {}) },
      });
      if (res.ok && res.data.ok) {
        tryonTestMsg = { ok: true, text: res.data.message || 'Conexión validada correctamente.' };
      } else {
        tryonTestMsg = { ok: false, text: res.data.error || 'No se pudo validar la API Key.' };
      }
      renderTryonTab(body);
    });

    body.querySelector('#btn-tryon-clear')?.addEventListener('click', async () => {
      tryonTestMsg = null;
      const ok = await saveSettingsPatch({ clearTryonKey: true }, 'API Key de Probador IA eliminada');
      if (ok) renderTryonTab(body);
    });
  }

  // ----------------------- TAB 6: EMAILS, ANALÍTICA Y SEO ------------------
  function renderCommsTab(body) {
    const em = settings.email || {};
    const an = settings.analytics || {};
    const isSmtp = (em.provider || 'resend') === 'smtp';
    const statusClass = emailStatus.hasSecret ? (em.enabled ? 'ok' : 'pending') : 'neutral';
    const statusText = emailStatus.hasSecret
      ? (em.enabled ? `NOTIFICACIONES ACTIVAS · ${(em.provider || 'resend').toUpperCase()}` : 'CONFIGURADO · PAUSADO')
      : 'SIN CONFIGURAR';

    body.innerHTML = `
      <div class="admin-card admin-form-stack">
        <h2>Notificaciones por email</h2>
        <div class="mp-status-banner ${statusClass}">
          <strong>${statusText}</strong>
          ${emailStatus.hasSecret
            ? `<span class="mono xs">Credencial guardada: ${esc(emailStatus.secretMask)} ${emailStatus.envOverride ? '(por variable de entorno EMAIL_SECRET)' : ''}</span>`
            : '<span class="xs">Activá Resend o SMTP (por ejemplo Gmail con Contraseña de aplicación) para enviar confirmaciones a clientes y recibir alertas de ventas.</span>'}
        </div>

        <details class="mp-guide">
          <summary>¿Cómo configuro los emails automáticos? (Guía rápida)</summary>
          <ol>
            <li><strong>Opción recomendada — Resend:</strong> creá cuenta gratis en <code>resend.com</code> (hasta 3.000 mails/mes), verificá tu dominio y pegá la API Key (<code>re_...</code>).</li>
            <li><strong>Opción SMTP (Gmail / Brevo / Zoho):</strong> elegí proveedor <strong>SMTP</strong>, host <code>smtp.gmail.com</code>, puerto <code>587</code>, tu correo como usuario y una <em>Contraseña de aplicación</em> de Google (no tu contraseña normal).</li>
          </ol>
        </details>

        <form id="admin-email-form" class="admin-form-stack">
          <label class="checkbox-row">
            <input type="checkbox" name="enabled" ${em.enabled ? 'checked' : ''} />
            <span>Activar envío automático de emails al confirmarse un pedido</span>
          </label>
          <div class="admin-tags-row">
            <label class="checkbox-row"><input type="checkbox" name="sendCustomerConfirmation" ${em.sendCustomerConfirmation !== false ? 'checked' : ''} /> Enviar confirmación al cliente</label>
            <label class="checkbox-row"><input type="checkbox" name="sendOwnerAlert" ${em.sendOwnerAlert !== false ? 'checked' : ''} /> Enviar alerta de nueva venta al dueño</label>
          </div>

          <div class="form-grid-2">
            <label class="field">Proveedor
              <select name="provider" id="email-provider-sel" class="sf-select">
                <option value="resend" ${!isSmtp ? 'selected' : ''}>Resend API (Recomendado)</option>
                <option value="smtp" ${isSmtp ? 'selected' : ''}>SMTP / TLS (Gmail, Brevo, Zoho)</option>
              </select>
            </label>
            <label class="field">Correo remitente (From)
              <input type="email" name="fromEmail" value="${esc(em.fromEmail || '')}" placeholder="pedidos@tutienda.com.uy" />
            </label>
            <label class="field span-2">Correo donde recibís alertas de ventas
              <input type="email" name="ownerEmail" value="${esc(em.ownerEmail || '')}" placeholder="tu@correo.com" />
            </label>
          </div>

          <div class="form-grid-2" id="email-smtp-fields" ${isSmtp ? '' : 'hidden'}>
            <label class="field">Servidor SMTP
              <input type="text" name="smtpHost" value="${esc(em.smtpHost || '')}" placeholder="smtp.gmail.com" />
            </label>
            <label class="field">Puerto SMTP
              <input type="number" name="smtpPort" min="1" max="65535" value="${Number(em.smtpPort || 587)}" />
            </label>
            <label class="field span-2">Usuario SMTP
              <input type="text" name="smtpUser" value="${esc(em.smtpUser || '')}" placeholder="tu@correo.com" />
            </label>
          </div>

          <label class="field">API Key Resend o Contraseña SMTP ${emailStatus.hasSecret ? '(dejar vacío para conservar la guardada)' : ''}
            <input type="password" name="emailSecret" autocomplete="off" placeholder="re_... o contraseña de aplicación" />
          </label>

          ${emailTestMsg ? `<div class="info-box ${emailTestMsg.ok ? 'mp-test-ok' : 'mp-test-err'}">${esc(emailTestMsg.text)}</div>` : ''}

          <div class="admin-inline-actions">
            <button type="submit" class="btn btn-primary btn-lg">Guardar emails</button>
            <button type="button" class="btn btn-outline" id="btn-email-test">Enviar correo de prueba</button>
            ${emailStatus.hasSecret && !emailStatus.envOverride ? `<button type="button" class="btn btn-ghost btn-sm" id="btn-email-clear">Quitar clave</button>` : ''}
          </div>
        </form>
      </div>

      <form id="admin-analytics-form" class="admin-card admin-form-stack" style="margin-top:20px">
        <h2>Analítica y SEO</h2>
        <p class="muted small">Si dejás estos campos vacíos no se carga ningún script externo. Al agregar tu ID, el servidor habilita automáticamente la CSP estricta solo para ese proveedor y dispara eventos de vista de producto, carrito y compra.</p>
        <div class="form-grid-2">
          <label class="field">Google Analytics 4 (Measurement ID)
            <input type="text" name="ga4Id" value="${esc(an.ga4Id || '')}" placeholder="Ej: G-XXXXXXXXXX" />
          </label>
          <label class="field">Meta Pixel ID (Instagram / Facebook Ads)
            <input type="text" name="metaPixelId" value="${esc(an.metaPixelId || '')}" placeholder="Ej: 123456789012345" />
          </label>
        </div>

        <div class="admin-inline-actions">
          <button type="submit" class="btn btn-primary">Guardar analítica</button>
          <a href="/sitemap.xml" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Ver sitemap.xml ↗</a>
          <a href="/robots.txt" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">Ver robots.txt ↗</a>
        </div>
      </form>
    `;

    const emForm = body.querySelector('#admin-email-form');
    const smtpBox = body.querySelector('#email-smtp-fields');
    body.querySelector('#email-provider-sel').addEventListener('change', (e) => {
      smtpBox.hidden = e.target.value !== 'smtp';
    });

    emForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const patch = {
        email: {
          enabled: emForm.enabled.checked,
          provider: emForm.provider.value,
          fromEmail: emForm.fromEmail.value.trim(),
          ownerEmail: emForm.ownerEmail.value.trim(),
          smtpHost: emForm.smtpHost.value.trim(),
          smtpPort: Number(emForm.smtpPort.value) || 587,
          smtpUser: emForm.smtpUser.value.trim(),
          sendCustomerConfirmation: emForm.sendCustomerConfirmation.checked,
          sendOwnerAlert: emForm.sendOwnerAlert.checked,
        },
      };
      if (emForm.emailSecret.value.trim()) patch.emailSecret = emForm.emailSecret.value.trim();
      emailTestMsg = null;
      const ok = await saveSettingsPatch(patch, 'Configuración de emails guardada');
      if (ok) renderCommsTab(body);
    });

    body.querySelector('#btn-email-test').addEventListener('click', async () => {
      const toEmail = emForm.ownerEmail.value.trim();
      if (!toEmail) {
        toast('Completá el correo destinatario para enviar la prueba.', 'error');
        return;
      }
      toast('Enviando correo de prueba…', 'info');
      const res = await apiFetch('/api/admin/email/test', {
        method: 'POST',
        body: {
          toEmail,
          email: {
            provider: emForm.provider.value,
            fromEmail: emForm.fromEmail.value.trim(),
            ownerEmail: toEmail,
            smtpHost: emForm.smtpHost.value.trim(),
            smtpPort: Number(emForm.smtpPort.value) || 587,
            smtpUser: emForm.smtpUser.value.trim(),
          },
          ...(emForm.emailSecret.value.trim() ? { emailSecret: emForm.emailSecret.value.trim() } : {}),
        },
      });
      if (res.ok && res.data.ok) {
        emailTestMsg = { ok: true, text: res.data.message || 'Correo enviado correctamente.' };
      } else {
        emailTestMsg = { ok: false, text: res.data.error || 'No se pudo enviar el correo de prueba.' };
      }
      renderCommsTab(body);
    });

    body.querySelector('#btn-email-clear')?.addEventListener('click', async () => {
      emailTestMsg = null;
      const ok = await saveSettingsPatch({ clearEmailSecret: true }, 'Clave de email eliminada');
      if (ok) renderCommsTab(body);
    });

    const anForm = body.querySelector('#admin-analytics-form');
    anForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      await saveSettingsPatch({
        analytics: {
          ga4Id: anForm.ga4Id.value.trim().toUpperCase(),
          metaPixelId: anForm.metaPixelId.value.replace(/\D/g, ''),
        },
      }, 'Configuración de analítica guardada');
    });
  }

  // ------------------------ TAB 7: ROPA / CATÁLOGO -------------------------
  function renderCatalogTab(body) {
    const q = normalizeText(catalogQuery);
    const filtered = state.products.filter((p) => {
      if (catalogCat && p.category !== catalogCat) return false;
      if (q && !p._search.includes(q)) return false;
      return true;
    });
    const perPage = 20;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    catalogPage = Math.min(catalogPage, totalPages);
    const slice = filtered.slice((catalogPage - 1) * perPage, catalogPage * perPage);

    body.innerHTML = `
      <div class="admin-card admin-form-stack">
        <div class="admin-card-head">
          <h2>Gestión de ropa (${filtered.length})</h2>
          <button type="button" class="btn btn-primary" id="btn-add-product">+ Agregar prenda</button>
        </div>

        <div class="admin-bulk-box">
          <span class="small"><strong>Actualizar precio masivo por categoría:</strong></span>
          <select id="bulk-cat" class="sf-select">
            ${CATEGORIES.map((c) => `<option value="${c}">${c}</option>`).join('')}
          </select>
          <input type="number" id="bulk-price" min="1" placeholder="Nuevo precio $U" />
          <button type="button" class="btn btn-outline btn-sm" id="btn-bulk-apply">Aplicar a toda la categoría</button>
        </div>

        <div class="admin-inline-actions">
          <input type="search" id="admin-cat-search" class="mini-input" value="${esc(catalogQuery)}" placeholder="Buscar prenda o marca..." />
          <select id="admin-cat-filter" class="sf-select">
            <option value="">Todas las categorías</option>
            ${CATEGORIES.map((c) => `<option value="${c}" ${catalogCat === c ? 'selected' : ''}>${c}</option>`).join('')}
          </select>
        </div>

        <div class="admin-table-wrap">
          <table class="sf-table admin-table">
            <thead>
              <tr><th>Foto</th><th>Nombre</th><th>Marca</th><th>Categoría</th><th>Precio</th><th>Colores</th><th>Acciones</th></tr>
            </thead>
            <tbody>
              ${slice.map((p) => `
                <tr>
                  <td><img src="${esc(p.editorialThumb || p.thumb)}" alt="" class="admin-prod-thumb" loading="lazy" /></td>
                  <td><strong>${esc(p.name)}</strong>${p.editorialImage ? ' <span class="badge badge-new">EDITORIAL</span>' : ''}</td>
                  <td>${esc(p.brand)}</td>
                  <td>${esc(p.category)}</td>
                  <td><strong>${formatPrice(p.price)}</strong></td>
                  <td>${(p.colors || []).map((c) => `<span class="mini-swatch inline" title="${esc(c.name)}" style="background:${esc(c.hex)}"></span>`).join('')}</td>
                  <td>
                    <div class="admin-inline-actions">
                      <button type="button" class="btn btn-ghost btn-sm" data-edit-prod="${esc(p.id)}">Editar</button>
                      <button type="button" class="link-danger" data-del-prod="${esc(p.id)}">Borrar</button>
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>

        <div class="admin-pagination">
          <button type="button" class="btn btn-ghost btn-sm" id="cat-prev" ${catalogPage <= 1 ? 'disabled' : ''}>← Anterior</button>
          <span class="muted small">Página ${catalogPage} de ${totalPages}</span>
          <button type="button" class="btn btn-ghost btn-sm" id="cat-next" ${catalogPage >= totalPages ? 'disabled' : ''}>Siguiente →</button>
        </div>
      </div>
    `;

    body.querySelector('#btn-add-product').addEventListener('click', () => openProductModal(null, body));
    body.querySelector('#admin-cat-search').addEventListener('input', (e) => {
      catalogQuery = e.target.value;
      catalogPage = 1;
      renderCatalogTab(body);
    });
    body.querySelector('#admin-cat-filter').addEventListener('change', (e) => {
      catalogCat = e.target.value;
      catalogPage = 1;
      renderCatalogTab(body);
    });
    body.querySelector('#cat-prev')?.addEventListener('click', () => { catalogPage--; renderCatalogTab(body); });
    body.querySelector('#cat-next')?.addEventListener('click', () => { catalogPage++; renderCatalogTab(body); });

    body.querySelector('#btn-bulk-apply').addEventListener('click', async () => {
      const cat = body.querySelector('#bulk-cat').value;
      const price = Number(body.querySelector('#bulk-price').value);
      if (!(price > 0)) {
        toast('Ingresá un precio válido mayor a 0.', 'error');
        return;
      }
      const res = await apiFetch('/api/admin/products/bulk-price', {
        method: 'POST',
        body: { category: cat, price },
      });
      if (res.ok) {
        await reloadProducts();
        toast(`Actualizados ${res.data.updated} productos de ${cat} a ${formatPrice(price)}`, 'success');
        renderCatalogTab(body);
      } else {
        toast(res.data.error || 'Error actualizando precios', 'error');
      }
    });

    body.querySelectorAll('[data-edit-prod]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = state.productMap.get(btn.dataset.editProd);
        if (p) openProductModal(p, body);
      });
    });
    body.querySelectorAll('[data-del-prod]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const pid = btn.dataset.delProd;
        const p = state.productMap.get(pid);
        if (!p || !window.confirm(`¿Eliminar "${p.name}" del catálogo?`)) return;
        const res = await apiFetch(`/api/admin/products/${encodeURIComponent(pid)}`, { method: 'DELETE' });
        if (res.ok) {
          await reloadProducts();
          toast('Prenda eliminada', 'info');
          renderDashboard();
        } else {
          toast(res.data.error || 'No se pudo eliminar', 'error');
        }
      });
    });
  }

  function openProductModal(existing) {
    const isEdit = Boolean(existing);
    const colorsDraft = isEdit && existing.colors?.length
      ? existing.colors.map((c) => ({ ...c }))
      : [{ name: 'Negro', hex: '#111111', image: '', thumb: '' }];
    let editorialImage = existing?.editorialImage || '';
    let editorialThumb = existing?.editorialThumb || '';

    const html = `
      <form id="prod-modal-form" class="admin-form-stack">
        <div class="form-grid-2">
          <label class="field span-2">Nombre de la prenda *
            <input type="text" name="name" value="${esc(existing?.name || '')}" required placeholder="Ej: Hoodie Nike Classic" />
          </label>
          <label class="field">Marca *
            <input type="text" name="brand" value="${esc(existing?.brand || '')}" required placeholder="Ej: Nike" />
          </label>
          <label class="field">Diseño / colección
            <input type="text" name="design" value="${esc(existing?.design || '')}" placeholder="Ej: Classic Logo" />
          </label>
          <label class="field span-2">Categoría
            <select name="category" class="sf-select">
              ${CATEGORIES.map((c) => `<option value="${c}" ${existing?.category === c ? 'selected' : ''}>${c}</option>`).join('')}
            </select>
          </label>
          <label class="field">Precio ($U) *
            <input type="number" name="price" min="1" value="${esc(existing?.price || 1500)}" required />
          </label>
          <label class="field">Precio anterior tachado (opcional)
            <input type="number" name="compareAtPrice" min="0" value="${esc(existing?.compareAtPrice || '')}" placeholder="Activa etiqueta OFERTA" />
          </label>
          <label class="field span-2">Talles (separados por coma)
            <input type="text" name="sizes" value="${esc((existing?.sizes || ['S', 'M', 'L', 'XL', 'XXL']).join(', '))}" />
          </label>
          <label class="field span-2">Stock por talle (opcional — vacío = sin límite)
            <input type="text" name="stock" value="${esc(existing?.stock ? Object.entries(existing.stock).map(([k, v]) => `${k}:${v}`).join(', ') : '')}" placeholder="Ej: S:5, M:3, L:0, XL:2" />
          </label>
          <label class="field span-2">Descripción
            <input type="text" name="description" value="${esc(existing?.description || '')}" placeholder="Descripción breve de la prenda" />
          </label>
        </div>

        <div class="admin-tags-row">
          <label class="checkbox-row"><input type="checkbox" name="tag_destacado" ${existing?.tags?.includes('destacado') ? 'checked' : ''} /> Destacado</label>
          <label class="checkbox-row"><input type="checkbox" name="tag_nuevo" ${existing?.tags?.includes('nuevo') ? 'checked' : ''} /> Nuevo</label>
          <label class="checkbox-row"><input type="checkbox" name="tag_oferta" ${existing?.tags?.includes('oferta') ? 'checked' : ''} /> Oferta</label>
        </div>

        <div class="admin-logo-box">
          <div>
            <strong>Foto editorial en modelo (opcional)</strong>
            <p class="muted xs">Se muestra como portada principal en inicio, tarjetas (con hover a la prenda plana) y ficha del producto.</p>
          </div>
          <div class="admin-logo-controls" id="prod-editorial-controls"></div>
        </div>

        <div class="admin-colors-editor">
          <div class="admin-card-head">
            <strong>Fotos y colores</strong>
            <button type="button" class="btn btn-ghost btn-sm" id="btn-add-color">+ Agregar color</button>
          </div>
          <div id="prod-colors-list" class="admin-form-stack"></div>
        </div>

        <div class="admin-save-row">
          <button type="button" class="btn btn-ghost" id="prod-cancel-btn">Cancelar</button>
          <button type="submit" class="btn btn-primary btn-lg">${isEdit ? 'Guardar cambios' : 'Agregar al catálogo'}</button>
        </div>
      </form>
    `;

    openModal({
      title: isEdit ? `Editar: ${existing.name}` : 'Nueva prenda',
      content: html,
      wide: true,
      mountFn: (modalEl) => {
        const form = modalEl.querySelector('#prod-modal-form');
        const colorsList = modalEl.querySelector('#prod-colors-list');
        const editorialCtrl = modalEl.querySelector('#prod-editorial-controls');

        function drawEditorial() {
          editorialCtrl.innerHTML = `
            ${editorialImage ? `<img src="${esc(editorialThumb || editorialImage)}" alt="Editorial" class="admin-prod-thumb" />` : `<span class="muted xs">Sin foto editorial</span>`}
            <label class="btn btn-outline btn-sm">Subir editorial
              <input type="file" id="prod-editorial-file" accept="image/png,image/jpeg,image/webp" hidden />
            </label>
            ${editorialImage ? `<button type="button" class="link-danger" id="prod-editorial-clear">Quitar</button>` : ''}
          `;
          editorialCtrl.querySelector('#prod-editorial-file')?.addEventListener('change', async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            try {
              toast('Subiendo foto editorial…', 'info');
              const path = await uploadImageFile(f);
              editorialImage = path;
              editorialThumb = path;
              drawEditorial();
              toast('Foto editorial subida', 'success');
            } catch (err) {
              toast(err.message, 'error');
            }
          });
          editorialCtrl.querySelector('#prod-editorial-clear')?.addEventListener('click', () => {
            editorialImage = '';
            editorialThumb = '';
            drawEditorial();
          });
        }
        drawEditorial();

        function drawColors() {
          colorsList.innerHTML = colorsDraft.map((c, i) => `
            <div class="prod-color-row">
              <input type="color" data-col-hex="${i}" value="${esc(c.hex || '#111111')}" />
              <input type="text" data-col-name="${i}" value="${esc(c.name || '')}" placeholder="Color (ej: Negro)" />
              ${c.image ? `<img src="${esc(c.thumb || c.image)}" alt="" class="admin-prod-thumb" />` : `<span class="muted xs">Sin foto</span>`}
              <label class="btn btn-outline btn-sm">Subir foto
                <input type="file" data-col-file="${i}" accept="image/png,image/jpeg,image/webp" hidden />
              </label>
              ${colorsDraft.length > 1 ? `<button type="button" class="link-danger" data-col-del="${i}">Quitar</button>` : ''}
            </div>
          `).join('');
          colorsList.querySelectorAll('[data-col-hex]').forEach((inp) => inp.addEventListener('input', () => { colorsDraft[inp.dataset.colHex].hex = inp.value; }));
          colorsList.querySelectorAll('[data-col-name]').forEach((inp) => inp.addEventListener('input', () => { colorsDraft[inp.dataset.colName].name = inp.value; }));
          colorsList.querySelectorAll('[data-col-del]').forEach((btn) => btn.addEventListener('click', () => { colorsDraft.splice(Number(btn.dataset.colDel), 1); drawColors(); }));
          colorsList.querySelectorAll('[data-col-file]').forEach((inp) => {
            inp.addEventListener('change', async () => {
              const f = inp.files?.[0];
              if (!f) return;
              try {
                toast('Subiendo foto…', 'info');
                const path = await uploadImageFile(f);
                const idx = Number(inp.dataset.colFile);
                colorsDraft[idx].image = path;
                colorsDraft[idx].thumb = path;
                drawColors();
                toast('Foto subida', 'success');
              } catch (err) {
                toast(err.message, 'error');
              }
            });
          });
        }
        drawColors();

        modalEl.querySelector('#btn-add-color').addEventListener('click', () => {
          colorsDraft.push({ name: 'Blanco', hex: '#F2F2F2', image: '', thumb: '' });
          drawColors();
        });
        modalEl.querySelector('#prod-cancel-btn').addEventListener('click', closeModal);

        form.addEventListener('submit', async (e) => {
          e.preventDefault();
          const tags = [];
          if (form.tag_destacado.checked) tags.push('destacado');
          if (form.tag_nuevo.checked) tags.push('nuevo');
          if (form.tag_oferta.checked) tags.push('oferta');

          const validColors = colorsDraft.filter((c) => c.image);
          if (validColors.length === 0) {
            toast('Subí al menos una foto de la prenda.', 'error');
            return;
          }
          const payload = {
            name: form.name.value.trim(),
            brand: form.brand.value.trim(),
            design: form.design.value.trim(),
            category: form.category.value,
            price: Number(form.price.value),
            compareAtPrice: form.compareAtPrice.value ? Number(form.compareAtPrice.value) : null,
            sizes: form.sizes.value,
            stock: form.stock.value.trim(),
            description: form.description.value.trim(),
            tags,
            colors: validColors,
            editorialImage,
            editorialThumb,
          };
          const url = isEdit ? `/api/admin/products/${encodeURIComponent(existing.id)}` : '/api/admin/products';
          const res = await apiFetch(url, { method: isEdit ? 'PUT' : 'POST', body: payload });
          if (!res.ok) {
            toast(res.data.error || 'No se pudo guardar la prenda.', 'error');
            return;
          }
          closeModal();
          await reloadProducts();
          toast(isEdit ? 'Prenda actualizada' : 'Prenda agregada', 'success');
          renderDashboard();
        });
      },
    });
  }

  // -------------------------- TAB 7: SEGURIDAD -----------------------------
  function renderSecurityTab(body) {
    body.innerHTML = `
      <form id="admin-pw-form" class="admin-card admin-form-stack" style="max-width:520px">
        <h2>Cambiar contraseña del panel</h2>
        <label class="field">Contraseña actual
          <input type="password" name="currentPassword" required autocomplete="current-password" />
        </label>
        <label class="field">Nueva contraseña (mín. 8 caracteres)
          <input type="password" name="newPassword" required minlength="8" autocomplete="new-password" />
        </label>
        <label class="field">Repetir nueva contraseña
          <input type="password" name="newPassword2" required minlength="8" autocomplete="new-password" />
        </label>
        <button type="submit" class="btn btn-primary">Actualizar contraseña</button>
      </form>
    `;
    const form = body.querySelector('#admin-pw-form');
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (form.newPassword.value !== form.newPassword2.value) {
        toast('Las nuevas contraseñas no coinciden.', 'error');
        return;
      }
      const res = await apiFetch('/api/admin/password', {
        method: 'POST',
        body: { currentPassword: form.currentPassword.value, newPassword: form.newPassword.value },
      });
      if (res.ok) {
        if (res.data.token) setToken(res.data.token);
        form.reset();
        toast('Contraseña actualizada y otras sesiones cerradas', 'success');
      } else {
        toast(res.data.error || 'No se pudo cambiar la contraseña.', 'error');
      }
    });
  }

  boot();
  return null;
}
