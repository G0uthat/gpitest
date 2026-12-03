import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchPeruHolidays } from './server/holidays';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/holidays', async (req, res) => {
    try {
      const nowYear = new Date().getFullYear();
      const rawYears = String(req.query.years || `${nowYear},${nowYear + 1}`);
      const years = rawYears
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((y) => Number.isInteger(y) && y >= 2017 && y <= 2035);
      const result = await fetchPeruHolidays(years.length > 0 ? years : [nowYear, nowYear + 1]);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'No se pudo consultar feriados en gob.pe',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Servidor activo en http://0.0.0.0:${PORT}`);
  });
}

startServer();
