import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));

// Reads settings from environment variables. Production refuses to start with unsafe defaults.
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';
  const config = {
    production,
    port: env.PORT === undefined ? 8080 : Number(env.PORT),
    host: env.HOST || '127.0.0.1',
    webRoot: resolve(root, env.ROOT || 'web'),
    dataDir: resolve(root, env.DATA_DIR || '.data'),
    secret: env.SERVER_SECRET || '',
    secureCookies: env.SECURE_COOKIES ? env.SECURE_COOKIES === '1' : production,
    trustProxy: env.TRUST_PROXY === '1',
    devInbox: env.DEV_INBOX === '1',
    // Per-address limits do the real protecting. Per-IP limits stay generous because campuses and
    // mobile networks put many people behind one address.
    limits: {
      ipRequestsPerHour: Number(env.IP_REQUESTS_PER_HOUR) || 60,
      ipVerifyPer10Min: Number(env.IP_VERIFY_PER_10_MIN) || 200,
      ipLoginFailuresPer15Min: Number(env.IP_LOGIN_FAILURES_PER_15_MIN) || 200,
    },
    mail: {
      driver: env.MAIL_DRIVER || (env.RESEND_API_KEY ? 'resend' : 'console'),
      resendKey: env.RESEND_API_KEY || '',
      from: env.MAIL_FROM || '',
    },
  };
  if (production) {
    if (config.secret.length < 32) throw new Error('Set SERVER_SECRET to at least 32 random characters in production.');
    if (config.mail.driver !== 'resend') throw new Error('Production needs a real mail driver: set RESEND_API_KEY and MAIL_FROM.');
    if (!config.mail.from) throw new Error('Set MAIL_FROM, for example "Skillink <login@your-domain>".');
    if (config.devInbox) throw new Error('DEV_INBOX must not be enabled in production.');
  }
  return config;
}
