import { trackingEnabled } from './site-flags';

/** Accounts of the previous vasees.co, kept so reports continue after the move. */
export const trackingIds = { google: 'GT-PJSW9HTK', hubspot: '50276280', meta: '3451275258361787' };

export type Consent = { analytics: boolean; marketing: boolean; date: string };
const storageKey = 'vasees-consent-v1';

export function readConsent(): Consent | null {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return value && typeof value.analytics === 'boolean' && typeof value.marketing === 'boolean' ? value : null;
  } catch { return null; }
}

export function saveConsent(choice: Omit<Consent, 'date'>) {
  const consent = { ...choice, date: new Date().toISOString() };
  try { localStorage.setItem(storageKey, JSON.stringify(consent)); } catch { /* private mode: applies to this visit only */ }
  applyConsent(consent);
  return consent;
}

type Win = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void; _hsq?: unknown[][]; fbq?: ((...args: unknown[]) => void) & { callMethod?: (...args: unknown[]) => void; queue?: unknown[]; loaded?: boolean; version?: string; push?: unknown } ; _fbq?: unknown };
const win = () => window as Win;
const loaded = new Set<string>();

function addScript(id: string, src: string) {
  if (document.getElementById(id)) return;
  const script = document.createElement('script');
  script.id = id; script.async = true; script.src = src;
  document.head.appendChild(script);
}

function loadGoogle(marketing: boolean) {
  const w = win();
  if (!loaded.has('google')) {
    w.dataLayer = w.dataLayer || [];
    w.gtag = function gtag() { (w.dataLayer as unknown[]).push(arguments); };
    w.gtag('consent', 'default', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
    w.gtag('js', new Date());
    w.gtag('config', trackingIds.google);
    addScript('vasees-gtag', `https://www.googletagmanager.com/gtag/js?id=${trackingIds.google}`);
    loaded.add('google');
  }
  w.gtag?.('consent', 'update', { analytics_storage: 'granted', ad_storage: marketing ? 'granted' : 'denied', ad_user_data: marketing ? 'granted' : 'denied', ad_personalization: marketing ? 'granted' : 'denied' });
}

function loadHubspot() {
  if (loaded.has('hubspot')) return;
  win()._hsq = win()._hsq || [];
  addScript('hs-script-loader', `https://js.hs-scripts.com/${trackingIds.hubspot}.js`);
  loaded.add('hubspot');
}

function loadMeta() {
  if (loaded.has('meta')) return;
  const w = win();
  // Standard Meta pixel bootstrap: queue calls until fbevents.js arrives.
  const fbq = function (...args: unknown[]) { fbq.callMethod ? fbq.callMethod(...args) : fbq.queue!.push(args); } as NonNullable<Win['fbq']>;
  fbq.push = fbq; fbq.loaded = true; fbq.version = '2.0'; fbq.queue = [];
  w.fbq = w.fbq || fbq; w._fbq = w._fbq || w.fbq;
  addScript('vasees-meta-pixel', 'https://connect.facebook.net/en_US/fbevents.js');
  w.fbq('init', trackingIds.meta);
  w.fbq('track', 'PageView');
  loaded.add('meta');
}

/** Loads only what the visitor accepted. Nothing loads outside the production deployment. */
export function applyConsent(consent: Consent | null) {
  if (!consent || !trackingEnabled || typeof window === 'undefined') return;
  if (consent.analytics) { loadGoogle(consent.marketing); loadHubspot(); }
  if (consent.marketing) loadMeta();
  if (!consent.analytics && loaded.has('google')) win().gtag?.('consent', 'update', { analytics_storage: 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
}

/** Page views for in-app navigation (Google Analytics counts history changes on its own). */
export function trackPageView(path: string) {
  const w = win();
  if (loaded.has('hubspot')) { w._hsq?.push(['setPath', path]); w._hsq?.push(['trackPageView']); }
  if (loaded.has('meta')) w.fbq?.('track', 'PageView');
}
