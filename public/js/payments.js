// Validaciones cliente (replican las reglas del servidor server.py)
// Nunca almacenar ni loguear número completo ni CVV.

export function onlyDigits(str) {
  return String(str || '').replace(/\D/g, '');
}

export function luhnCheck(raw) {
  const digits = onlyDigits(raw);
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  const rev = digits.split('').reverse();
  for (let i = 0; i < rev.length; i++) {
    let n = parseInt(rev[i], 10);
    if (i % 2 === 1) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
  }
  return sum % 10 === 0;
}

export function detectCardBrand(raw) {
  const d = onlyDigits(raw);
  if (/^(527572|530570|518965|6042)/.test(d)) return 'OCA';
  if (/^589657/.test(d)) return 'Creditel';
  if (/^589562/.test(d)) return 'Líder';
  if (/^3[47]/.test(d)) return 'Amex';
  if (/^4/.test(d)) return 'Visa';
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)/.test(d)) return 'Mastercard';
  if (/^(50|5[6-9]|6\d)/.test(d)) return 'Maestro';
  return 'Tarjeta';
}

export function formatCardNumber(raw) {
  const d = onlyDigits(raw).slice(0, 19);
  const brand = detectCardBrand(d);
  if (brand === 'Amex') {
    const p1 = d.slice(0, 4);
    const p2 = d.slice(4, 10);
    const p3 = d.slice(10, 15);
    return [p1, p2, p3].filter(Boolean).join(' ');
  }
  return d.replace(/(.{4})/g, '$1 ').trim();
}

export function formatExpiry(raw) {
  const d = onlyDigits(raw).slice(0, 4);
  if (d.length <= 2) return d;
  return `${d.slice(0, 2)}/${d.slice(2)}`;
}

export function validateExpiry(exp) {
  const m = String(exp || '').trim().match(/^(\d{2})\s*\/\s*(\d{2}|\d{4})$/);
  if (!m) return { ok: false, error: 'Usá el formato MM/AA.' };
  const mm = parseInt(m[1], 10);
  let yy = parseInt(m[2], 10);
  if (yy < 100) yy += 2000;
  if (mm < 1 || mm > 12) return { ok: false, error: 'Mes inválido (01 a 12).' };
  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth() + 1;
  if (yy < curYear || (yy === curYear && mm < curMonth)) {
    return { ok: false, error: 'La tarjeta está vencida.' };
  }
  return { ok: true };
}

export function validateCard({ number, name, exp, cvv }) {
  const errs = {};
  const digits = onlyDigits(number);
  const brand = detectCardBrand(digits);
  if (!luhnCheck(digits)) {
    errs['payment.card.number'] = 'Número de tarjeta inválido.';
  }
  if (String(name || '').trim().length < 3) {
    errs['payment.card.name'] = 'Ingresá el titular como figura en la tarjeta.';
  }
  const expRes = validateExpiry(exp);
  if (!expRes.ok) {
    errs['payment.card.exp'] = expRes.error;
  }
  const cvvDigits = onlyDigits(cvv);
  const expectedLen = brand === 'Amex' ? 4 : 3;
  if (cvvDigits.length !== expectedLen) {
    errs['payment.card.cvv'] = `Ingresá ${expectedLen} dígitos.`;
  }
  return { ok: Object.keys(errs).length === 0, errors: errs, brand };
}

export function brandBadgeSvg(brand) {
  const b = (brand || '').toLowerCase();
  if (b === 'visa') {
    return `<span class="card-brand-pill brand-visa">VISA</span>`;
  }
  if (b === 'mastercard') {
    return `<span class="card-brand-pill brand-mc"><i class="mc-c1"></i><i class="mc-c2"></i>MC</span>`;
  }
  if (b === 'amex') {
    return `<span class="card-brand-pill brand-amex">AMEX</span>`;
  }
  if (b === 'oca') {
    return `<span class="card-brand-pill brand-oca">OCA</span>`;
  }
  if (b === 'creditel') {
    return `<span class="card-brand-pill brand-creditel">CREDITEL</span>`;
  }
  if (b === 'líder' || b === 'lider') {
    return `<span class="card-brand-pill brand-lider">LÍDER</span>`;
  }
  if (b === 'maestro') {
    return `<span class="card-brand-pill brand-maestro">MAESTRO</span>`;
  }
  return `<span class="card-brand-pill brand-generic">CARD</span>`;
}
