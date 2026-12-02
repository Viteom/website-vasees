import { wompiConfig, summarize, json, notConfigured } from '../_lib/wompi.js';

/**
 * Asks Wompi for a transaction's real status. The return page never trusts the status in its own URL.
 * Answers only for references created by this site.
 */
export async function GET(request) {
  const config = wompiConfig();
  if (!config) return notConfigured();
  const id = new URL(request.url).searchParams.get('id') ?? '';
  if (!/^[\w-]{1,80}$/.test(id)) return json({ error: 'Identificador no válido.' }, 400);
  let response;
  try {
    response = await fetch(`${config.apiBase}/transactions/${encodeURIComponent(id)}`, { headers: { accept: 'application/json' } });
  } catch {
    return json({ error: 'No pudimos conectar con Wompi.' }, 502);
  }
  if (response.status === 404) return json({ error: 'No encontramos esa transacción.' }, 404);
  if (!response.ok) return json({ error: 'Wompi no respondió como esperábamos.' }, 502);
  const summary = summarize((await response.json())?.data);
  if (!summary.plan) return json({ error: 'Esa transacción no corresponde a una membresía de Vasees.' }, 404);
  return json({ ...summary, sandbox: config.sandbox });
}
