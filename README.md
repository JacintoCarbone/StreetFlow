# StreetFlow Uruguay — Tienda Web Local + Panel Admin + Mercado Pago

Tienda web de indumentaria urbana adaptada a **Uruguay** (`$U` / `UYU`, `es-UY`), con catálogo filtrable, **modelos humanos 3D reales** (Hombre y Mujer) en Three.js, carrito persistente, **Mercado Pago Uruguay (Checkout Pro real + Webhook + modo demo)** y un **Panel de Administración (`#/admin`)** donde el dueño puede cambiar **todo desde la web sin tocar código**.

## Cómo iniciar

1. **Doble clic** en `iniciar.bat` (detecta Python 3 o el Python de Blender y abre `http://localhost:8080`).
2. **Manual desde terminal:**
   ```powershell
   & "C:\Program Files\Blender Foundation\Blender 5.1\5.1\python\bin\python.exe" server.py 8080
   ```

## Panel de Administración (`http://localhost:8080/#/admin`)

También hay un enlace discreto **`⚙ Panel Admin`** al final del footer. La primera vez que entrás te pide **crear tu contraseña de dueño** (se guarda con hash PBKDF2-HMAC-SHA256 en `data/secrets.json`).

Desde el panel podés manejar todo:
- **Pedidos:** ver pedidos guardados en SQLite (`data/store.db`), totales aprobados, detalle y cambiar estado (`pendiente`, `aprobado`, `enviado`, `entregado`, `cancelado`).
- **Tienda y colores:** cambiar **nombre**, subtítulo, textos del inicio, cinta marquee, subir **logo propio**, elegir una de 5 paletas listas o personalizar los **5 colores en vivo**.
- **Contacto y envíos:** teléfono, **WhatsApp** (activa botón flotante + botón "Enviar comprobante por WhatsApp" en cada pedido), email, Instagram, dirección, horarios, costo de envío (`$U`), mínimo para envío gratis, % OFF transferencia, **datos bancarios** (BROU/Itaú/Santander/Prex) y **cupones de descuento**.
- **Mercado Pago Uruguay:** pegar tu `Access Token`, elegir **Pruebas (Sandbox)** o **Producción (Cobros Reales)**, probar la conexión en un clic, configurar URL pública HTTPS / Webhook Secret, y encender/apagar qué medios de pago se muestran en el checkout.
- **Ropa / Catálogo:** **agregar prendas nuevas** (con subida de fotos por color y estampa PNG opcional para el modelo 3D), editar, eliminar y actualizar **precios masivos por categoría**.
- **Seguridad:** cambiar tu contraseña.

## Cómo activar cobros reales con Mercado Pago Uruguay

1. Creá tu cuenta en **Mercado Pago Uruguay** y vinculá tu cuenta bancaria para retirar el dinero.
2. Entrá a `https://www.mercadopago.com.uy/developers` → creá una aplicación → **Checkout Pro**.
3. Copiá el **Access Token** (`APP_USR-...`) de *Credenciales de prueba* (para probar) o *Credenciales de producción* (para cobrar de verdad).
4. En tu web abrí **`#/admin` → Mercado Pago**, pegalo, guardá y tocá **"Probar conexión"**.
5. *(Para recibir clientes desde internet)* Subí la app a un hosting con HTTPS (ej: Render, Railway o VPS), configurá tu **URL pública HTTPS** en `#/admin → Mercado Pago` para que se activen automáticamente `auto_return` y el **Webhook** (`/api/webhooks/mercadopago`). También podés pasar los secretos por variables de entorno `MP_ACCESS_TOKEN` y `MP_WEBHOOK_SECRET`.

> Mientras no cargues un `Access Token`, la tienda sigue funcionando en **modo demo** con las tarjetas de prueba:
> - Aprobada: `4111 1111 1111 1111` (venc. futuro `12/28`, CVV `123`)
> - Sin fondos (402): `4000 0000 0000 0002`
> - Vencida (402): `4111 1111 1111 0069`

## Modelos humanos 3D y regeneración del catálogo

- Modelos reales (`public/models/model_male.glb` y `model_female.glb`, generados con Blender 5.1 + MPFB2 MakeHuman CC0):
  ```powershell
  & "C:\Program Files\Blender Foundation\Blender 5.1\blender.exe" --background --python tools\build_human_models.py
  ```
- Regenerar catálogo desde `BLACK MARKET.pdf`:
  ```powershell
  $py = "C:\Program Files\Blender Foundation\Blender 5.1\5.1\python\bin\python.exe"
  & $py tools\extract_catalog.py
  & $py tools\make_contact_sheets.py
  & $py tools\build_products.py
  ```
- Nota: las fotos del catálogo inicial conservan la marca de agua `"BLACK MARKET"` del PDF fuente y usan precios de referencia en `$U` editables desde `#/admin` o `tools/pricing.json`.
