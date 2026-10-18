import { route, start, onNavigate } from './core/router.js';
import { store } from './core/state.js';
import { initEffects } from './core/effects.js';
import { initPwa, applyUpdate } from './core/pwa.js';
import { mountTabbar } from './ui/tabbar.js';
import { toast } from './ui/toast.js';

// Screens load on demand. The service worker precaches all of them, so they also work offline.
route('/', () => import('./features/home.js'));
route('/learn', () => import('./features/learn.js'));
route('/exams', () => import('./features/exams.js'));
route('/exams/practice/:id', () => import('./features/practice.js'));
route('/passport', () => import('./features/passport.js'));
route('/settings', () => import('./features/settings.js'));
route('*', () => import('./features/notfound.js'));

mountTabbar(document.getElementById('tabbar'));
initEffects();
initPwa();

window.addEventListener('online', () => store.set({ online: true }));
window.addEventListener('offline', () => store.set({ online: false }));

// Offer an update, but never in the middle of an exam (chrome is hidden on exam screens).
let offered = false;
function offerUpdate() {
  if (offered || !store.get().updateReady || document.body.dataset.chrome === 'none') return;
  offered = true;
  toast('A new version is ready.', { label: 'Reload', run: applyUpdate });
}
store.subscribe(offerUpdate);
onNavigate(offerUpdate);

start(document.getElementById('outlet'));
