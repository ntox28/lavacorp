import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server.js';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const vercelSpecial = parsed.searchParams.get('__vercel_special');
    const vercelPath = parsed.searchParams.get('__vercel_path');

    if (vercelSpecial === 'robots.txt') {
      req.url = '/robots.txt';
    } else if (vercelSpecial === 'manifest.json') {
      req.url = '/manifest.json';
    } else if (vercelPath !== null) {
      parsed.searchParams.delete('__vercel_path');
      const cleanPath = vercelPath.replace(/^\/+/, '');
      const qs = parsed.searchParams.toString();
      req.url = `/api${cleanPath ? `/${cleanPath}` : ''}${qs ? `?${qs}` : ''}`;
    } else if (parsed.pathname === '/api/index' || parsed.pathname === '/api/index.ts') {
      const qs = parsed.searchParams.toString();
      req.url = `/api${qs ? `?${qs}` : ''}`;
    }

    return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Internal server error';
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: message }));
  }
}
