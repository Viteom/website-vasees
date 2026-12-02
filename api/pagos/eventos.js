import { wompiConfig, verifyEvent, summarize, json, notConfigured } from '../_lib/wompi.js';

/**
 * Wompi events URL (set it in the Wompi dashboard). Rejects any event whose signature does not match.
 * There is no database yet, so a verified event is only written to the function log, without personal data.
 * When accounts exist, this is where a membership is activated for real.
 */
export async function POST(request) {
  const config = wompiConfig();
  if (!config?.eventsSecret) return notConfigured();
  let event;
  try { event = await request.json(); } catch { return json({ error: 'Evento no válido.' }, 400); }
  if (!verifyEvent(event, config.eventsSecret)) return json({ error: 'Firma no válida.' }, 401);
  if (event.event === 'transaction.updated') {
    const summary = summarize(event.data?.transaction);
    console.info('wompi transaction.updated', JSON.stringify({ id: summary.id, status: summary.status, reference: summary.reference, plan: summary.plan, matches: summary.matches }));
  }
  return json({ received: true });
}
