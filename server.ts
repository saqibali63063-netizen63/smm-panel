import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer as createViteServer } from 'vite';
import dotenv from 'dotenv';
import { initDb, getUploadsDirectory } from './server/db.js';
import { userRouter } from './server/routes/user.js';
import { adminRouter } from './server/routes/admin.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getArgValue(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === flag && args[i + 1]) return args[i + 1];
    if (args[i].startsWith(`${flag}=`)) return args[i].slice(flag.length + 1);
  }
  return undefined;
}

const cliPort = getArgValue('--port');
const cliHost = getArgValue('--host');
const envPort =
  process.env.PORT &&
  !(process.env.NGINX_PORT && process.env.PORT === process.env.NGINX_PORT)
    ? process.env.PORT
    : process.env.DEFAULT_APP_PORT || '3000';

const PORT = parseInt(cliPort || envPort, 10) || 3000;
const HOST = cliHost || process.env.HOST || '0.0.0.0';
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);

  // Initialize SQLite database & seed
  initDb();
  console.log('✅ SQLite database initialized and pre-seeded.');

  // Serve static uploaded files (category icons & receipts)
  try {
    const uploadsCategoryDir = getUploadsDirectory();
    const uploadsBase = path.dirname(uploadsCategoryDir);
    app.use('/uploads', express.static(uploadsBase));
    app.use('/uploads', express.static(path.resolve(process.cwd(), 'uploads')));
  } catch (e) {
    console.warn('Could not bind uploads directory:', e);
  }

  // JSON and URL-encoded parsing (allow larger payload for receipt screenshot base64)
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));


  // Mount API routers
  // User & Public API: /api
  app.use('/api', userRouter);
  // Admin Panel API: /api/admin
  app.use('/api/admin', adminRouter);

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      service: 'PakServices SMM Engine',
      timestamp: new Date().toISOString()
    });
  });

  // Catch-all 404 for unknown /api routes (prevents SPA HTML fallback on removed endpoints)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Vite integration
  if (!isProduction) {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' ? { server: httpServer } : false,
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (req, res) => {
        res.sendFile(path.resolve(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, HOST, () => {
    console.log(`🚀 PakServices SMM Panel running on http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup failure:', err);
  process.exit(1);
});
