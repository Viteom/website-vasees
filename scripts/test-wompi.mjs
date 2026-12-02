// Server checks for the Wompi integration. No network: Wompi's API is replaced by a stub.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PLAN_PRICES, wompiConfig, integritySignature, checkoutUrl, verifyEvent, summarize, planFromReference } from '../api/_lib/wompi.js';
import { plans } from '../src/content/membership.ts';

let count = 0;
const ok = (condition, message) => { assert.ok(condition, message); count++; };
const sha = text => createHash('sha256').update(text).digest('hex');
const testEnv = { WOMPI_PUBLIC_KEY: 'pub_test_example', WOMPI_INTEGRITY_SECRET: 'test_integrity_example', WOMPI_EVENTS_SECRET: 'test_events_example' };

// Prices: the server's list must match the plans shown on the site.
ok(plans.every(plan => PLAN_PRICES[plan.id] === plan.price) && Object.keys(PLAN_PRICES).length === plans.length, 'Server prices match the membership plans');

// Configuration.
ok(wompiConfig({}) === null, 'Without keys the gateway stays off');
ok(wompiConfig({ WOMPI_PUBLIC_KEY: 'pub_test_x' }) === null, 'A public key alone is not enough');
const config = wompiConfig(testEnv);
ok(config?.sandbox === true && config.apiBase === 'https://sandbox.wompi.co/v1', 'Test keys use the Wompi sandbox');
ok(wompiConfig({ ...testEnv, WOMPI_PUBLIC_KEY: 'pub_prod_x' }) === null, 'Production keys need an explicit switch');
ok(wompiConfig({ ...testEnv, WOMPI_PUBLIC_KEY: 'pub_prod_x', WOMPI_ALLOW_PRODUCTION: 'true' })?.apiBase === 'https://production.wompi.co/v1', 'With the switch, production keys use the production API');

// Integrity signature and checkout URL.
ok(integritySignature('ref-1', 4900000, 'COP', 'secret') === sha('ref-14900000COPsecret'), 'Integrity signature is SHA-256 of reference, amount, currency and secret');
const checkout = checkoutUrl(config, { plan: 'anual', redirectUrl: 'https://example.test/escuela/resultado-pago', email: 'persona@example.test' });
const params = new URL(checkout.url).searchParams;
ok(checkout.url.startsWith('https://checkout.wompi.co/p/?'), 'Checkout uses Wompi Web Checkout');
ok(params.get('amount-in-cents') === '49000000' && params.get('currency') === 'COP' && params.get('public-key') === 'pub_test_example', 'Amount comes from the server price list');
ok(params.get('signature:integrity') === sha(`${params.get('reference')}49000000COPtest_integrity_example`), 'Checkout URL carries a valid integrity signature');
ok(!checkout.url.includes('test_integrity_example') && !checkout.url.includes('test_events_example'), 'Secrets never appear in the checkout URL');
ok(planFromReference(checkout.reference) === 'anual' && planFromReference('VAS-ANUAL-x') === null && planFromReference('OTRO-1') === null, 'References carry the plan and foreign references are ignored');

// Events: built the way Wompi documents its checksum.
const event = {
  event: 'transaction.updated',
  data: { transaction: { id: '1234-1610641025-49201', status: 'APPROVED', amount_in_cents: 4900000, reference: checkout.reference, currency: 'COP' } },
  signature: { properties: ['transaction.id', 'transaction.status', 'transaction.amount_in_cents'] },
  timestamp: 1530291411,
};
event.signature.checksum = sha(`1234-1610641025-49201APPROVED49000001530291411test_events_example`);
ok(verifyEvent(event, 'test_events_example'), 'A correctly signed event is accepted');
ok(verifyEvent({ ...event, signature: { ...event.signature, checksum: event.signature.checksum.toUpperCase() } }, 'test_events_example'), 'The checksum is compared case-insensitively');
ok(!verifyEvent({ ...event, data: { transaction: { ...event.data.transaction, status: 'DECLINED' } } }, 'test_events_example'), 'A tampered event is rejected');
ok(!verifyEvent(event, 'another_secret') && !verifyEvent(event, null) && !verifyEvent({ ...event, signature: undefined }, 'test_events_example'), 'Events without the right secret or signature are rejected');

// Transaction summary.
const approved = summarize({ id: 't1', status: 'APPROVED', reference: 'VAS-MENSUAL-abc-0123abcd', amount_in_cents: 4900000, currency: 'COP', payment_method_type: 'PSE', customer_email: 'persona@example.test' });
ok(approved.matches && approved.plan === 'mensual' && !('customer_email' in approved) && !JSON.stringify(approved).includes('@'), 'Summary confirms the price and drops personal data');
ok(!summarize({ status: 'APPROVED', reference: 'VAS-ANUAL-abc-0123abcd', amount_in_cents: 4900000, currency: 'COP' }).matches, 'A payment for less than the plan price does not match');

// Handlers, with process.env and fetch replaced.
const originalFetch = globalThis.fetch;
const withEnv = async (env, run) => {
  const saved = { ...process.env };
  for (const key of Object.keys(process.env)) if (key.startsWith('WOMPI_')) delete process.env[key];
  Object.assign(process.env, env);
  try { await run(); } finally { process.env = saved; globalThis.fetch = originalFetch; }
};
const { GET: configGet } = await import('../api/pagos/config.js');
const { POST: checkoutPost } = await import('../api/pagos/checkout.js');
const { GET: transactionGet } = await import('../api/pagos/transaccion.js');
const { POST: eventsPost } = await import('../api/pagos/eventos.js');
const post = (url, body) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) });

await withEnv({}, async () => {
  ok((await (await configGet()).json()).enabled === false, 'Config reports the gateway off without keys');
  ok((await checkoutPost(post('https://site.test/api/pagos/checkout', { plan: 'mensual' }))).status === 503, 'Checkout answers 503 without keys');
});
await withEnv(testEnv, async () => {
  const info = await (await configGet()).json();
  ok(info.enabled === true && info.sandbox === true && !JSON.stringify(info).includes('pub_test'), 'Config exposes no keys');
  const response = await checkoutPost(post('https://site.test/api/pagos/checkout', { plan: 'mensual', amount: 1 }));
  const body = await response.json();
  const url = new URL(body.url);
  ok(response.status === 200 && url.searchParams.get('amount-in-cents') === '4900000', 'An amount sent by the browser is ignored');
  ok(url.searchParams.get('redirect-url') === 'https://site.test/escuela/resultado-pago', 'Wompi returns to the result page on the same site');
  ok((await checkoutPost(post('https://site.test/api/pagos/checkout', { plan: 'vitalicio' }))).status === 400, 'Unknown plans are refused');
  ok((await checkoutPost(post('https://site.test/api/pagos/checkout', '{'))).status === 400, 'Malformed requests are refused');
  ok(!new URL((await (await checkoutPost(post('https://site.test/api/pagos/checkout', { plan: 'mensual', email: 'no-es-correo' }))).json()).url).searchParams.has('customer-data:email'), 'Invalid emails are not sent to Wompi');

  let requested = '';
  globalThis.fetch = async url => { requested = String(url); return Response.json({ data: { id: 't9', status: 'APPROVED', reference: 'VAS-ANUAL-abc-0123abcd', amount_in_cents: 49000000, currency: 'COP', payment_method_type: 'CARD', customer_email: 'persona@example.test' } }); };
  const tx = await (await transactionGet(new Request('https://site.test/api/pagos/transaccion?id=t9'))).json();
  ok(requested === 'https://sandbox.wompi.co/v1/transactions/t9', 'Transactions are read from the Wompi sandbox API');
  ok(tx.status === 'APPROVED' && tx.matches && tx.plan === 'anual' && tx.sandbox && !JSON.stringify(tx).includes('@'), 'The result page receives the verified status without personal data');
  ok((await transactionGet(new Request('https://site.test/api/pagos/transaccion?id=../../x'))).status === 400, 'Unsafe identifiers are refused before calling Wompi');
  globalThis.fetch = async () => Response.json({ data: { id: 't2', status: 'APPROVED', reference: 'pedido-de-otra-tienda', amount_in_cents: 100, currency: 'COP' } });
  ok((await transactionGet(new Request('https://site.test/api/pagos/transaccion?id=t2'))).status === 404, 'Transactions that are not Vasees memberships are not reported');
  globalThis.fetch = async () => new Response('not found', { status: 404 });
  ok((await transactionGet(new Request('https://site.test/api/pagos/transaccion?id=nada'))).status === 404, 'Unknown transactions answer 404');
  globalThis.fetch = async () => { throw new Error('offline'); };
  ok((await transactionGet(new Request('https://site.test/api/pagos/transaccion?id=t3'))).status === 502, 'A Wompi outage answers 502');

  const logs = [];
  const originalInfo = console.info;
  console.info = (...args) => logs.push(args.join(' '));
  try {
    const signed = { ...event, data: { transaction: { ...event.data.transaction, customer_email: 'persona@example.test' } } };
    ok((await eventsPost(post('https://site.test/api/pagos/eventos', signed))).status === 200, 'Signed events are accepted');
    ok(logs.length === 1 && !logs[0].includes('@'), 'Event logs leave out personal data');
    ok((await eventsPost(post('https://site.test/api/pagos/eventos', { ...event, timestamp: 1 }))).status === 401, 'Events with a wrong checksum are rejected');
  } finally { console.info = originalInfo; }
});

console.log(`${count} Wompi server checks passed.`);
