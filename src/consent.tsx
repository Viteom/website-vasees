import { useEffect, useRef, useState } from 'react';
import { WhatsappLogo } from '@phosphor-icons/react';
import { SiteLink } from './navigation';
import { applyConsent, readConsent, saveConsent, trackPageView, type Consent } from './tracking';

export const whatsappUrl = `https://wa.me/573243322050?text=${encodeURIComponent('Hola, Vasees. Quiero conversar sobre un proyecto.')}`;

/** Cookie notice, preferences and the WhatsApp shortcut. Nothing is measured until the visitor accepts. */
export function SiteFloaters({ route, preferencesRequest }: { route: string; preferencesRequest: number }) {
  // Starts closed so the server-rendered HTML matches; the stored choice is read after hydration.
  const [consent, setConsent] = useState<Consent | null>(null);
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [analytics, setAnalytics] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const first = useRef(true);

  useEffect(() => {
    const stored = readConsent();
    setConsent(stored);
    if (stored) applyConsent(stored); else setOpen(true);
  }, []);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    trackPageView(route);
  }, [route]);

  useEffect(() => {
    if (!preferencesRequest) return;
    setAnalytics(consent?.analytics ?? false); setMarketing(consent?.marketing ?? false);
    setDetails(true); setOpen(true);
  }, [preferencesRequest]);

  function decide(choice: { analytics: boolean; marketing: boolean }) {
    const withdrawn = (consent?.analytics && !choice.analytics) || (consent?.marketing && !choice.marketing);
    setConsent(saveConsent(choice));
    setOpen(false); setDetails(false);
    // Scripts already running cannot be unloaded: a reload starts the visit with only what remains accepted.
    if (withdrawn) window.location.reload();
  }

  return <>
    {open && <section className="cookie-banner" aria-labelledby="cookie-title">
      <h2 id="cookie-title">Cookies en Vasees</h2>
      <p>Usamos cookies propias y de terceros para medir las visitas y entender qué contenidos sirven (Google Analytics y HubSpot), y para medir nuestras campañas en redes (Meta). Solo se activan si las aceptas. <SiteLink href="/cookies">Política de cookies</SiteLink></p>
      {details && <fieldset className="cookie-options">
        <legend className="sr-only">Elige qué cookies aceptas</legend>
        <label><input type="checkbox" checked disabled /> <span><strong>Necesarias</strong> Guardan tu elección. Siempre activas.</span></label>
        <label><input type="checkbox" checked={analytics} onChange={event => setAnalytics(event.target.checked)} /> <span><strong>Medición</strong> Google Analytics y HubSpot.</span></label>
        <label><input type="checkbox" checked={marketing} onChange={event => setMarketing(event.target.checked)} /> <span><strong>Publicidad</strong> Píxel de Meta.</span></label>
      </fieldset>}
      <div className="cookie-actions">
        {details
          ? <button className="button button-dark" onClick={() => decide({ analytics, marketing })}>Guardar preferencias</button>
          : <button className="button button-dark" onClick={() => decide({ analytics: true, marketing: true })}>Aceptar todas</button>}
        <button className="button cookie-secondary" onClick={() => decide({ analytics: false, marketing: false })}>Solo necesarias</button>
        {!details && <button className="cookie-link" onClick={() => { setAnalytics(false); setMarketing(false); setDetails(true); }}>Configurar</button>}
      </div>
    </section>}
    <a className="whatsapp-button" href={whatsappUrl} target="_blank" rel="noreferrer" aria-label="Escríbenos por WhatsApp (se abre en otra pestaña)"><WhatsappLogo size={30} weight="fill" aria-hidden="true" /></a>
  </>;
}
