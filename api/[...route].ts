import type { IncomingMessage, ServerResponse } from 'node:http';

type ExpressApp = (req: IncomingMessage, res: ServerResponse) => unknown;

let cachedApp: ExpressApp | null = null;

async function getApp(): Promise<ExpressApp> {
  if (!cachedApp) {
    const mod = (await import('../server/src/app.js')) as { createApp: () => ExpressApp };
    cachedApp = mod.createApp();
  }
  return cachedApp;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const app = await getApp();
  return app(req, res);
}
