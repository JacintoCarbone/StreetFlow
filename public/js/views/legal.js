// Páginas de Ayuda (FAQ) y Legales para Uruguay:
// #/ayuda, #/legales/cambios, #/legales/privacidad, #/legales/terminos
import { SITE_SETTINGS, STORE_CONFIG, formatPrice, getStoreName, whatsappUrl } from '../config.js';
import { esc, icon } from '../ui.js';

const LEGAL_TABS = [
  { key: 'ayuda', href: '#/ayuda', label: 'Preguntas frecuentes' },
  { key: 'cambios', href: '#/legales/cambios', label: 'Cambios y devoluciones' },
  { key: 'privacidad', href: '#/legales/privacidad', label: 'Privacidad' },
  { key: 'terminos', href: '#/legales/terminos', label: 'Términos y condiciones' },
];

export function renderLegalPage(app, section = 'ayuda') {
  const storeName = getStoreName();
  const c = SITE_SETTINGS.contact || {};
  const showroom = c.showroomName || 'Showroom Montevideo';
  const address = c.address || 'Montevideo, Uruguay';
  const hours = c.hours || 'Lunes a Sábado';
  const email = c.email || 'contacto@tienda.com.uy';
  const phone = c.phone || '';
  const waHref = whatsappUrl(`Hola ${storeName}, tengo una consulta.`);

  const shipCost = formatPrice(STORE_CONFIG.shippingCost ?? 250);
  const freeFrom = formatPrice(STORE_CONFIG.freeShippingFrom ?? 4500);
  const transferPct = Number(STORE_CONFIG.transferDiscountPct || 0);
  const comboPct = Number(STORE_CONFIG.comboDiscountPct || 0);

  let eyebrow = 'CENTRO DE AYUDA';
  let title = 'Preguntas frecuentes';
  let subtitle = `Todo lo que necesitás saber sobre envíos, pagos, talles y cambios en ${storeName}.`;
  let bodyHtml = '';

  if (section === 'ayuda') {
    const faqs = [
      {
        q: '¿Hacen envíos a todo Uruguay y cuánto demoran?',
        a: `Sí, despachamos a todo el país por DAC y cadetería en Montevideo. El costo de envío estándar es de ${shipCost} y tenés envío gratis en compras desde ${freeFrom}. En Montevideo suele llegar en 24 a 48 hs hábiles; al Interior entre 48 y 72 hs hábiles desde la acreditación del pago.`,
      },
      {
        q: '¿Puedo retirar mi pedido sin costo?',
        a: `Sí. Podés elegir "Retiro en local" en el checkout sin cargo y pasar por ${showroom} (${address}) en el horario de ${hours}, presentando tu número de pedido.`,
      },
      {
        q: '¿Qué medios de pago aceptan?',
        a: `Aceptamos Mercado Pago (tarjetas de débito, crédito Visa, Mastercard, OCA, Creditel y Líder en cuotas, dinero en cuenta), transferencia bancaria${transferPct > 0 ? ` con ${transferPct}% OFF` : ''}, Abitab / Redpagos y efectivo al retirar en el local.`,
      },
      {
        q: '¿Cómo funciona el descuento por conjunto?',
        a: comboPct > 0
          ? `Al combinar 2 o más prendas distintas del mismo diseño (por ejemplo remera + buzo o jogger), se aplica automáticamente un ${comboPct}% OFF adicional sobre esas prendas en el carrito y el checkout.`
          : 'Podés combinar distintas prendas del mismo diseño desde el constructor de conjunto en la ficha de cada producto.',
      },
      {
        q: '¿Cómo elijo mi talle correctamente?',
        a: 'En la ficha de cada prenda tenés la "Guía de talles" en centímetros y el botón "Calcular mi talle", que te recomienda el talle ideal según tu altura, peso y preferencia de calce (ajustado, regular u oversize).',
      },
      {
        q: '¿Qué pasa con mi foto si uso el Probador Virtual con IA?',
        a: 'Tu foto se utiliza únicamente para generar la vista previa en el momento, se eliminan sus metadatos técnicos (EXIF/ubicación) antes de procesarla por conexión cifrada HTTPS y no queda guardada en nuestros servidores.',
      },
      {
        q: '¿Puedo cambiar el talle si no me quedó bien?',
        a: 'Sí, tenés hasta 30 días corridos para realizar cambios de talle o prenda siempre que el artículo esté sin uso y en perfecto estado. También rige el derecho de retracto legal de 5 días hábiles para compras online en Uruguay.',
      },
    ];
    bodyHtml = `
      <div class="legal-faq-list">
        ${faqs.map((f, i) => `
          <details class="legal-faq-item" ${i === 0 ? 'open' : ''}>
            <summary>${esc(f.q)}</summary>
            <p>${esc(f.a)}</p>
          </details>
        `).join('')}
      </div>
    `;
  } else if (section === 'cambios') {
    eyebrow = 'COMPRA PROTEGIDA · URUGUAY';
    title = 'Política de cambios y devoluciones';
    subtitle = 'Queremos que el fit te quede perfecto. Comprás tranquilo con cambios simples y respaldo legal en Uruguay.';
    bodyHtml = `
      <div class="legal-prose">
        <h3>1. Cambios de talle o prenda (30 días)</h3>
        <p>Tenés hasta <strong>30 días corridos</strong> desde la recepción o retiro de tu compra para solicitar un cambio de talle o de modelo, sujeto a disponibilidad de stock.</p>
        <ul>
          <li>La prenda debe encontrarse <strong>sin uso, sin lavar, sin olores</strong> y con sus etiquetas originales en buen estado.</li>
          <li>Presentando el número de pedido podés realizar el cambio sin costo en <strong>${esc(showroom)}</strong> (${esc(address)}).</li>
          <li>Si estás en el Interior o preferís envío por agencia (DAC), coordinamos el cambio por WhatsApp o correo; el costo de los envíos corre por cuenta del cliente salvo falla de fábrica o error de despacho nuestro.</li>
        </ul>

        <h3>2. Derecho de retracto (Ley N° 17.250 — Uruguay)</h3>
        <p>De acuerdo con el artículo 16 de la <strong>Ley de Relaciones de Consumo N° 17.250</strong>, en compras realizadas a distancia (online) tenés derecho a rescindir la compra dentro de los <strong>5 días hábiles</strong> contados desde la entrega del producto, sin necesidad de expresar causa, devolviendo la prenda sin uso y en su empaque original.</p>
        <p>Una vez recibida y verificada la mercadería, realizamos el reintegro del importe por el mismo medio de pago utilizado en la compra.</p>

        <h3>3. Fallas de origen o error en el pedido</h3>
        <p>Si recibiste una prenda con defecto de confección o un talle/color distinto al solicitado, contactanos dentro de las <strong>72 horas</strong> de recibido con fotos del producto. Nos hacemos cargo del 100% de los costos de retiro y reenvío.</p>

        <h3>4. ¿Cómo gestionar un cambio o devolución?</h3>
        <p>Escribinos indicando tu número de pedido (<code>SF-XXXXXX</code>) y el talle o prenda deseada a <strong>${esc(email)}</strong>${phone ? ` o por WhatsApp al <strong>${esc(phone)}</strong>` : ''}.</p>
      </div>
    `;
  } else if (section === 'privacidad') {
    eyebrow = 'LEY N° 18.331 · URUGUAY';
    title = 'Política de privacidad';
    subtitle = `Cómo cuidamos tus datos personales y tus fotos cuando comprás o navegás en ${storeName}.`;
    bodyHtml = `
      <div class="legal-prose">
        <h3>1. Datos que recopilamos</h3>
        <p>Recopilamos únicamente los datos estrictamente necesarios para procesar, entregar y dar soporte a tu compra: nombre completo, Cédula de Identidad (para despacho por agencia o facturación), correo electrónico, teléfono y dirección de entrega.</p>

        <h3>2. Datos de pago y tarjetas</h3>
        <p><strong>${esc(storeName)} nunca almacena números completos de tarjeta ni códigos de seguridad (CVV).</strong> Los pagos electrónicos reales se procesan a través de la plataforma oficial de Mercado Pago bajo conexión cifrada HTTPS/TLS.</p>

        <h3>3. Fotografías del Probador Virtual con IA</h3>
        <p>Cuando utilizás de forma voluntaria la función <em>"Probátelo con IA"</em>:</p>
        <ul>
          <li>Tu fotografía se redimensiona y se <strong>eliminan sus metadatos EXIF/ubicación GPS</strong> antes de enviarse por conexión cifrada HTTPS al proveedor de procesamiento de imagen.</li>
          <li>La foto se utiliza únicamente para generar tu vista previa y <strong>no se guarda en la base de datos ni en el servidor de ${esc(storeName)}</strong>.</li>
        </ul>

        <h3>4. Uso de la información y terceros</h3>
        <p>No vendemos ni cedemos tus datos personales a terceros con fines comerciales. Solo compartimos los datos indispensables con empresas de logística (por ejemplo DAC o cadetería) para concretar la entrega y con las pasarelas de pago cuando elegís abonar online.</p>

        <h3>5. Derechos del titular (Ley N° 18.331)</h3>
        <p>Conforme a la Ley de Protección de Datos Personales de Uruguay (N° 18.331), podés solicitar en cualquier momento el acceso, rectificación, actualización o eliminación de tus datos escribiendo a <strong>${esc(email)}</strong>.</p>
      </div>
    `;
  } else {
    eyebrow = 'CONDICIONES DE USO';
    title = 'Términos y condiciones';
    subtitle = `Reglas generales aplicables al uso del sitio y las compras realizadas en ${storeName}.`;
    bodyHtml = `
      <div class="legal-prose">
        <h3>1. Moneda y precios</h3>
        <p>Todos los precios publicados en <strong>${esc(storeName)}</strong> están expresados en <strong>Pesos Uruguayos ($U / UYU)</strong> e incluyen impuestos vigentes. Los precios y promociones pueden actualizarse sin previo aviso, respetándose siempre el valor vigente al momento de confirmar el pedido.</p>

        <h3>2. Stock y confirmación de pedidos</h3>
        <p>La confirmación del pedido queda sujeta a la validación del pago y la disponibilidad real de stock. En caso de faltante excepcional posterior a la compra, nos comunicaremos de inmediato para ofrecerte el cambio por otra prenda o la devolución total del dinero.</p>

        <h3>3. Pagos pendientes</h3>
        <p>Los pedidos abonados por transferencia bancaria o redes de cobranza (Abitab / Redpagos) permanecen reservados durante <strong>48 horas hábiles</strong> hasta recibir el comprobante o la acreditación del pago.</p>

        <h3>4. Despachos y retiros</h3>
        <p>Los envíos a todo Uruguay se coordinan a la dirección indicada por el cliente. Es responsabilidad del comprador verificar que los datos de entrega y teléfono de contacto sean correctos para evitar demoras de la agencia.</p>

        <h3>5. Atención al cliente y jurisdicción</h3>
        <p>Por cualquier consulta podés comunicarte a <strong>${esc(email)}</strong>${phone ? ` o al <strong>${esc(phone)}</strong>` : ''} (${esc(hours)}). Estas condiciones se rigen por las leyes de la República Oriental del Uruguay.</p>
      </div>
    `;
  }

  app.innerHTML = `
    <section class="section page-section legal-page">
      <nav class="breadcrumbs" aria-label="Ruta">
        <a href="#/">Inicio</a> / <span>${esc(title)}</span>
      </nav>

      <div class="legal-tabs" role="navigation" aria-label="Secciones de ayuda y legales">
        ${LEGAL_TABS.map((t) => `
          <a href="${t.href}" class="legal-tab ${t.key === section ? 'active' : ''}">${esc(t.label)}</a>
        `).join('')}
      </div>

      <div class="legal-card">
        <span class="eyebrow">${esc(eyebrow)}</span>
        <h1 class="page-title">${esc(title)}</h1>
        <p class="muted legal-sub">${esc(subtitle)}</p>
        ${bodyHtml}

        <div class="legal-contact-strip">
          <div>
            <strong>¿Te quedó alguna duda?</strong>
            <p class="muted small" style="margin:4px 0 0">Escribinos a ${esc(email)} · ${esc(hours)}</p>
          </div>
          <div class="admin-inline-actions">
            ${waHref ? `<a href="${esc(waHref)}" target="_blank" rel="noopener" class="btn btn-wa btn-sm">${icon('message', 15)} Hablar por WhatsApp</a>` : ''}
            <a href="#/catalogo" class="btn btn-outline btn-sm">Volver al catálogo</a>
          </div>
        </div>
      </div>
    </section>
  `;

  return null;
}
