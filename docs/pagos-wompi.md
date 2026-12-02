# Pagos con Wompi

La membresía de la Escuela se paga con Wompi (Bancolombia), con un **pago único por periodo**: un mes o doce meses. No se guardan tarjetas y no hay renovación automática.

## Cómo funciona

1. En `/escuela/pago`, la persona acepta las condiciones y pulsa **Pagar con Wompi**.
2. El servidor (`api/pagos/checkout.js`) toma el precio del plan de su propia lista, crea una referencia `VAS-<PLAN>-…` y firma el pago con el secreto de integridad. El navegador nunca envía el valor ni ve los secretos.
3. La persona paga en el checkout de Wompi con tarjeta, PSE, Nequi o Botón Bancolombia.
4. Wompi la devuelve a `/escuela/resultado-pago?id=…`. Esa página consulta el estado real a Wompi a través de `api/pagos/transaccion.js` y solo activa la membresía si el pago está aprobado y el valor coincide con el del plan.
5. Wompi también avisa a `api/pagos/eventos.js`, que rechaza los eventos con firma inválida.

Sin claves configuradas, el sitio sigue mostrando el pago simulado de la demo.

## Qué falta para cobrar de verdad

- **Cuentas reales y base de datos.** Hoy la membresía aprobada queda activa solo en la sesión del navegador. El webhook (`eventos.js`) es el lugar donde se activará la membresía de la cuenta cuando exista la base de datos.
- **Términos y precios aprobados.** Los precios (49.000 y 490.000 COP) siguen siendo de muestra, y los términos de pago, cancelación y devoluciones necesitan revisión jurídica.
- **Recordatorio de vencimiento.** Como no hay renovación automática, hay que avisar por correo antes de que venza el periodo.

## Configuración

### 1. Cuenta de Wompi

Crea la cuenta del comercio en [comercios.wompi.co](https://comercios.wompi.co). En **Desarrolladores** están las llaves de pruebas (*sandbox*) y las de producción.

### 2. Variables de entorno en Vercel

En el proyecto `website-vasees`, ve a Settings → Environment Variables y agrega:

| Variable | Valor | Dónde |
|---|---|---|
| `WOMPI_PUBLIC_KEY` | Llave pública (`pub_test_…` en pruebas) | Preview y Production |
| `WOMPI_INTEGRITY_SECRET` | Secreto de integridad (`test_integrity_…`) | Preview y Production |
| `WOMPI_EVENTS_SECRET` | Secreto de eventos (`test_events_…`) | Preview y Production |
| `WOMPI_ALLOW_PRODUCTION` | `true`, **solo** cuando se quiera cobrar de verdad | Production |

Con llaves `pub_test_` todo corre en el sandbox de Wompi. Las llaves de producción se ignoran mientras `WOMPI_ALLOW_PRODUCTION` no sea `true`: es un seguro para no cobrar por accidente.

Después de agregarlas, vuelve a desplegar el proyecto.

### 3. URL de eventos en Wompi

En el panel de Wompi (Desarrolladores → URL de eventos) registra:

- Pruebas: `https://<dominio-de-preview>/api/pagos/eventos`
- Producción: `https://www.vasees.co/api/pagos/eventos` (cuando el dominio apunte a Vercel)

### 4. Probar en el sandbox

Wompi publica en su documentación las tarjetas y datos de prueba para simular pagos aprobados, rechazados y PSE. Con llaves de pruebas no se realiza ningún cobro.

## Pruebas automáticas

- `npm run test:wompi`: firmas, verificación de eventos, precios y respuestas de cada función, con Wompi simulado.
- `npm run smoke:payments`: recorrido en el navegador (checkout, ida a Wompi, retorno aprobado, rechazado, pendiente y con valor distinto), con Wompi simulado. Requiere `npm run build`.

## Desarrollo local

Crea `.env.local` (no se sube al repositorio) con las tres variables de pruebas. `npm run dev` y `npm run preview` sirven las funciones de `api/pagos` en local. Para que Wompi pueda llamar al webhook en local, hace falta un túnel público.
