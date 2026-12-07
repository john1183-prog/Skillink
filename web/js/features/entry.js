import { store } from '../core/state.js';
import { kvGet } from '../core/db.js';

const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

// One entry URL (design lock, section 4b): the landing page for a web visitor with no career and no session, Home for
// everyone else. The landing page loads nothing but itself, so it is the first thing a slow phone paints.
export default async function entry(ctx) {
  const career = await kvGet('p:career').catch(() => null);
  if (!career && !store.get().user && !standalone()) return (await import('./landing.js')).default(ctx);
  return (await import('./home.js')).default(ctx);
}
