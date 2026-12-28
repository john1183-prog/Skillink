// Sends email through one small function so the provider can change without touching the rest.
// Drivers: resend (HTTPS API, no library), console (development), memory (tests).
export function createMailer(config, { fetchImpl = fetch, log = console.log } = {}) {
  const inbox = [];
  async function send({ to, subject, text }) {
    if (config.mail.driver === 'resend') {
      const res = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.mail.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: config.mail.from, to: [to], subject, text }),
        signal: AbortSignal.timeout(15_000), // a provider that never answers must not hold a sign-in open
      });
      if (!res.ok) throw new Error(`Mail provider answered ${res.status}`);
      return;
    }
    if (config.mail.driver === 'memory') {
      inbox.push({ to, subject, text });
      return;
    }
    log(`\n[mail] To: ${to}\n[mail] ${subject}\n[mail] ${text.split('\n')[0]}\n`);
  }
  return { send, inbox };
}
