import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

function oauthCallbackPlugin(): Plugin {
  const serveCallback = (
    req: { url?: string },
    res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: string) => void },
    next: () => void
  ) => {
    const pathname = (req.url ?? '').split('?')[0];
    if (pathname === '/auth/callback' || pathname === '/auth/callback/') {
      const filePath = path.resolve(__dirname, 'public/auth/callback/index.html');
      if (fs.existsSync(filePath)) {
        res.statusCode = 200;
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end(fs.readFileSync(filePath, 'utf-8'));
        return;
      }
    }
    next();
  };

  return {
    name: 'oauth-callback-route',
    configureServer(server) {
      server.middlewares.use(serveCallback);
    },
    configurePreviewServer(server) {
      server.middlewares.use(serveCallback);
    },
  };
}

export default defineConfig({
  plugins: [react(), oauthCallbackPlugin()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
  },
});
