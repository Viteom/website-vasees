import { wompiConfig, json } from '../_lib/wompi.js';

/** Tells the checkout whether to use Wompi or keep the simulated payment. Exposes no keys. */
export function GET() {
  const config = wompiConfig();
  return json({ enabled: Boolean(config), sandbox: config?.sandbox ?? null });
}
