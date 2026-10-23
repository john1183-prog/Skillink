import { route, start, onNavigate } from './core/router.js';
import { store } from './core/state.js';
import { initEffects } from './core/effects.js';
import { initPwa, applyUpdate } from './core/pwa.js';
import { loadUser } from './core/auth.js';
import { flush } from './core/sync.js';
import { mountTabbar } from './ui/tabbar.js';
import { toast } from './ui/toast.js';

// Screens load on demand. The service worker precaches all of them, so they also work offline.
route('/', () => import('./features/home.js'));
route('/learn', () => import('./features/learn.js'));
route('/exams', () => import('./features/exams.js'));
route('/exams/practice/:id', () => import('./features/practice.js'));
route('/passport', () => import('./features/passport.js'));
route('/settings', () => import('./features/settings.js'));
route('/signin', () => import('./features/signin.js'));
route('/profile', () => import('./features/profile.js'));
route('/password', () => import('./features/password.js'));
route('*', () => import('./features/notfound.js'));

mountTabbar(document.getElementById('tabbar'));
initEffects();
initPwa();
loadUser();

window.addEventListener('online', () => {
  store.set({ online: true });
  flush();
});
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
