import { createHash, timingSafeEqual } from 'node:crypto';
import {createAccessRouter} from './page-access.mjs';

const digest = value => createHash('sha256').update(value).digest();

export function protectApp(app) {
  const password = process.env.STILL_ACCESS_PASSWORD || '';
  const host = process.env.HOST || '127.0.0.1';
  const local = ['127.0.0.1', 'localhost', '::1', '[::1]'];
  const sessionAccess=!!(process.env.STILL_ACCESS_HASH||process.env.STILL_ACCESS_SALT||process.env.STILL_SESSION_SECRET);
  if ((!local.includes(host)||process.env.STILL_PUBLIC_ORIGIN) && !sessionAccess && password.length < 16) {
    throw new Error('对外运行时需配置至少 16 位的 STILL_ACCESS_PASSWORD。');
  }
  const publicOrigin = process.env.STILL_PUBLIC_ORIGIN;
  const origin = publicOrigin ? new URL(publicOrigin).origin : null;
  if (origin && !origin.startsWith('https://')) throw new Error('公开访问地址必须使用 HTTPS。');
  const allowedHosts = new Set([...local, ...(origin ? [new URL(origin).hostname] : [])]);
  app.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    if (!allowedHosts.has(req.hostname)) return res.status(403).json({ error: '访问地址未配置。' });
    const requestOrigin = req.get('origin');
    if (requestOrigin) {
      let matches = false;
      try {
        matches = origin ? requestOrigin === origin : new URL(requestOrigin).host === req.get('host');
      } catch { /* malformed origin */ }
      if (!matches) return res.status(403).json({ error: '来源不匹配。' });
    }
    if (password&&!sessionAccess) {
      const authorization = req.get('authorization') || '';
      const credential = authorization.startsWith('Basic ') ? Buffer.from(authorization.slice(6), 'base64').toString('utf8') : '';
      if (!timingSafeEqual(digest(credential), digest(`zhiban:${password}`))) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Zhiban", charset="UTF-8"');
        return res.status(401).json({ error: '请登录。' });
      }
    }
    next();
  });
  if(sessionAccess)app.use(createAccessRouter());
  app.get('/healthz', (_, res) => res.json({ ok: true }));
}
