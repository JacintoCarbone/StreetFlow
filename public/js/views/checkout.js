// Vista Checkout en 3 pasos: Datos+Envío -> Pago (tarjeta con flip 3D) -> Revisión y confirmar
import { SITE_SETTINGS, STORE_CONFIG, UY_DEPARTMENTS, formatPrice } from '../config.js';
import {
  brandBadgeSvg,
  detectCardBrand,
  formatCardNumber,
  formatExpiry,
  onlyDigits,
  validateCard,
} from '../payments.js';
import { clearCart, getCartDetailed, saveOrderId } from '../store.js';
import { esc, icon, toast } from '../ui.js';

export function renderCheckout(app) {
  const cart = getCartDetailed();
  if (cart.items.length === 0) {
    app.innerHTML = `
      <section class="section page-section">
        <div class="empty-state">
          <div class="empty-icon">${icon('bag', 38)}</div>
          <h2>Tu carrito está vacío</h2>
          <p class="muted">Agregá al menos una prenda antes de pasar por caja.</p>
          <a href="#/catalogo" class="btn btn-primary btn-lg">Ver catálogo</a>
        </div>
      </section>`;
    return null;
  }

  let step = 1;
  let submitting = false;
  let cardFlipped = false;
  let apiError = '';
  let fieldErrors = {};

  const mpCfg = SITE_SETTINGS.mercadopago || {};
  const enabled = STORE_CONFIG.enabledMethods || {};
  const contact = SITE_SETTINGS.contact || {};

  function getAvailableMethods(shipMethod) {
    const list = [];
    if (enabled.mercadopago !== false) {
      list.push({
        id: 'mercadopago',
        label: mpCfg.configured ? 'Mercado Pago (Tarjetas, OCA, Abitab)' : 'Mercado Pago (demo)',
      });
    }
    if (enabled.debitoDemo !== false) list.push({ id: 'debito', label: 'Tarjeta de débito (demo)' });
    if (enabled.creditoDemo !== false) list.push({ id: 'credito', label: 'Tarjeta de crédito / OCA (demo)' });
    if (enabled.transferencia !== false) list.push({ id: 'transferencia', label: `Transferencia (−${STORE_CONFIG.transferDiscountPct}%)` });
    if (enabled.abitab !== false) list.push({ id: 'abitab', label: 'Abitab / Redpagos' });
    if (enabled.efectivo !== false && shipMethod === 'retiro') list.push({ id: 'efectivo', label: 'Efectivo en local' });
    if (list.length === 0) list.push({ id: 'transferencia', label: 'Transferencia' });
    return list;
  }

  const initMethods = getAvailableMethods('envio');
  const defaultMethod = mpCfg.configured && enabled.mercadopago !== false
    ? 'mercadopago'
    : (initMethods[0]?.id || 'transferencia');

  const formState = {
    customer: { nombre: '', email: '', telefono: '', ci: '' },
    shipping: { metodo: 'envio', direccion: '', ciudad: '', departamento: 'Montevideo', cp: '' },
    payment: {
      metodo: defaultMethod,
      cuotas: 1,
      card: { number: '', name: '', exp: '', cvv: '' },
    },
  };

  function calcTotals() {
    const subtotal = cart.subtotal;
    const comboDisc = cart.comboDiscount || 0;
    const couponDisc = cart.couponDiscount;
    const afterPromos = Math.max(0, subtotal - comboDisc - couponDisc);
    const transferDisc = formState.payment.metodo === 'transferencia'
      ? Math.round((afterPromos * STORE_CONFIG.transferDiscountPct) / 100)
      : 0;
    const discount = comboDisc + couponDisc + transferDisc;
    const shippingCost = formState.shipping.metodo === 'envio'
      ? (subtotal >= STORE_CONFIG.freeShippingFrom ? 0 : STORE_CONFIG.shippingCost)
      : 0;
    const rate = formState.payment.metodo === 'credito'
      ? (STORE_CONFIG.creditInstallments[formState.payment.cuotas] || 0)
      : 0;
    const surcharge = rate > 0 ? Math.round((subtotal - discount + shippingCost) * rate) : 0;
    const total = Math.max(0, subtotal - discount + shippingCost + surcharge);
    return { subtotal, comboDisc, couponDisc, transferDisc, discount, shippingCost, surcharge, total };
  }

  function errHtml(key) {
    return fieldErrors[key] ? `<div class="field-error">${esc(fieldErrors[key])}</div>` : '';
  }

  function renderCardPreview() {
    const digits = onlyDigits(formState.payment.card.number);
    const brand = detectCardBrand(digits);
    const displayNum = formatCardNumber(digits).padEnd(19, '•').replace(/ /g, ' ');
    const prettyNum = digits ? formatCardNumber(digits) : '•••• •••• •••• ••••';
    const holder = (formState.payment.card.name || 'NOMBRE TITULAR').toUpperCase();
    const exp = formState.payment.card.exp || 'MM/AA';
    const cvv = formState.payment.card.cvv ? '•'.repeat(formState.payment.card.cvv.length) : '•••';
    void displayNum;
    return `
      <div class="card-3d-scene">
        <div class="card-3d ${cardFlipped ? 'flipped' : ''} ${formState.payment.metodo === 'credito' ? 'is-credit' : 'is-debit'}" id="card-3d">
          <div class="card-face card-front">
            <div class="card-top-row">
              <span class="card-type-label">${formState.payment.metodo === 'credito' ? 'CRÉDITO' : 'DÉBITO'}</span>
              <span id="card-brand-badge">${brandBadgeSvg(brand)}</span>
            </div>
            <div class="card-chip"></div>
            <div class="card-number-display" id="card-num-disp">${esc(prettyNum)}</div>
            <div class="card-bottom-row">
              <div>
                <div class="card-mini-label">Titular</div>
                <div class="card-holder-display" id="card-name-disp">${esc(holder)}</div>
              </div>
              <div>
                <div class="card-mini-label">Vence</div>
                <div class="card-exp-display" id="card-exp-disp">${esc(exp)}</div>
              </div>
            </div>
          </div>
          <div class="card-face card-back">
            <div class="card-magstripe"></div>
            <div class="card-cvv-area">
              <span class="card-mini-label">CVV</span>
              <div class="card-cvv-box" id="card-cvv-disp">${esc(cvv)}</div>
            </div>
            <div class="card-back-note">StreetFlow · Entorno Demo</div>
          </div>
        </div>
      </div>`;
  }

  function renderSummary() {
    const t = calcTotals();
    return `
      <aside class="summary-card sticky-summary">
        <h3>Tu compra (${cart.items.reduce((a, x) => a + x.qty, 0)})</h3>
        <div class="checkout-mini-list">
          ${cart.items.map((it) => `
            <div class="checkout-mini-row">
              <img src="${esc(it.product.editorialThumb || it.product.thumb)}" alt="" />
              <div class="flex-1">
                <div class="line-clamp-1">${esc(it.product.name)}</div>
                <div class="muted xs">${esc(it.color)} · ${esc(it.size)} · ×${it.qty}</div>
              </div>
              <strong>${formatPrice(it.lineTotal)}</strong>
            </div>
          `).join('')}
        </div>
        <div class="summary-lines">
          <div class="summary-line"><span>Subtotal</span><span>${formatPrice(t.subtotal)}</span></div>
          ${t.comboDisc > 0 ? `<div class="summary-line discount"><span>Combo Conjunto (−${cart.comboPct}%)</span><span>−${formatPrice(t.comboDisc)}</span></div>` : ''}
          ${t.couponDisc > 0 ? `<div class="summary-line discount"><span>Cupón ${esc(cart.coupon)}</span><span>−${formatPrice(t.couponDisc)}</span></div>` : ''}
          ${t.transferDisc > 0 ? `<div class="summary-line discount"><span>Transferencia (−${STORE_CONFIG.transferDiscountPct}%)</span><span>−${formatPrice(t.transferDisc)}</span></div>` : ''}
          <div class="summary-line"><span>Envío</span><span>${t.shippingCost === 0 ? 'GRATIS' : formatPrice(t.shippingCost)}</span></div>
          ${t.surcharge > 0 ? `<div class="summary-line"><span>Interés cuotas</span><span>+${formatPrice(t.surcharge)}</span></div>` : ''}
          <div class="summary-line total"><span>Total</span><strong>${formatPrice(t.total)}</strong></div>
        </div>
      </aside>
    `;
  }

  function render() {
    const t = calcTotals();
    const isCard = formState.payment.metodo === 'debito' || formState.payment.metodo === 'credito';
    const cardDigits = onlyDigits(formState.payment.card.number);
    const brand = detectCardBrand(cardDigits);

    let stepContent = '';
    if (step === 1) {
      stepContent = `
        <div class="checkout-panel">
          <h2>1. Tus datos y entrega</h2>
          <div class="form-grid-2">
            <label class="field">Nombre y apellido *
              <input type="text" data-bind="customer.nombre" value="${esc(formState.customer.nombre)}" placeholder="Ej: Lucía Gómez" />
              ${errHtml('customer.nombre')}
            </label>
            <label class="field">Cédula de Identidad (CI) *
              <input type="text" data-bind="customer.ci" value="${esc(formState.customer.ci)}" placeholder="Ej: 4.123.456-7" inputmode="numeric" />
              ${errHtml('customer.ci')}
            </label>
            <label class="field">Email *
              <input type="email" data-bind="customer.email" value="${esc(formState.customer.email)}" placeholder="tu@mail.com" />
              ${errHtml('customer.email')}
            </label>
            <label class="field">Teléfono *
              <input type="tel" data-bind="customer.telefono" value="${esc(formState.customer.telefono)}" placeholder="Ej: 099 123 456" />
              ${errHtml('customer.telefono')}
            </label>
          </div>

          <h3>¿Cómo recibís tu compra?</h3>
          <div class="radio-cards">
            <label class="radio-card ${formState.shipping.metodo === 'envio' ? 'active' : ''}">
              <input type="radio" name="shipMethod" value="envio" ${formState.shipping.metodo === 'envio' ? 'checked' : ''} />
              <div>
                <strong class="inline-icon-label">${icon('truck', 16)} Envío a domicilio / DAC</strong>
                <span class="muted small">${cart.subtotal >= STORE_CONFIG.freeShippingFrom ? 'GRATIS' : formatPrice(STORE_CONFIG.shippingCost)}</span>
              </div>
            </label>
            <label class="radio-card ${formState.shipping.metodo === 'retiro' ? 'active' : ''}">
              <input type="radio" name="shipMethod" value="retiro" ${formState.shipping.metodo === 'retiro' ? 'checked' : ''} />
              <div>
                <strong class="inline-icon-label">${icon('store', 16)} Retiro en local</strong>
                <span class="muted small">GRATIS · ${esc(contact.showroomName || 'Showroom Montevideo')}</span>
              </div>
            </label>
          </div>

          ${formState.shipping.metodo === 'envio' ? `
          <div class="form-grid-2">
            <label class="field span-2">Dirección *
              <input type="text" data-bind="shipping.direccion" value="${esc(formState.shipping.direccion)}" placeholder="Calle, número de puerta, apto" />
              ${errHtml('shipping.direccion')}
            </label>
            <label class="field">Ciudad / Barrio *
              <input type="text" data-bind="shipping.ciudad" value="${esc(formState.shipping.ciudad)}" placeholder="Ej: Montevideo / Pocitos" />
              ${errHtml('shipping.ciudad')}
            </label>
            <label class="field">Departamento *
              <select data-bind="shipping.departamento" class="sf-select">
                ${UY_DEPARTMENTS.map((d) => `<option value="${esc(d)}" ${formState.shipping.departamento === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}
              </select>
              ${errHtml('shipping.departamento')}
            </label>
            <label class="field">Código postal *
              <input type="text" data-bind="shipping.cp" value="${esc(formState.shipping.cp)}" placeholder="Ej: 11100" />
              ${errHtml('shipping.cp')}
            </label>
          </div>` : `
          <div class="info-box">Retirás en <strong>${esc(contact.showroomName || 'Showroom Montevideo')}</strong> — ${esc(contact.address || 'Montevideo')}. ${esc(contact.hours || '')}</div>`}

          <div class="checkout-nav">
            <a href="#/carrito" class="btn btn-ghost">← Volver al carrito</a>
            <button type="button" class="btn btn-primary btn-lg" id="btn-step1-next">Continuar a pago →</button>
          </div>
        </div>
      `;
    } else if (step === 2) {
      const baseForInst = Math.max(0, t.subtotal - t.discount + t.shippingCost);
      const installmentOpts = Object.entries(STORE_CONFIG.creditInstallments || { 1: 0, 3: 0, 6: 0.15 })
        .map(([n, rate]) => [Number(n), Number(rate) || 0])
        .filter(([n]) => n >= 1)
        .sort((a, b) => a[0] - b[0]);

      stepContent = `
        <div class="checkout-panel">
          <h2>2. Elegí cómo pagar</h2>
          <div class="pay-method-tabs">
            ${getAvailableMethods(formState.shipping.metodo).map((m) => `
              <button type="button" class="pay-tab ${formState.payment.metodo === m.id ? 'active' : ''}" data-pay-method="${m.id}">${m.label}</button>
            `).join('')}
          </div>

          ${isCard ? `
            <div class="card-checkout-grid">
              ${renderCardPreview()}
              <div class="card-form">
                <label class="field">Número de tarjeta *
                  <input type="text" id="card-number" value="${esc(formatCardNumber(formState.payment.card.number))}" placeholder="4111 1111 1111 1111" inputmode="numeric" maxlength="23" autocomplete="off" />
                  ${errHtml('payment.card.number')}
                </label>
                <label class="field">Nombre en la tarjeta *
                  <input type="text" id="card-name" value="${esc(formState.payment.card.name)}" placeholder="Como figura en el plástico" autocomplete="off" />
                  ${errHtml('payment.card.name')}
                </label>
                <div class="form-grid-2">
                  <label class="field">Vencimiento (MM/AA) *
                    <input type="text" id="card-exp" value="${esc(formState.payment.card.exp)}" placeholder="12/28" inputmode="numeric" maxlength="5" autocomplete="off" />
                    ${errHtml('payment.card.exp')}
                  </label>
                  <label class="field">CVV (${brand === 'Amex' ? 4 : 3} dígitos) *
                    <input type="password" id="card-cvv" value="${esc(formState.payment.card.cvv)}" placeholder="${brand === 'Amex' ? '1234' : '123'}" inputmode="numeric" maxlength="${brand === 'Amex' ? 4 : 3}" autocomplete="off" />
                    ${errHtml('payment.card.cvv')}
                  </label>
                </div>
                ${formState.payment.metodo === 'credito' ? `
                <label class="field">Cuotas
                  <select id="card-cuotas" class="sf-select">
                    ${installmentOpts.map(([n, rate]) => {
                      const totalWithRate = Math.round(baseForInst * (1 + rate));
                      const perMonth = Math.round(totalWithRate / n);
                      const label = rate > 0
                        ? `${n} cuotas de ${formatPrice(perMonth)} (+${Math.round(rate * 100)}%)`
                        : `${n} cuota${n > 1 ? 's' : ''} sin interés de ${formatPrice(perMonth)}`;
                      return `<option value="${n}" ${Number(formState.payment.cuotas) === n ? 'selected' : ''}>${esc(label)}</option>`;
                    }).join('')}
                  </select>
                </label>` : ''}
                <div class="demo-hint-box">
                  <strong>Tarjetas de prueba (demo):</strong>
                  <div>Aprobada: <code>4111 1111 1111 1111</code></div>
                  <div>Sin fondos: <code>4000 0000 0000 0002</code></div>
                  <div>Vencida: <code>4111 1111 1111 0069</code></div>
                </div>
              </div>
            </div>
          ` : ''}

          ${formState.payment.metodo === 'mercadopago' ? `
            <div class="info-box mp-box">
              <h4>Mercado Pago Uruguay ${mpCfg.configured ? (mpCfg.mode === 'production' ? '· Cobro Real' : '· Modo Pruebas (Sandbox)') : '· Modo Demo'}</h4>
              ${mpCfg.configured
                ? `<p>Al confirmar tu compra te vamos a redirigir de forma segura a <strong>Mercado Pago</strong> para abonar con débito, crédito (Visa, Master, OCA, Creditel, Líder), cuotas, dinero en cuenta, Abitab o Redpagos.</p>`
                : `<p>Todavía no cargaste tu Access Token de Mercado Pago, por eso funciona en modo demo. Podés activarlo cuando quieras desde el <a href="#/admin" class="link-btn">Panel Admin → Mercado Pago</a>.</p>`}
            </div>` : ''}

          ${formState.payment.metodo === 'transferencia' ? `
            <div class="info-box">
              <h4>Transferencia bancaria (−${STORE_CONFIG.transferDiscountPct}% OFF)</h4>
              <p>Tu pedido queda en estado <strong>pendiente</strong> hasta acreditar la transferencia. Te mostramos estos datos también en el comprobante:</p>
              <div class="bank-grid">
                <div><span>Banco</span><strong>${esc(STORE_CONFIG.bankInfo.banco)}</strong></div>
                <div><span>Tipo de cuenta</span><strong>${esc(STORE_CONFIG.bankInfo.tipoCuenta)}</strong></div>
                <div><span>N.º de cuenta</span><strong class="mono">${esc(STORE_CONFIG.bankInfo.cuenta)}</strong></div>
                <div><span>Titular</span><strong>${esc(STORE_CONFIG.bankInfo.titular)}</strong></div>
              </div>
            </div>` : ''}

          ${formState.payment.metodo === 'abitab' ? `
            <div class="info-box">
              <h4>Redes de cobranza · Abitab / Redpagos</h4>
              <p>Al confirmar la compra te generamos un <strong>código de cobranza</strong> para abonar en efectivo en cualquier local Abitab o Redpagos de Uruguay.</p>
            </div>` : ''}

          ${formState.payment.metodo === 'efectivo' ? `
            <div class="info-box">
              <h4>Efectivo al retirar</h4>
              <p>Pagás en pesos uruguayos ($U) directamente en <strong>${esc(contact.showroomName || 'el local')}</strong> (${esc(contact.address || 'Montevideo')}) al retirar tu pedido.</p>
            </div>` : ''}

          <div class="checkout-nav">
            <button type="button" class="btn btn-ghost" id="btn-step2-prev">← Volver</button>
            <button type="button" class="btn btn-primary btn-lg" id="btn-step2-next">Revisar pedido →</button>
          </div>
        </div>
      `;
    } else {
      const maskedLast4 = cardDigits.slice(-4);
      stepContent = `
        <div class="checkout-panel">
          <h2>3. Revisión y confirmación</h2>
          ${apiError ? `<div class="alert-error" role="alert">${esc(apiError)}</div>` : ''}
          <div class="review-blocks">
            <div class="review-block">
              <h4>Cliente</h4>
              <p>${esc(formState.customer.nombre)} · CI ${esc(formState.customer.ci)}</p>
              <p class="muted small">${esc(formState.customer.email)} · ${esc(formState.customer.telefono)}</p>
            </div>
            <div class="review-block">
              <h4>Entrega</h4>
              <p>${formState.shipping.metodo === 'envio'
                ? `Envío a ${esc(formState.shipping.direccion)}, ${esc(formState.shipping.ciudad)}, ${esc(formState.shipping.departamento)} (CP ${esc(formState.shipping.cp)})`
                : `Retiro en ${esc(contact.showroomName || 'Showroom Montevideo')} — ${esc(contact.address || 'Montevideo')}`}</p>
            </div>
            <div class="review-block">
              <h4>Medio de pago</h4>
              <p>${esc(formState.payment.metodo.toUpperCase())} ${isCard ? `· ${esc(brand)} terminada en ${esc(maskedLast4)}` : ''} ${formState.payment.metodo === 'credito' && formState.payment.cuotas > 1 ? `· ${formState.payment.cuotas} cuotas` : ''}</p>
            </div>
          </div>

          <div class="checkout-nav">
            <button type="button" class="btn btn-ghost" id="btn-step3-prev" ${submitting ? 'disabled' : ''}>← Cambiar pago</button>
            <button type="button" class="btn btn-primary btn-lg" id="btn-confirm-order" ${submitting ? 'disabled' : ''}>
              ${submitting ? 'Procesando…' : `Confirmar compra · ${formatPrice(t.total)}`}
            </button>
          </div>
        </div>
      `;
    }

    app.innerHTML = `
      <section class="section page-section checkout-page">
        <div class="demo-banner ${mpCfg.configured && mpCfg.mode === 'production' ? 'is-live' : ''}" role="note">
          ${mpCfg.configured && mpCfg.mode === 'production'
            ? `<strong>Pago seguro:</strong> Mercado Pago Uruguay activo para cobros reales.`
            : mpCfg.configured
              ? `<strong>Mercado Pago Sandbox:</strong> entorno de pruebas activo (no se cobra dinero real).`
              : `<strong>Modo demo:</strong> no se cobra dinero real. Activá cobros reales desde <a href="#/admin" class="link-btn">Panel Admin → Mercado Pago</a>.`}
        </div>

        <div class="stepper" aria-label="Pasos del checkout">
          <div class="step-item ${step >= 1 ? 'active' : ''} ${step > 1 ? 'done' : ''}"><span>1</span>Datos y envío</div>
          <div class="step-line"></div>
          <div class="step-item ${step >= 2 ? 'active' : ''} ${step > 2 ? 'done' : ''}"><span>2</span>Pago</div>
          <div class="step-line"></div>
          <div class="step-item ${step >= 3 ? 'active' : ''}"><span>3</span>Confirmar</div>
        </div>

        <div class="checkout-grid">
          <div class="checkout-main">${stepContent}</div>
          ${renderSummary()}
        </div>
      </section>
    `;

    bindEvents();
  }

  function bindEvents() {
    // Inputs paso 1 (input + select)
    app.querySelectorAll('[data-bind]').forEach((inp) => {
      const evt = inp.tagName === 'SELECT' ? 'change' : 'input';
      inp.addEventListener(evt, () => {
        const [grp, key] = inp.dataset.bind.split('.');
        formState[grp][key] = inp.value;
      });
    });

    app.querySelectorAll('input[name="shipMethod"]').forEach((r) => {
      r.addEventListener('change', () => {
        formState.shipping.metodo = r.value;
        if (formState.shipping.metodo === 'envio' && formState.payment.metodo === 'efectivo') {
          formState.payment.metodo = getAvailableMethods('envio')[0]?.id || 'transferencia';
        }
        render();
      });
    });

    app.querySelector('#btn-step1-next')?.addEventListener('click', () => {
      fieldErrors = {};
      if (formState.customer.nombre.trim().length < 3) fieldErrors['customer.nombre'] = 'Ingresá tu nombre completo.';
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(formState.customer.email.trim())) fieldErrors['customer.email'] = 'Email inválido.';
      if (onlyDigits(formState.customer.telefono).length < 8) fieldErrors['customer.telefono'] = 'Teléfono inválido.';
      const ci = onlyDigits(formState.customer.ci);
      if (ci.length < 7 || ci.length > 8) fieldErrors['customer.ci'] = 'CI inválida (7 u 8 dígitos).';
      if (formState.shipping.metodo === 'envio') {
        if (formState.shipping.direccion.trim().length < 4) fieldErrors['shipping.direccion'] = 'Ingresá tu dirección.';
        if (formState.shipping.ciudad.trim().length < 2) fieldErrors['shipping.ciudad'] = 'Ingresá tu ciudad o barrio.';
        if (formState.shipping.departamento.trim().length < 2) fieldErrors['shipping.departamento'] = 'Elegí tu departamento.';
        if (formState.shipping.cp.trim().length < 4) fieldErrors['shipping.cp'] = 'Ingresá tu código postal.';
      }
      if (Object.keys(fieldErrors).length > 0) {
        render();
        toast('Revisá los campos marcados en rojo', 'error');
        return;
      }
      step = 2;
      render();
    });

    // Paso 2: tabs método
    app.querySelectorAll('[data-pay-method]').forEach((btn) => {
      btn.addEventListener('click', () => {
        formState.payment.metodo = btn.dataset.payMethod;
        if (formState.payment.metodo !== 'credito') formState.payment.cuotas = 1;
        fieldErrors = {};
        apiError = '';
        render();
      });
    });

    // Tarjeta: actualización en vivo sin re-renderizar toda la vista
    const card3d = app.querySelector('#card-3d');
    const numDisp = app.querySelector('#card-num-disp');
    const nameDisp = app.querySelector('#card-name-disp');
    const expDisp = app.querySelector('#card-exp-disp');
    const cvvDisp = app.querySelector('#card-cvv-disp');
    const badgeDisp = app.querySelector('#card-brand-badge');

    app.querySelector('#card-number')?.addEventListener('input', (e) => {
      const formatted = formatCardNumber(e.target.value);
      e.target.value = formatted;
      formState.payment.card.number = formatted;
      if (numDisp) numDisp.textContent = formatted || '•••• •••• •••• ••••';
      if (badgeDisp) badgeDisp.innerHTML = brandBadgeSvg(detectCardBrand(formatted));
    });
    app.querySelector('#card-name')?.addEventListener('input', (e) => {
      formState.payment.card.name = e.target.value;
      if (nameDisp) nameDisp.textContent = (e.target.value || 'NOMBRE TITULAR').toUpperCase();
    });
    app.querySelector('#card-exp')?.addEventListener('input', (e) => {
      const formatted = formatExpiry(e.target.value);
      e.target.value = formatted;
      formState.payment.card.exp = formatted;
      if (expDisp) expDisp.textContent = formatted || 'MM/AA';
    });
    const cvvInput = app.querySelector('#card-cvv');
    cvvInput?.addEventListener('focus', () => {
      cardFlipped = true;
      card3d?.classList.add('flipped');
    });
    cvvInput?.addEventListener('blur', () => {
      cardFlipped = false;
      card3d?.classList.remove('flipped');
    });
    cvvInput?.addEventListener('input', (e) => {
      const digits = onlyDigits(e.target.value).slice(0, 4);
      e.target.value = digits;
      formState.payment.card.cvv = digits;
      if (cvvDisp) cvvDisp.textContent = digits ? '•'.repeat(digits.length) : '•••';
    });

    app.querySelector('#card-cuotas')?.addEventListener('change', (e) => {
      formState.payment.cuotas = Number(e.target.value) || 1;
      render();
    });

    app.querySelector('#btn-step2-prev')?.addEventListener('click', () => { step = 1; render(); });
    app.querySelector('#btn-step2-next')?.addEventListener('click', () => {
      fieldErrors = {};
      if (formState.payment.metodo === 'debito' || formState.payment.metodo === 'credito') {
        const res = validateCard(formState.payment.card);
        if (!res.ok) {
          fieldErrors = res.errors;
          render();
          toast('Revisá los datos de la tarjeta', 'error');
          return;
        }
      }
      apiError = '';
      step = 3;
      render();
    });

    app.querySelector('#btn-step3-prev')?.addEventListener('click', () => { step = 2; render(); });

    app.querySelector('#btn-confirm-order')?.addEventListener('click', submitOrder);
  }

  async function submitOrder() {
    if (submitting) return;
    submitting = true;
    apiError = '';
    render();

    // Si es Mercado Pago DEMO (sin token), mostrar pantalla simulada ~1.5s
    if (formState.payment.metodo === 'mercadopago' && !mpCfg.configured) {
      const ov = document.createElement('div');
      ov.className = 'mp-redirect-overlay';
      ov.innerHTML = `<div class="mp-redirect-card"><div class="loader-ring"></div><h3>Redirigiendo a Mercado Pago…</h3><p class="muted">Aprobando transacción simulada</p></div>`;
      document.body.appendChild(ov);
      await new Promise((r) => setTimeout(r, 1500));
      ov.remove();
    }

    const payload = {
      customer: formState.customer,
      shipping: formState.shipping,
      items: cart.items.map((it) => ({
        id: it.id,
        color: it.color,
        size: it.size,
        qty: it.qty,
      })),
      payment: {
        metodo: formState.payment.metodo,
        cuotas: formState.payment.metodo === 'credito' ? Number(formState.payment.cuotas) : 1,
        ...(formState.payment.metodo === 'debito' || formState.payment.metodo === 'credito'
          ? { card: { ...formState.payment.card } }
          : {}),
      },
      coupon: cart.coupon || '',
    };

    try {
      const res = await fetch('/api/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.ok && data.ok && data.order) {
        const tok = data.orderToken || '';
        saveOrderId(data.order.id, tok);
        clearCart();
        if (data.redirectUrl) {
          toast('Redirigiendo a Mercado Pago…', 'info');
          window.location.href = data.redirectUrl;
          return;
        }
        const tokQs = tok ? `?t=${encodeURIComponent(tok)}` : '';
        window.location.hash = `#/pedido/${encodeURIComponent(data.order.id)}${tokQs}`;
        return;
      }
      if (res.status === 402) {
        apiError = data.motivo || 'El pago fue rechazado. Probá con otra tarjeta.';
        toast(apiError, 'error');
      } else if (data.errores) {
        fieldErrors = data.errores;
        const firstErr = Object.values(data.errores)[0];
        apiError = typeof firstErr === 'string' ? firstErr : 'Revisá los datos del pedido.';
        const keys = Object.keys(data.errores);
        if (keys.some((k) => k.startsWith('customer') || k.startsWith('shipping'))) step = 1;
        else if (keys.some((k) => k.startsWith('payment'))) step = 2;
      } else {
        apiError = data.error || 'No se pudo procesar el pedido.';
      }
    } catch {
      apiError = 'Error de conexión con el servidor. Intentá nuevamente.';
    } finally {
      submitting = false;
      render();
    }
  }

  render();
  return null;
}
