import { route, setGuard, start, onNavigate, navigate } from './core/router.js';
import { store } from './core/state.js';
import { initEffects } from './core/effects.js';
import { initPwa, applyUpdate } from './core/pwa.js';
import { loadUser, userReady } from './core/auth.js';
import { endOwedSignOut } from './core/api.js';
import { STAFF_ROLES, STUDENT_ROLES, guardTarget, landingFor } from './shared/roles.js';
import { flush } from './core/sync.js';
import { sendWaiting, watchErrors } from './core/count.js';
import { mountTabbar } from './ui/tabbar.js';
import { toast } from './ui/toast.js';

// Screens load on demand. The service worker precaches all of them, so they also work offline.
const STUDENT = STUDENT_ROLES; // a recruiter or staff member is sent to their own workspace
route('/', () => import('./features/entry.js'), STUDENT);
// Learning surface (chat 6). Practice, careers and progress are open to guests: nothing is asked until the exam gate or Share.
route('/careers', () => import('./features/careers.js').then((m) => ({ default: m.picker })), STUDENT);
route('/careers/quiz', () => import('./features/careers.js').then((m) => ({ default: m.quiz })), STUDENT);
route('/careers/:id', () => import('./features/careers.js').then((m) => ({ default: m.detail })), STUDENT);
route('/skills/:id', () => import('./features/skill.js'), STUDENT);
route('/practice/:skill', () => import('./features/practice.js'), STUDENT);
route('/try', () => import('./features/practice.js').then((m) => ({ default: m.taster })), STUDENT);
route('/insights', () => import('./features/insights.js'), STUDENT);
route('/exams', () => import('./features/exams.js'), STUDENT);
route('/exam/run/:id', () => import('./features/exam-run.js'), STUDENT);
route('/exam/result/:id', () => import('./features/exam-result.js'), STUDENT);
route('/exam/:skill', () => import('./features/exam-gate.js'), STUDENT);
route('/passport', () => import('./features/passport.js'), STUDENT);
route('/passport/share', () => import('./features/share.js'), STUDENT);
route('/passport/visibility', () => import('./features/visibility.js'), STUDENT);
route('/passport/invitations', () => import('./features/invitations.js'), STUDENT);
route('/insights/market', () => import('./features/market.js'), STUDENT);
route('/jobs', () => import('./features/jobs.js'), STUDENT);
route('/jobs/:id', () => import('./features/jobs.js').then((m) => ({ default: m.detail })), STUDENT);
route('/badges/:id', () => import('./features/badge.js'), STUDENT);
route('/hire', () => import('./features/hire.js'), ['recruiter']);
route('/hire/jobs', () => import('./features/hire-jobs.js'), ['recruiter']);
route('/hire/check', () => import('./features/hire-check.js'), ['recruiter']);
route('/hire/people', () => import('./features/hire-people.js'), ['recruiter']);
route('/hire/shortlist', () => import('./features/hire-shortlist.js'), ['recruiter']);
route('/hire/people/:handle', () => import('./features/hire-people-profile.js'), ['recruiter']);
route('/hire/signin', () => import('./features/hire-signin.js'));
// The hidden staff door. Nothing links to it. Staff screens never touch the device's stored account.
route('/staff', () => import('./features/staff-signin.js'));
route('/staff/home', () => import('./features/staff-home.js'), STAFF_ROLES);
route('/staff/review', () => import('./features/staff-review.js'), STAFF_ROLES);
route('/staff/import', () => import('./features/staff-import.js'), STAFF_ROLES);
route('/staff/report', () => import('./features/staff-report.js'), STAFF_ROLES);
route('/staff/queue', () => import('./features/staff-queue.js'), STAFF_ROLES);
route('/staff/employers', () => import('./features/staff-employers.js'), STAFF_ROLES);
route('/staff/jobs', () => import('./features/staff-jobs.js'), STAFF_ROLES);
route('/staff/revoke', () => import('./features/staff-revoke.js'), STAFF_ROLES);
route('/staff/audit', () => import('./features/staff-audit.js'), STAFF_ROLES);
route('/help', () => import('./features/help.js'));
route('/settings', () => import('./features/settings.js'));
route('/signin', () => import('./features/signin.js'));
route('/profile', () => import('./features/profile.js'));
route('/password', () => import('./features/password.js'));
route('*', () => import('./features/notfound.js'));

// Who may open a screen. A guest is sent to the right sign-in with a way back; the wrong kind of account goes home.
// The session cookie can outlive what this device remembers (Safari clears storage after a week, and staff are never
// remembered), so nobody is turned away as a guest before the server has said who they are.
const loaded = loadUser();
// A staff session is not remembered on the device, so a full page load of any other screen starts as a guest.
// When the server says who is signed in, staff are moved to their desk.
loaded.then(() => {
  const user = store.get().user;
  if (!user) return;
  if (STAFF_ROLES.includes(user.role) ? !location.pathname.startsWith('/staff') : user.role === 'recruiter' && location.pathname === '/') navigate(landingFor(user), { replace: true });
});
setGuard(async (url, roles) => {
  await userReady;
  if (!store.get().user && guardTarget(url, roles, null)) await loaded;
  return guardTarget(url, roles, store.get().user);
});

mountTabbar(document.getElementById('tabbar'));
initEffects();
initPwa();

window.addEventListener('online', () => {
  endOwedSignOut();
  sendWaiting();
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
watchErrors();
sendWaiting();
