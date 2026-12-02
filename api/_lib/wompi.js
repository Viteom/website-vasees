// Wompi (Bancolombia) for one-off membership payments: one payment per period, no stored cards.
// Server-only: the integrity and events secrets never reach the browser.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Prices in COP. Must match src/content/membership.ts (scripts/test-wompi.mjs checks it). */
export const PLAN_PRICES = { mensual: 49000, anual: 490000 };
export const CURRENCY = 'COP';
const CHECKOUT_URL = 'https://checkout.wompi.co/p/';

/**
 * Reads the keys from the environment. Returns null while the gateway is not configured,
 * so the site keeps the simulated checkout. Production keys also need WOMPI_ALLOW_PRODUCTION=true,
 * an explicit switch to start charging real money.
 */
export function wompiConfig(env = process.env) {
  const publicKey = env.WOMPI_PUBLIC_KEY?.trim();
  const integritySecret = env.WOMPI_INTEGRITY_SECRET?.trim();
  if (!publicKey || !integritySecret) return null;
  const sandbox = publicKey.startsWith('pub_test_');
  if (!sandbox && env.WOMPI_ALLOW_PRODUCTION !== 'true') return null;
  return {
    publicKey,
    integritySecret,
    eventsSecret: env.WOMPI_EVENTS_SECRET?.trim() || null,
    sandbox,
    apiBase: sandbox ? 'https://sandbox.wompi.co/v1' : 'https://production.wompi.co/v1',
  };
}

export const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');

/** Wompi's integrity signature: SHA-256 of reference + amount in cents + currency + integrity secret. */
export const integritySignature = (reference, amountInCents, currency, secret) =>
  sha256(`${reference}${amountInCents}${currency}${secret}`);

export const isPlan = plan => typeof plan === 'string' && Object.hasOwn(PLAN_PRICES, plan);

/** The plan travels inside the reference, so a returning payment can be checked against its price. */
export const newReference = plan => `VAS-${plan.toUpperCase()}-${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
export function planFromReference(reference) {
  const match = /^VAS-(MENSUAL|ANUAL)-[a-z0-9]+-[a-f0-9]{8}$/.exec(reference ?? '');
  return match ? match[1].toLowerCase() : null;
}

/** Builds the Web Checkout URL. The amount always comes from the server's price list. */
export function checkoutUrl(config, { plan, redirectUrl, email }) {
  const amountInCents = PLAN_PRICES[plan] * 100;
  const reference = newReference(plan);
  const params = new URLSearchParams({
    'public-key': config.publicKey,
    currency: CURRENCY,
    'amount-in-cents': String(amountInCents),
    reference,
    'signature:integrity': integritySignature(reference, amountInCents, CURRENCY, config.integritySecret),
    'redirect-url': redirectUrl,
  });
  if (email) params.set('customer-data:email', email);
  return { url: `${CHECKOUT_URL}?${params}`, reference, amountInCents };
}

/**
 * Verifies a Wompi event: SHA-256 of the values named in signature.properties (read from event.data),
 * then the timestamp, then the events secret, compared in constant time with signature.checksum.
 */
export function verifyEvent(event, eventsSecret) {
  const signature = event?.signature;
  if (!eventsSecret || !signature || !Array.isArray(signature.properties) || typeof signature.checksum !== 'string') return false;
  const values = signature.properties.map(property => String(property).split('.').reduce((value, key) => value?.[key], event.data));
  if (values.some(value => value === undefined || value === null) || event.timestamp === undefined) return false;
  const expected = Buffer.from(sha256(values.join('') + event.timestamp + eventsSecret));
  const received = Buffer.from(signature.checksum.toLowerCase());
  return expected.length === received.length && timingSafeEqual(expected, received);
}

/** What the site needs from a transaction, without the payer's personal data. */
export function summarize(transaction) {
  const plan = planFromReference(transaction?.reference);
  return {
    id: transaction?.id,
    status: transaction?.status,
    reference: transaction?.reference,
    plan,
    amountInCents: transaction?.amount_in_cents,
    currency: transaction?.currency,
    paymentMethod: transaction?.payment_method_type ?? null,
    // Approve access only when the reference is ours and the amount is the plan's price.
    matches: Boolean(plan) && transaction?.currency === CURRENCY && transaction?.amount_in_cents === PLAN_PRICES[plan] * 100,
  };
}

export const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export const notConfigured = () => json({ error: 'La pasarela de pagos todavía no está configurada.' }, 503);
