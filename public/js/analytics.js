// Integración opcional y segura de Google Analytics 4 y Meta Pixel
// Solo carga scripts externos cuando el dueño configura un ID válido en el panel admin.
// Compatible con Content-Security-Policy estricta (sin inline <script>).
import { SITE_SETTINGS } from './config.js';

let loadedGa4Id = '';
let loadedPixelId = '';

function validGa4(id) {
  const s = String(id || '').trim().toUpperCase();
  return /^G-[A-Z0-9]{4,20}$/.test(s) ? s : '';
}

function validPixel(id) {
  const s = String(id || '').trim();
  return /^[0-9]{8,20}$/.test(s) ? s : '';
}

function ensureGa4(ga4Id) {
  if (!ga4Id || loadedGa4Id === ga4Id) return;
  loadedGa4Id = ga4Id;
  window.dataLayer = window.dataLayer || [];
  if (typeof window.gtag !== 'function') {
    window.gtag = function gtag() {
      window.dataLayer.push(arguments);
    };
  }
  window.gtag('js', new Date());
  window.gtag('config', ga4Id, { send_page_view: false, anonymize_ip: true });

  const s = document.createElement('script');
  s.async = true;
  s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(ga4Id)}`;
  document.head.appendChild(s);
}

function ensureMetaPixel(pixelId) {
  if (!pixelId || loadedPixelId === pixelId) return;
  loadedPixelId = pixelId;
  if (typeof window.fbq !== 'function') {
    const n = function fbq() {
      if (n.callMethod) n.callMethod.apply(n, arguments);
      else n.queue.push(arguments);
    };
    if (!window._fbq) window._fbq = n;
    n.push = n;
    n.loaded = true;
    n.version = '2.0';
    n.queue = [];
    window.fbq = n;
  }
  window.fbq('init', pixelId);
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(s);
}

export function syncAnalytics() {
  const cfg = SITE_SETTINGS.analytics || {};
  const ga4Id = validGa4(cfg.ga4Id);
  const pixelId = validPixel(cfg.metaPixelId);
  if (ga4Id) ensureGa4(ga4Id);
  if (pixelId) ensureMetaPixel(pixelId);
}

export function trackPageView(path = '/') {
  if (loadedGa4Id && typeof window.gtag === 'function') {
    window.gtag('event', 'page_view', { page_path: path });
  }
  if (loadedPixelId && typeof window.fbq === 'function') {
    window.fbq('track', 'PageView');
  }
}

export function trackViewItem(product) {
  if (!product) return;
  if (loadedGa4Id && typeof window.gtag === 'function') {
    window.gtag('event', 'view_item', {
      currency: 'UYU',
      value: Number(product.price) || 0,
      items: [{ item_id: product.id, item_name: product.name, item_brand: product.brand, item_category: product.category, price: Number(product.price) || 0 }],
    });
  }
  if (loadedPixelId && typeof window.fbq === 'function') {
    window.fbq('track', 'ViewContent', {
      content_ids: [product.id],
      content_name: product.name,
      content_type: 'product',
      value: Number(product.price) || 0,
      currency: 'UYU',
    });
  }
}

export function trackAddToCart(product, qty = 1) {
  if (!product) return;
  const val = (Number(product.price) || 0) * Math.max(1, Number(qty) || 1);
  if (loadedGa4Id && typeof window.gtag === 'function') {
    window.gtag('event', 'add_to_cart', {
      currency: 'UYU',
      value: val,
      items: [{ item_id: product.id, item_name: product.name, quantity: qty, price: Number(product.price) || 0 }],
    });
  }
  if (loadedPixelId && typeof window.fbq === 'function') {
    window.fbq('track', 'AddToCart', {
      content_ids: [product.id],
      content_name: product.name,
      content_type: 'product',
      value: val,
      currency: 'UYU',
    });
  }
}

export function trackPurchase(order) {
  if (!order) return;
  const total = Number(order.total) || 0;
  if (loadedGa4Id && typeof window.gtag === 'function') {
    window.gtag('event', 'purchase', {
      transaction_id: order.id,
      currency: 'UYU',
      value: total,
      shipping: Number(order.envio) || 0,
      items: (order.items || []).map((it) => ({
        item_id: it.id,
        item_name: it.name,
        quantity: Number(it.qty) || 1,
        price: Number(it.unitPrice) || 0,
      })),
    });
  }
  if (loadedPixelId && typeof window.fbq === 'function') {
    window.fbq('track', 'Purchase', {
      value: total,
      currency: 'UYU',
      content_ids: (order.items || []).map((it) => it.id),
      content_type: 'product',
    });
  }
}
