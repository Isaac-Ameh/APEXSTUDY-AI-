import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import app from './server/app.js';
import { getAiProvider, getConfiguredModels } from './server/ai/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

async function startServer() {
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
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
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
