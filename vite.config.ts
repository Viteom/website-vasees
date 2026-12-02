import { defineConfig, loadEnv, type Plugin, type ViteDevServer, type PreviewServer } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

/**
 * Serves the Vercel functions in api/pagos during `vite` and `vite preview`, so the Wompi flow
 * can be tested locally. On Vercel the same files run as serverless functions.
 */
function localApi(): Plugin {
  const handle = (load: (file: string) => Promise<Record<string, unknown>>) =>
    async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
      const pathname = (req.url ?? '').split('?')[0];
      const match = /^\/api\/(pagos\/[a-z]+)$/.exec(pathname);
      if (!match) return next();
      try {
        const handler = (await load(match[1]))[req.method ?? 'GET'];
        if (typeof handler !== 'function') { res.statusCode = 405; res.end(); return; }
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        const headers = new Headers();
        for (const [key, value] of Object.entries(req.headers)) if (typeof value === 'string') headers.set(key, value);
        const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined });
        const response: Response = await handler(request);
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        console.error(error);
        res.statusCode = 500;
        res.end();
      }
    };
  return {
    name: 'vasees-local-api',
    configureServer(server: ViteDevServer) {
      server.middlewares.use(handle(file => server.ssrLoadModule(`/api/${file}.js`)));
    },
    configurePreviewServer(server: PreviewServer) {
      server.middlewares.use(handle(file => import(pathToFileURL(path.resolve('api', `${file}.js`)).href)));
    },
  };
}

export default defineConfig(({ mode }) => {
  // The functions read process.env, as on Vercel. Only WOMPI_* variables from .env.local are loaded.
  Object.assign(process.env, loadEnv(mode, process.cwd(), 'WOMPI_'));
  return {
    plugins: [react(), localApi()],
    server: { host: '0.0.0.0', allowedHosts: ['terminal.local'] },
  };
});
