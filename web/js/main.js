import { route, setGuard, start, onNavigate } from './core/router.js';
import { store } from './core/state.js';
import { initEffects } from './core/effects.js';
import { initPwa, applyUpdate } from './core/pwa.js';
import { landingFor, loadUser, userReady } from './core/auth.js';
import { flush } from './core/sync.js';
import { mountTabbar } from './ui/tabbar.js';
import { toast } from './ui/toast.js';

// Screens load on demand. The service worker precaches all of them, so they also work offline.
const STUDENT = ['guest', 'candidate']; // a recruiter is sent to their own workspace
route('/', () => import('./features/home.js'), STUDENT);
route('/learn', () => import('./features/learn.js'), STUDENT);
route('/exams', () => import('./features/exams.js'), STUDENT);
route('/exams/practice/:id', () => import('./features/practice.js'), STUDENT);
route('/passport', () => import('./features/passport.js'), STUDENT);
route('/hire', () => import('./features/hire.js'), ['recruiter']);
route('/hire/signin', () => import('./features/hire-signin.js'));
route('/help', () => import('./features/help.js'));
route('/settings', () => import('./features/settings.js'));
route('/signin', () => import('./features/signin.js'));
route('/profile', () => import('./features/profile.js'));
route('/password', () => import('./features/password.js'));
route('*', () => import('./features/notfound.js'));

// Who may open a screen. A guest is sent to the right sign-in with a way back; the wrong kind of account goes home.
setGuard(async (url, roles) => {
  await userReady;
  const user = store.get().user;
  if (roles.includes(user ? user.role : 'guest')) return null;
  if (!user) return (url.pathname.startsWith('/hire') ? '/hire/signin' : '/signin') + '?next=' + encodeURIComponent(url.pathname + url.search);
  return landingFor(user);
});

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
