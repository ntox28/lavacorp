
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApiApp } from '../server.ts';

const app = createApiApp();

export default function handler(req: IncomingMessage, res: ServerResponse) {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const vercelSpecial = parsed.searchParams.get('__vercel_special');
  const vercelPath = parsed.searchParams.get('__vercel_path');

  if (vercelSpecial === 'robots.txt') {
    req.url = '/robots.txt';
  } else if (vercelPath !== null) {
    parsed.searchParams.delete('__vercel_path');
    const cleanPath = vercelPath.replace(/^\/+/, '');
    const qs = parsed.searchParams.toString();
    req.url = `/api${cleanPath ? `/${cleanPath}` : ''}${qs ? `?${qs}` : ''}`;
  }

  return app(req as Parameters<typeof app>[0], res as Parameters<typeof app>[1]);
}
