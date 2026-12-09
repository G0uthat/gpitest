import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { fetchPeruHolidays } from './server/holidays';
import { extractBiometricStripWithGemini } from './server/geminiOcr';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = 3000;

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use('/api', (req, res, next) => {
    const allowedHost = /^(localhost|127\.0\.0\.1)(:3000)?$/.test(req.headers.host || '');
    const origin = req.headers.origin;
    if (!allowedHost || (origin && !['http://localhost:3000','http://127.0.0.1:3000'].includes(origin))) { res.sendStatus(403); return; }
    next();
  });
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/holidays', async (req, res) => {
    try {
      const nowYear = new Date().getFullYear();
      const rawYears = String(req.query.years || `${nowYear},${nowYear + 1}`);
      const years = rawYears
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((y) => Number.isInteger(y) && y >= 2017 && y <= 9999).slice(0, 20);
      const result = await fetchPeruHolidays(years.length > 0 ? years : [nowYear, nowYear + 1]);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'No se pudo consultar feriados en gob.pe',
      });
    }
  });

  app.post('/api/ocr/attendance', async (req, res) => {
    const token=process.env.GPI_OCR_TOKEN;
    if (!token || req.headers.authorization !== `Bearer ${token}`) { res.sendStatus(403); return; }
    try {
      const { dataUrl, monthLabel, year } = (req.body || {}) as {
        dataUrl?: string;
        monthLabel?: string;
        year?: number;
      };
      if (!dataUrl || typeof dataUrl !== 'string') {
        res.status(400).json({ error: 'Falta la imagen (dataUrl) para analizar.' });
        return;
      }
      const result = await extractBiometricStripWithGemini({
        dataUrl,
        monthLabel: typeof monthLabel === 'string' ? monthLabel : undefined,
        year: typeof year === 'number' ? year : undefined,
      });
      res.json(result);
    } catch (err) {
      const status =
        typeof (err as { statusCode?: number })?.statusCode === 'number'
          ? (err as { statusCode: number }).statusCode
          : 500;
      res.status(status).json({
        error: err instanceof Error ? err.message : 'Error al procesar OCR de asistencia',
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
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '127.0.0.1', () => {
    console.log(`Servidor activo en http://127.0.0.1:${PORT}`);
  });
}

startServer();
