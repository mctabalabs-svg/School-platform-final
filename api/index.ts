import { createApp } from '../server/app.js';

/**
 * Vercel serverless entry point. vercel.json rewrites every /api/* request here;
 * the Express app sees the original path and routes it as usual.
 * The app (and database) is created once per instance and reused across requests.
 */
const ready = createApp();

export default async function handler(req: any, res: any) {
  const app = await ready;
  return app(req, res);
}
