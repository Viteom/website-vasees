import { wompiConfig, checkoutUrl, isPlan, json, notConfigured } from '../_lib/wompi.js';

const validEmail = value => typeof value === 'string' && value.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

/** Signs a payment for a plan and returns the Wompi Web Checkout URL. The browser only sends the plan. */
export async function POST(request) {
  const config = wompiConfig();
  if (!config) return notConfigured();
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Solicitud no válida.' }, 400); }
  if (!isPlan(body?.plan)) return json({ error: 'Plan no válido.' }, 400);
  const redirectUrl = new URL('/escuela/resultado-pago', request.url).href;
  const { url, reference } = checkoutUrl(config, { plan: body.plan, redirectUrl, email: validEmail(body.email) ? body.email : undefined });
  return json({ url, reference, sandbox: config.sandbox });
}
