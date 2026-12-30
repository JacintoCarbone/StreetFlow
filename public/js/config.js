// Configuración dinámica de la tienda (Uruguay - $U / UYU)
export let STORE_NAME = 'STREETFLOW';
export const STORE_TAGLINE = 'Drop urbano · Uruguay';
export const PAYMENT_PROVIDER = 'simulado';

export const UY_DEPARTMENTS = [
  'Montevideo',
  'Artigas',
  'Canelones',
  'Cerro Largo',
  'Colonia',
  'Durazno',
  'Flores',
  'Florida',
  'Lavalleja',
  'Maldonado',
  'Paysandú',
  'Río Negro',
  'Rivera',
  'Rocha',
  'Salto',
  'San José',
  'Soriano',
  'Tacuarembó',
  'Treinta y Tres',
];

export const SITE_SETTINGS = {
  store: {
    name: 'STREETFLOW',
    tagline: 'Drop urbano · Uruguay',
    logoUrl: '',
    heroSticker: 'DROP 2026 · URUGUAY',
    heroTitle: 'Tu estilo.',
    heroTitleAccent: 'En la calle.',
    heroSubtitle: 'Explorá prendas urbanas filtrando por marca, color o talle. Combiná remeras, hoodies, joggers y camperas con envíos a todo Uruguay.',
    marqueeText: 'NUEVOS DROPS · ENVÍOS A TODO URUGUAY · 3 CUOTAS SIN INTERÉS · 10% OFF TRANSFERENCIA · ABITAB / REDPAGOS · CUPÓN STREET10',
  },
  theme: {
    bg: '#0B0B0C',
    surface: '#141417',
    text: '#F4F4F0',
    accent: '#C6FF00',
    secondary: '#FF3D7F',
  },
  contact: {
    phone: '099 123 456',
    whatsapp: '59899123456',
    email: 'hola@streetflow.com.uy',
    instagram: '@streetflow.uy',
    address: 'Av. 18 de Julio 1234, Centro, Montevideo',
    hours: 'Lun a Sáb de 11:00 a 20:00 hs',
    showroomName: 'Showroom Montevideo',
  },
  mercadopago: {
    configured: false,
    mode: 'sandbox',
    publicKey: '',
    enabled: true,
  },
  tryon: {
    enabled: true,
    configured: false,
    provider: 'fashn',
    maxPerHour: 3,
  },
  analytics: {
    ga4Id: '',
    metaPixelId: '',
  },
  commerce: {
    currency: 'UYU',
    locale: 'es-UY',
    shippingCost: 250,
    freeShippingFrom: 4500,
    transferDiscountPct: 10,
    comboDiscountPct: 10,
    creditInstallments: { 1: 0, 3: 0, 6: 0.15 },
    coupons: [{ code: 'STREET10', percent: 10 }],
    bankInfo: {
      titular: 'StreetFlow Uruguay (Demo)',
      banco: 'BROU / Itaú (Demo)',
      tipoCuenta: 'Caja de Ahorro en $U',
      cuenta: '001548291-00001',
    },
    enabledMethods: {
      mercadopago: true,
      transferencia: true,
      abitab: true,
      efectivo: true,
      debitoDemo: true,
      creditoDemo: true,
    },
  },
};

export const STORE_CONFIG = {
  currency: 'UYU',
  locale: 'es-UY',
  shippingCost: 250,
  freeShippingFrom: 4500,
  transferDiscountPct: 10,
  comboDiscountPct: 10,
  creditInstallments: { 1: 0, 3: 0, 6: 0.15 },
  coupons: {
    STREET10: { type: 'percent', value: 10, label: '10% OFF (STREET10)' },
  },
  bankInfo: SITE_SETTINGS.commerce.bankInfo,
  enabledMethods: SITE_SETTINGS.commerce.enabledMethods,
};

export function getStoreName() {
  return SITE_SETTINGS.store?.name || 'STREETFLOW';
}

export function formatPrice(value) {
  const n = Math.round(Number(value) || 0);
  const formatted = new Intl.NumberFormat(STORE_CONFIG.locale || 'es-UY', {
    maximumFractionDigits: 0,
  }).format(n);
  return `$U ${formatted}`;
}

export function escapeAttr(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function whatsappUrl(message = '') {
  const digits = String(SITE_SETTINGS.contact?.whatsapp || '').replace(/\D/g, '');
  if (!digits) return '';
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ''}`;
}

function hexToRgb(hex) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

function adjustBrightness(hex, delta) {
  const rgb = hexToRgb(hex);
  if (!rgb) return hex;
  const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clamp(rgb[0] + delta);
  const g = clamp(rgb[1] + delta);
  const b = clamp(rgb[2] + delta);
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

function contrastInk(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return '#0B0B0C';
  const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  return lum > 0.56 ? '#0B0B0C' : '#F4F4F0';
}

function buildWordmarkHtml(name, logoUrl) {
  const safeName = escapeAttr(name || 'STREETFLOW');
  if (logoUrl) {
    return `<img src="${escapeAttr(logoUrl)}" alt="${safeName}" class="nav-logo-img" />`;
  }
  return `<span class="brand-wordmark"><span>${safeName}</span></span>`;
}

export function applyThemeVars(themeOverride = null) {
  const t = themeOverride || SITE_SETTINGS.theme || {};
  const root = document.documentElement;
  if (t.bg) {
    root.style.setProperty('--bg', t.bg);
    const rgb = hexToRgb(t.bg);
    if (rgb) {
      const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
      root.style.colorScheme = lum > 0.56 ? 'light' : 'dark';
    }
  }
  if (t.surface) {
    root.style.setProperty('--surface', t.surface);
    root.style.setProperty('--surface-2', adjustBrightness(t.surface, 10));
    root.style.setProperty('--surface-3', adjustBrightness(t.surface, 19));
    root.style.setProperty('--border', adjustBrightness(t.surface, 26));
  }
  if (t.text) root.style.setProperty('--text', t.text);
  if (t.accent) {
    root.style.setProperty('--accent', t.accent);
    root.style.setProperty('--accent-ink', contrastInk(t.accent));
    root.style.setProperty('--shadow-hard', `5px 5px 0 ${t.accent}`);
  }
  if (t.secondary) root.style.setProperty('--pink', t.secondary);
}

export function applySiteSettings() {
  const s = SITE_SETTINGS.store || {};
  const c = SITE_SETTINGS.contact || {};
  const com = SITE_SETTINGS.commerce || {};
  STORE_NAME = s.name || 'STREETFLOW';

  applyThemeVars();

  // Logos navbar y footer
  const navLogo = document.getElementById('nav-logo-link');
  if (navLogo) {
    navLogo.innerHTML = buildWordmarkHtml(s.name, s.logoUrl);
    navLogo.setAttribute('aria-label', `Inicio ${s.name || 'StreetFlow'}`);
  }
  const footerLogo = document.getElementById('footer-logo-slot');
  if (footerLogo) footerLogo.innerHTML = buildWordmarkHtml(s.name, s.logoUrl);

  // Footer textos y contacto
  const taglineEl = document.getElementById('footer-tagline');
  if (taglineEl) taglineEl.textContent = s.tagline || 'Drop urbano · Uruguay';

  const pillEl = document.getElementById('footer-mode-pill');
  if (pillEl) {
    const mp = SITE_SETTINGS.mercadopago || {};
    if (mp.configured && mp.mode === 'production') {
      pillEl.textContent = 'Pagos reales · Mercado Pago Uruguay';
    } else if (mp.configured) {
      pillEl.textContent = 'Mercado Pago Sandbox (pruebas)';
    } else {
      pillEl.textContent = 'Modo tienda local demo · Pagos simulados';
    }
  }

  const contactCol = document.getElementById('footer-contact-col');
  if (contactCol) {
    const lines = [];
    if (c.phone) lines.push(`<span>Tel: ${escapeAttr(c.phone)}</span>`);
    if (c.whatsapp) {
      const url = whatsappUrl(`Hola ${STORE_NAME}, tengo una consulta`);
      lines.push(`<a href="${escapeAttr(url)}" target="_blank" rel="noopener">WhatsApp: ${escapeAttr(c.phone || c.whatsapp)}</a>`);
    }
    if (c.email) lines.push(`<a href="mailto:${escapeAttr(c.email)}">${escapeAttr(c.email)}</a>`);
    if (c.instagram) {
      const handle = String(c.instagram).replace(/^@/, '').replace(/[^A-Za-z0-9._-]/g, '').trim();
      if (handle) {
        lines.push(`<a href="https://instagram.com/${escapeAttr(handle)}" target="_blank" rel="noopener">IG: ${escapeAttr(c.instagram)}</a>`);
      }
    }
    if (c.address) lines.push(`<span class="xs">${escapeAttr(c.address)}</span>`);
    if (c.hours) lines.push(`<span class="xs">${escapeAttr(c.hours)}</span>`);
    contactCol.innerHTML = `<h4>Contacto</h4>${lines.join('') || '<span>Sin datos cargados</span>'}`;
  }

  const infoCol = document.getElementById('footer-info-col');
  if (infoCol) {
    const firstCoupon = (com.coupons || [])[0];
    infoCol.innerHTML = `
      <h4>Ayuda y legales</h4>
      <a href="#/ayuda">Preguntas frecuentes</a>
      <a href="#/legales/cambios">Cambios y devoluciones</a>
      <a href="#/legales/privacidad">Política de privacidad</a>
      <a href="#/legales/terminos">Términos y condiciones</a>
      <span class="xs">Envío gratis desde ${formatPrice(com.freeShippingFrom ?? 4500)}</span>
      ${firstCoupon ? `<span class="xs">Cupón: <strong>${escapeAttr(firstCoupon.code)}</strong> (−${firstCoupon.percent}%)</span>` : ''}
    `;
  }

  const copyEl = document.getElementById('footer-copy');
  if (copyEl) copyEl.textContent = `© 2026 ${STORE_NAME} · Uruguay`;

  // Botón flotante de WhatsApp
  let waBtn = document.getElementById('wa-fab');
  const waHref = whatsappUrl(`Hola ${STORE_NAME}! Quiero hacer una consulta.`);
  const inAdmin = window.location.hash.startsWith('#/admin');
  if (waHref && !inAdmin) {
    if (!waBtn) {
      waBtn = document.createElement('a');
      waBtn.id = 'wa-fab';
      waBtn.className = 'wa-fab';
      waBtn.target = '_blank';
      waBtn.rel = 'noopener';
      waBtn.setAttribute('aria-label', 'Contactar por WhatsApp');
      waBtn.innerHTML = `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.88 9.88 0 0 0 4.79 1.22h.01c5.46 0 9.91-4.45 9.91-9.91C21.96 6.45 17.5 2 12.04 2Zm5.78 14.07c-.24.68-1.42 1.3-1.95 1.38-.5.07-1.12.1-1.8-.12-.42-.13-.95-.31-1.63-.6-2.87-1.24-4.74-4.13-4.88-4.32-.14-.19-1.17-1.56-1.17-2.97 0-1.41.74-2.1 1-2.39.26-.29.57-.36.76-.36h.55c.17 0 .4-.07.63.48.24.57.81 1.98.88 2.12.07.14.12.31.02.5-.1.19-.14.31-.29.48-.14.17-.3.38-.43.51-.14.14-.29.3-.12.58.17.29.74 1.22 1.59 1.98 1.09.97 2.01 1.27 2.3 1.41.29.14.45.12.62-.07.17-.19.71-.83.9-1.12.19-.29.38-.24.64-.14.26.1 1.67.79 1.95.93.29.14.48.21.55.33.07.12.07.69-.17 1.37Z"/></svg>`;
      document.body.appendChild(waBtn);
    }
    waBtn.href = waHref;
    waBtn.hidden = false;
  } else if (waBtn) {
    waBtn.hidden = true;
  }
}

export function ingestPublicConfig(data) {
  if (!data || typeof data !== 'object') return;
  if (data.store) SITE_SETTINGS.store = { ...SITE_SETTINGS.store, ...data.store };
  if (data.theme) SITE_SETTINGS.theme = { ...SITE_SETTINGS.theme, ...data.theme };
  if (data.contact) SITE_SETTINGS.contact = { ...SITE_SETTINGS.contact, ...data.contact };
  if (data.mercadopago) SITE_SETTINGS.mercadopago = { ...SITE_SETTINGS.mercadopago, ...data.mercadopago };
  if (data.tryon) SITE_SETTINGS.tryon = { ...SITE_SETTINGS.tryon, ...data.tryon };
  if (data.analytics) SITE_SETTINGS.analytics = { ...SITE_SETTINGS.analytics, ...data.analytics };
  if (data.commerce) {
    SITE_SETTINGS.commerce = {
      ...SITE_SETTINGS.commerce,
      ...data.commerce,
      bankInfo: { ...SITE_SETTINGS.commerce.bankInfo, ...(data.commerce.bankInfo || {}) },
      enabledMethods: { ...SITE_SETTINGS.commerce.enabledMethods, ...(data.commerce.enabledMethods || {}) },
    };
  }

  // Sincronizar STORE_CONFIG de compatibilidad
  STORE_CONFIG.shippingCost = Number(SITE_SETTINGS.commerce.shippingCost ?? data.shippingCost ?? 250);
  STORE_CONFIG.freeShippingFrom = Number(SITE_SETTINGS.commerce.freeShippingFrom ?? data.freeShippingFrom ?? 4500);
  STORE_CONFIG.transferDiscountPct = Number(SITE_SETTINGS.commerce.transferDiscountPct ?? data.transferDiscountPct ?? 10);
  STORE_CONFIG.comboDiscountPct = Number(SITE_SETTINGS.commerce.comboDiscountPct ?? data.comboDiscountPct ?? 10);
  STORE_CONFIG.creditInstallments = SITE_SETTINGS.commerce.creditInstallments || { 1: 0, 3: 0, 6: 0.15 };
  STORE_CONFIG.bankInfo = SITE_SETTINGS.commerce.bankInfo;
  STORE_CONFIG.enabledMethods = SITE_SETTINGS.commerce.enabledMethods;

  const nextCoupons = {};
  for (const c of SITE_SETTINGS.commerce.coupons || []) {
    if (c && typeof c === 'object' && c.code) {
      const code = String(c.code).toUpperCase();
      nextCoupons[code] = { type: 'percent', value: Number(c.percent) || 0, label: `${c.percent}% OFF (${code})` };
    }
  }
  STORE_CONFIG.coupons = nextCoupons;

  applySiteSettings();
}

export async function syncServerConfig() {
  try {
    const res = await fetch('/api/config', { cache: 'no-store' });
    if (!res.ok) {
      applySiteSettings();
      return;
    }
    const data = await res.json();
    ingestPublicConfig(data);
  } catch {
    applySiteSettings();
  }
}
