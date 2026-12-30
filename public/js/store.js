// Estado global de StreetFlow: catálogo, carrito y pedidos locales
import { STORE_CONFIG } from './config.js';
import { trackAddToCart } from './analytics.js';

const CART_KEY = 'sf_cart';
const ORDERS_KEY = 'sf_orders';
const COUPON_KEY = 'sf_coupon';

const listeners = new Set();

function emit() {
  for (const fn of listeners) {
    try { fn(state); } catch (e) { console.error(e); }
  }
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignorar errores de cuota
  }
}

export const state = {
  products: [],
  productMap: new Map(),
  loaded: false,
  cart: loadJson(CART_KEY, []),
  coupon: loadJson(COUPON_KEY, null),
  orderIds: loadJson(ORDERS_KEY, []),
};

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function mapProducts(list) {
  return list.map((p) => ({
    ...p,
    _search: normalizeText([p.name, p.brand, p.design, p.category, p.description, ...(p.colors || []).map((c) => c.name)].join(' ')),
  }));
}

export async function loadProducts(force = false) {
  if (state.loaded && !force) return state.products;
  try {
    const res = await fetch('/api/products', { cache: force ? 'no-store' : 'no-cache' });
    const data = res.ok ? await res.json() : await (await fetch('./data/products.json')).json();
    const list = Array.isArray(data) ? data : (data.products || []);
    state.products = mapProducts(list);
    state.productMap = new Map(state.products.map((p) => [p.id, p]));
    state.loaded = true;
    // Limpiar ítems huérfanos si el catálogo cambió
    state.cart = state.cart.filter((it) => state.productMap.has(it.id));
    saveJson(CART_KEY, state.cart);
    emit();
    return state.products;
  } catch (e) {
    console.error('Error cargando productos:', e);
    state.products = [];
    state.loaded = true;
    emit();
    return [];
  }
}

export async function reloadProducts() {
  return loadProducts(true);
}

export function getProduct(id) {
  return state.productMap.get(id) || null;
}

export function cartCount() {
  return state.cart.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
}

export function addToCart({ id, color, colorHex, size, qty = 1 }) {
  const prod = getProduct(id);
  if (!prod) return false;
  const chosenSize = size || (prod.sizes?.[0] ?? 'Único');
  const chosenColor = color || (prod.colors?.[0]?.name ?? 'Negro');
  const chosenHex = colorHex || (prod.colors?.find((c) => c.name === chosenColor)?.hex ?? '#111111');
  const addQty = Math.max(1, Math.min(10, Number(qty) || 1));

  const stockMap = prod.stock && typeof prod.stock === 'object' ? prod.stock : null;
  const maxForSize = stockMap && Object.prototype.hasOwnProperty.call(stockMap, chosenSize)
    ? Math.max(0, Number(stockMap[chosenSize]) || 0)
    : 10;
  if (maxForSize <= 0) return false;
  const cap = Math.min(10, maxForSize);

  const existing = state.cart.find(
    (it) => it.id === id && it.size === chosenSize && it.color === chosenColor
  );
  if (existing) {
    existing.qty = Math.min(cap, existing.qty + addQty);
  } else {
    state.cart.push({
      id,
      color: chosenColor,
      colorHex: chosenHex,
      size: chosenSize,
      qty: Math.min(cap, addQty),
    });
  }
  saveJson(CART_KEY, state.cart);
  emit();
  trackAddToCart(prod, addQty);
  return true;
}

export function updateCartQty(index, qty) {
  if (!state.cart[index]) return;
  const n = Number(qty) || 0;
  if (n <= 0) {
    state.cart.splice(index, 1);
  } else {
    const it = state.cart[index];
    const prod = getProduct(it.id);
    const stockMap = prod?.stock && typeof prod.stock === 'object' ? prod.stock : null;
    const maxForSize = stockMap && Object.prototype.hasOwnProperty.call(stockMap, it.size)
      ? Math.max(1, Number(stockMap[it.size]) || 1)
      : 10;
    it.qty = Math.min(10, maxForSize, n);
  }
  saveJson(CART_KEY, state.cart);
  emit();
}

export function removeFromCart(index) {
  if (!state.cart[index]) return;
  state.cart.splice(index, 1);
  saveJson(CART_KEY, state.cart);
  emit();
}

export function clearCart() {
  state.cart = [];
  state.coupon = null;
  saveJson(CART_KEY, state.cart);
  saveJson(COUPON_KEY, null);
  emit();
}

export function applyCoupon(code) {
  const clean = String(code || '').trim().toUpperCase();
  if (!clean) {
    state.coupon = null;
    saveJson(COUPON_KEY, null);
    emit();
    return { ok: true, cleared: true };
  }
  const info = STORE_CONFIG.coupons[clean];
  if (!info) {
    const hint = Object.keys(STORE_CONFIG.coupons || {})[0];
    return { ok: false, error: hint ? `Cupón inválido. Probá con ${hint}.` : 'Cupón inválido o inactivo.' };
  }
  state.coupon = clean;
  saveJson(COUPON_KEY, clean);
  emit();
  return { ok: true, code: clean, info };
}

export function getCartDetailed() {
  const items = [];
  let subtotal = 0;
  for (let i = 0; i < state.cart.length; i++) {
    const raw = state.cart[i];
    const prod = getProduct(raw.id);
    if (!prod) continue;
    const lineTotal = (Number(prod.price) || 0) * (Number(raw.qty) || 1);
    subtotal += lineTotal;
    items.push({
      index: i,
      ...raw,
      product: prod,
      unitPrice: Number(prod.price) || 0,
      lineTotal,
    });
  }
  const comboPct = Number(STORE_CONFIG.comboDiscountPct || 0);
  let comboDiscount = 0;
  if (comboPct > 0 && items.length >= 2) {
    const byDesign = new Map();
    for (const it of items) {
      const did = String(it.product.designId || '').trim();
      if (!did) continue;
      if (!byDesign.has(did)) byDesign.set(did, new Set());
      byDesign.get(did).add(it.id);
    }
    const comboDesigns = new Set([...byDesign.entries()].filter(([, s]) => s.size >= 2).map(([d]) => d));
    if (comboDesigns.size > 0) {
      const comboBase = items
        .filter((it) => comboDesigns.has(String(it.product.designId || '').trim()))
        .reduce((acc, it) => acc + it.lineTotal, 0);
      comboDiscount = Math.round((comboBase * comboPct) / 100);
    }
  }

  const couponInfo = state.coupon ? STORE_CONFIG.coupons[state.coupon] : null;
  const couponDiscount = couponInfo ? Math.round((Math.max(0, subtotal - comboDiscount) * couponInfo.value) / 100) : 0;
  const freeShippingRemaining = Math.max(0, STORE_CONFIG.freeShippingFrom - subtotal);
  const freeShippingProgress = Math.min(100, Math.round((subtotal / Math.max(1, STORE_CONFIG.freeShippingFrom)) * 100));
  return {
    items,
    subtotal,
    comboPct,
    comboDiscount,
    coupon: state.coupon,
    couponInfo,
    couponDiscount,
    freeShippingRemaining,
    freeShippingProgress,
    shippingIfDelivery: subtotal >= STORE_CONFIG.freeShippingFrom ? 0 : STORE_CONFIG.shippingCost,
  };
}

function normalizeOrderEntry(entry) {
  if (!entry) return null;
  if (typeof entry === 'string') return { id: entry, token: '' };
  if (typeof entry === 'object' && entry.id) return { id: String(entry.id), token: String(entry.token || '') };
  return null;
}

export function getOrderEntries() {
  return (state.orderIds || []).map(normalizeOrderEntry).filter(Boolean);
}

export function saveOrderId(id, token = '') {
  if (!id) return;
  const existing = getOrderEntries();
  const prev = existing.find((x) => x.id === id);
  const tok = String(token || prev?.token || '');
  const next = [{ id, token: tok }, ...existing.filter((x) => x.id !== id)].slice(0, 20);
  state.orderIds = next;
  saveJson(ORDERS_KEY, next);
  emit();
}

export function getOrderToken(id) {
  const found = getOrderEntries().find((x) => x.id === id);
  return found?.token || '';
}

export function getOrderIds() {
  return getOrderEntries().map((x) => x.id);
}
