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
    // The private signing key, a JWK as JSON (scripts/make-signing-key.js makes one). Never stored in the database or the repo.
    signingKey: env.SKILLINK_SIGNING_KEY || '',
    // Where people write for help. Optional until the owner names one; emails that carry a code then say so.
    supportEmail: env.SUPPORT_EMAIL || '',
    // The address people open, for share links, for example https://skillink.example. Optional: without it links are returned as paths.
    publicUrl: (env.PUBLIC_URL || '').replace(/\/+$/, ''),
    // Per-address limits do the real protecting. Per-IP limits stay generous because campuses and
    // mobile networks put many people behind one address.
    limits: {
      ipRequestsPerHour: Number(env.IP_REQUESTS_PER_HOUR) || 60,
      ipVerifyPer10Min: Number(env.IP_VERIFY_PER_10_MIN) || 200,
      ipLoginFailuresPer15Min: Number(env.IP_LOGIN_FAILURES_PER_15_MIN) || 200,
      writesPerUserPer10Min: Number(env.WRITES_PER_USER_PER_10_MIN) || 600,
      pageIpPerMin: Number(env.IP_PAGES_PER_MIN) || 120, // the public pages, per address
      verifyIpPerMin: Number(env.IP_BADGE_CHECKS_PER_MIN) || 30, // /verify with a code: a tighter allowance, because it looks things up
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
    if (!config.signingKey) throw new Error('Set SKILLINK_SIGNING_KEY to the private signing key (run scripts/make-signing-key.js).');
    if (config.publicUrl && !/^https:\/\/[^/\s]+$/.test(config.publicUrl)) throw new Error('PUBLIC_URL must look like https://your-domain, with no path.');
    if (config.publicUrl.length > 80) throw new Error('PUBLIC_URL must be at most 80 characters, so the QR code on the print view fits.');
  }
  return config;
}
