declare const __PORTAL_DEMO__: boolean | undefined;
declare const __TRACKING__: boolean | undefined;

/**
 * The School platform (portal, CMS and payments) is still a demo. It is visible in local builds and
 * Vercel previews, and hidden in the production deployment, where only the public School page shows.
 * Set at build time in vite.config.ts from VERCEL_ENV (or PORTAL_DEMO=true|false to force it).
 */
export const portalDemo: boolean = typeof __PORTAL_DEMO__ === 'boolean' ? __PORTAL_DEMO__ : true;

/** Measurement scripts (after consent) only run in the production deployment. */
export const trackingEnabled: boolean = typeof __TRACKING__ === 'boolean' ? __TRACKING__ : false;

/** Canonical origin of the public site. */
export const siteOrigin = 'https://www.vasees.co';
