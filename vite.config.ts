import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The School platform demo is hidden in the production deployment (see src/site-flags.ts).
const portalDemo = process.env.PORTAL_DEMO ? process.env.PORTAL_DEMO === 'true' : process.env.VERCEL_ENV !== 'production';
// Analytics, HubSpot and the Meta pixel only load in the production deployment (and only after consent).
const tracking = process.env.TRACKING ? process.env.TRACKING === 'true' : process.env.VERCEL_ENV === 'production';

export default defineConfig({
  plugins: [react()],
  define: { __PORTAL_DEMO__: JSON.stringify(portalDemo), __TRACKING__: JSON.stringify(tracking) },
  server: { host: '0.0.0.0', allowedHosts: ['terminal.local'] },
});
