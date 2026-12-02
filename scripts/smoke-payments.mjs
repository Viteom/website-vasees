// Browser checks for the Wompi checkout and return page. Runs the production build with test keys;
// Wompi itself is never contacted: its checkout page and the transaction lookup are stubbed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const port = 5178;
const base = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
  stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, WOMPI_PUBLIC_KEY: 'pub_test_smoke', WOMPI_INTEGRITY_SECRET: 'test_integrity_smoke', WOMPI_EVENTS_SECRET: 'test_events_smoke' },
});
let logs = '', checks = 0, browser;
server.stdout.on('data', data => logs += data.toString());
server.stderr.on('data', data => logs += data.toString());
const ok = (value, message) => { assert.ok(value, message); checks++; };

async function audit(page, name) {
  await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' });
  const results = await page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] } }));
  ok(results.violations.length === 0, `${name}: no accessibility violations (${results.violations.map(v => v.id).join(', ')})`);
}
// The demo student starts with an active membership: cancel it and let the period end, as a member would.
async function lapse(page) {
  if (await page.getByRole('button', { name: 'Elegir plan anual' }).count()) return;
  await page.getByRole('button', { name: 'Cancelar la renovación' }).click();
  await page.getByRole('button', { name: 'Confirmar cancelación' }).click();
  await page.getByRole('button', { name: 'Simular fin del periodo' }).click();
}
const goInApp = (page, path) => page.evaluate(target => { history.pushState({}, '', target); dispatchEvent(new PopStateEvent('popstate')); }, path);
const transaction = (overrides = {}) => ({ id: 't-1', status: 'APPROVED', reference: 'VAS-ANUAL-abc-0123abcd', plan: 'anual', amountInCents: 49000000, paymentMethod: 'CARD', matches: true, sandbox: true, ...overrides });

try {
  for (let i = 0; i < 100 && !/Local/.test(logs); i++) {
    if (server.exitCode !== null) throw new Error(logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  ok(/Local/.test(logs), 'Production preview starts with test keys');
  await mkdir('.qa', { recursive: true });
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  // 1. Checkout sends the student to Wompi with a server-signed URL.
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let wompiUrl = null;
  await context.route('https://checkout.wompi.co/**', route => { wompiUrl = new URL(route.request().url()); return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Wompi (stub)</title><h1>Wompi</h1>' }); });
  await page.goto(`${base}/escuela/ingresar`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Vista estudiante' }).click();
  await page.locator('.vp-sidebar').waitFor();
  await goInApp(page, '/escuela/membresia');
  await lapse(page);
  await page.getByRole('button', { name: 'Elegir plan anual' }).click();
  await page.getByRole('heading', { name: 'Paga con Wompi.' }).waitFor();
  ok(await page.getByText('Modo de pruebas', { exact: true }).isVisible(), 'Checkout shows that Wompi runs in test mode');
  ok(await page.getByText(/Pago único por doce meses\. No se renueva solo/).isVisible(), 'The summary says it is a one-off payment without automatic renewal');
  const payButton = page.getByRole('button', { name: /Pagar .* con Wompi/ });
  ok(await payButton.isDisabled(), 'Paying needs the consent checkbox');
  await audit(page, 'Wompi checkout');
  await page.getByLabel(/Entiendo que es un pago único por doce meses/).check();
  await Promise.all([page.waitForURL(/checkout\.wompi\.co/), payButton.click()]);
  ok(wompiUrl?.searchParams.get('amount-in-cents') === '49000000' && wompiUrl.searchParams.get('currency') === 'COP', 'Wompi receives the annual price in cents');
  ok(/^[a-f0-9]{64}$/.test(wompiUrl.searchParams.get('signature:integrity') ?? ''), 'Wompi receives an integrity signature');
  ok(wompiUrl.searchParams.get('public-key') === 'pub_test_smoke' && !wompiUrl.href.includes('test_integrity_smoke'), 'Only the public key travels to the browser');
  ok(wompiUrl.searchParams.get('redirect-url') === `${base}/escuela/resultado-pago`, 'Wompi returns to the result page');
  const reference = wompiUrl.searchParams.get('reference');

  // 2. Approved: the return page verifies through the server and restores the demo session.
  await context.route('**/api/pagos/transaccion?**', route => route.fulfill({ json: transaction({ reference }) }));
  await page.goto(`${base}/escuela/resultado-pago?id=t-1&env=test`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Tu membresía está activa.' }).waitFor();
  ok(await page.getByText('Pago de prueba', { exact: true }).isVisible() && await page.getByText(reference).isVisible(), 'Approved payments show the test badge and the reference');
  ok(await page.locator('.vp-payment-receipt').innerText().then(text => text.includes('Plan anual') && text.includes('Tarjeta')), 'The receipt names the plan and the payment method');
  await audit(page, 'Approved payment');
  await page.screenshot({ path: '.qa/payment-approved.png', fullPage: true });
  await page.getByRole('button', { name: 'Explorar cursos' }).click();
  await page.waitForURL(/\/escuela\/explorar$/);
  ok(await page.locator('.vp-sidebar').isVisible(), 'The demo session comes back after the round trip to Wompi');
  await goInApp(page, '/escuela/pagos');
  ok(await page.getByText(reference).isVisible() && await page.getByText('Aprobado', { exact: true }).first().isVisible(), 'The payment history records the Wompi reference as approved');
  await goInApp(page, '/escuela/membresia');
  ok(await page.getByText('Activa', { exact: true }).first().isVisible(), 'The membership is active');
  await page.goto(`${base}/escuela/resultado-pago?id=t-1&env=test`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: 'Tu membresía está activa.' }).waitFor();
  ok(await page.getByRole('button', { name: 'Ingresar a la Escuela' }).isVisible(), 'Reloading the result page does not apply the payment twice or invent a session');
  await context.close();

  // 3. Other outcomes, starting from a pending payment saved before leaving for Wompi.
  const outcome = async (tx, expectHeading) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const p = await ctx.newPage();
    p.on('pageerror', error => errors.push(error.message));
    await ctx.addInitScript(value => sessionStorage.setItem('vasees-pago-wompi', value), JSON.stringify({ reference: tx.reference, plan: tx.plan, session: { role: 'student', name: 'Persona de prueba', email: 'persona@example.test' }, membership: { plan: 'mensual', status: 'vencida', periodEnd: '2026-01-01T00:00:00.000Z', nextPlan: null, cancelReason: '' } }));
    const responses = Array.isArray(tx.sequence) ? [...tx.sequence] : [tx];
    await ctx.route('**/api/pagos/transaccion?**', route => route.fulfill({ json: responses.length > 1 ? responses.shift() : responses[0] }));
    await p.goto(`${base}/escuela/resultado-pago?id=t-2`, { waitUntil: 'networkidle' });
    await p.getByRole('heading', { name: expectHeading }).waitFor({ timeout: 12000 });
    return { ctx, p };
  };
  {
    const { ctx, p } = await outcome(transaction({ status: 'DECLINED', reference: 'VAS-MENSUAL-abc-0123abcd', plan: 'mensual', amountInCents: 4900000 }), 'El pago no se completó.');
    ok(await p.getByRole('button', { name: 'Intentar de nuevo' }).isVisible(), 'Declined payments offer a retry');
    await audit(p, 'Declined payment at 390');
    ok(await p.evaluate(() => document.documentElement.scrollWidth === innerWidth), 'Result page has no horizontal overflow at 390 px');
    await p.screenshot({ path: '.qa/payment-declined-390.png', fullPage: true });
    await p.getByRole('button', { name: 'Intentar de nuevo' }).click();
    await p.getByRole('heading', { name: 'Activa tu membresía.' }).waitFor();
    ok(p.url().endsWith('/escuela/pago') && await p.getByRole('heading', { name: 'Paga con Wompi.' }).waitFor().then(() => true), 'Retry returns to the checkout with the restored session');
    await ctx.close();
  }
  {
    const { ctx, p } = await outcome(transaction({ status: 'APPROVED', matches: false }), 'Tenemos que revisar este pago.');
    ok(await p.getByRole('button', { name: 'Intentar de nuevo' }).isVisible(), 'A payment that does not match the price does not activate the membership');
    await ctx.close();
  }
  {
    const { ctx, p } = await outcome({ sequence: [transaction({ status: 'PENDING' }), transaction()], ...transaction() }, 'Estamos esperando la confirmación.');
    await p.getByRole('heading', { name: 'Tu membresía está activa.' }).waitFor({ timeout: 8000 });
    ok(true, 'Pending payments (PSE) keep checking until Wompi confirms');
    await ctx.close();
  }
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(`${base}/escuela/resultado-pago`, { waitUntil: 'networkidle' });
    await p.getByRole('heading', { name: 'No pudimos confirmar el pago.' }).waitFor();
    ok(await p.getByText('No recibimos el identificador del pago.', { exact: false }).isVisible(), 'A return without transaction id explains the problem');
    await ctx.close();
  }

  // 4. A gateway error keeps the student on the checkout with a message.
  {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await ctx.route('**/api/pagos/checkout', route => route.fulfill({ status: 503, json: { error: 'La pasarela de pagos todavía no está configurada.' } }));
    await p.goto(`${base}/escuela/ingresar`, { waitUntil: 'networkidle' });
    await p.getByRole('button', { name: 'Vista estudiante' }).click();
    await p.locator('.vp-sidebar').waitFor();
    await goInApp(p, '/escuela/membresia');
    await lapse(p);
    await p.getByRole('button', { name: 'Elegir plan mensual' }).click();
    await p.getByLabel(/Entiendo que es un pago único por un mes/).check();
    await p.getByRole('button', { name: /Pagar .* con Wompi/ }).click();
    ok((await p.getByRole('alert').innerText()).includes('todavía no está configurada'), 'Gateway errors are shown on the checkout');
    await ctx.close();
  }

  ok(errors.length === 0, `No browser errors (${errors.join(' | ')})`);
  console.log(`${checks} payment checks passed.`);
} finally {
  await browser?.close();
  server.kill();
}
