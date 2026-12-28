import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { defineConfig, type ViteDevServer } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const GAME_SLUG_PATTERN = /^\/game(?:\/|\.html)?$/;

function createGameMiddleware(filePath: string) {
  return (req: { url?: string }, res: { statusCode: number; setHeader: (k: string, v: string) => void; end: (b: Buffer | string) => void }, next: () => void) => {
    const pathname = (req.url || '').split('?')[0];
    if (!GAME_SLUG_PATTERN.test(pathname)) {
      next();
      return;
    }
    try {
      const html = fs.readFileSync(filePath);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(html);
    } catch {
      next();
    }
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        registerType: 'autoUpdate',
        includeAssets: ['favicon-64.png', 'apple-touch-icon.png', 'TCS@Logo-03.png', 'icons/*.png'],
        manifest: {
          name: 'Topclues Solutions – HR & Payroll Portal',
          short_name: 'Topclues HR',
          description: 'Payroll calculation, leave management, attendance, and staff self-service portal for Topclues Solutions.',
          start_url: '/',
          scope: '/',
          display: 'standalone',
          background_color: '#ffffff',
          theme_color: '#4f46e5',
          icons: [
            {
              src: '/icons/icon-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/icons/icon-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
      {
        name: 'local-api-send-email',
        configureServer(server: ViteDevServer) {
          server.middlewares.use('/api/send-email', async (req, res, next) => {
            if (req.method !== 'POST' && req.method !== 'OPTIONS') {
              next();
              return;
            }
            try {
              const mod = await server.ssrLoadModule('/api/send-email.ts');
              await mod.default(req, res);
            } catch (err) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Dev email error' }));
            }
          });
        },
      },
      {
        name: 'serve-game-slug',
        configureServer(server: ViteDevServer) {
          server.middlewares.use(createGameMiddleware(path.resolve(__dirname, 'public/game.html')));
        },
        configurePreviewServer(server) {
          server.middlewares.use(createGameMiddleware(path.resolve(__dirname, 'dist/game.html')));
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
