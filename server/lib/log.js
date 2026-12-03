// The only place server code writes error logs. It strips anything that looks like personal data
// (emails, long tokens, six-digit codes) so a stray error message cannot leak it.
const EMAIL = /[^\s@<>"'`,;()[\]]+@[^\s@<>"'`,;()[\]]+\.[^\s@<>"'`,;()[\]]+/g;
const TOKEN = /[A-Za-z0-9_-]{32,}/g;
const CODE = /\b\d{6}\b/g;

export function scrub(text) {
  return String(text).replace(EMAIL, '[email]').replace(TOKEN, '[token]').replace(CODE, '[code]');
}

// Logs the error's name, code and message plus the top of its stack. Never the whole object,
// because properties such as `cause` or `input` can carry request data.
export function logError(scope, err, write = console.error) {
  const e = err instanceof Error ? err : new Error(String(err));
  const top = String(e.stack || '').split('\n').slice(1, 4).map((l) => l.trim()).join(' | ');
  write(scrub(`[${scope}] ${e.name}${e.code ? ` ${e.code}` : ''}: ${e.message} ${top}`));
}
