import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import app from './server/app.js';
import { getAiProvider, getConfiguredModels } from './server/ai/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
  const httpServer = http.createServer(app);

  const staticLegalDir =
    process.env.NODE_ENV === 'production'
      ? path.resolve(__dirname, 'dist')
      : path.resolve(__dirname, 'public');

  app.get(['/privacy', '/privacy.html'], (_req, res) => {
    res.sendFile(path.join(staticLegalDir, 'privacy.html'));
  });
  app.get(['/terms', '/terms.html'], (_req, res) => {
    res.sendFile(path.join(staticLegalDir, 'terms.html'));
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    let viteMiddleware: express.RequestHandler | null = null;
    const viteReady = import('vite')
      .then(({ createServer }) =>
        createServer({
          server: {
            middlewareMode: true,
            hmr: false,
            allowedHosts: true,
            ws: { server: httpServer },
          },
          appType: 'spa',
        })
      )
      .then((vite) => {
        viteMiddleware = vite.middlewares;
        return vite;
      })
      .catch((err) => {
        console.error('Failed to initialize Vite dev middleware:', err);
        throw err;
      });

    app.use(async (req, res, next) => {
      if (!viteMiddleware) {
        try {
          await viteReady;
        } catch (err) {
          return next(err);
        }
      }
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      return next();
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const models = getConfiguredModels();
    console.log(
      `ApexStudy AI server listening on http://localhost:${PORT} (provider: ${getAiProvider().name}, primary: ${models.primary}, secondary: ${models.secondary})`
    );
  });
}

if (!process.env.VERCEL) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

export { app };
export default app;
