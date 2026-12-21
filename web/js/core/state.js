import { createStore } from './store.js';

// App-wide UI state. Anything that must survive a restart goes to IndexedDB (db.js), not here.
export const store = createStore({
  online: typeof navigator === 'undefined' ? true : navigator.onLine !== false,
  effects: 'auto', // 'auto' | 'full' | 'reduced'
  user: null, // the signed-in account, or null for a guest
  employerState: null, // a recruiter's employer state (approved, pending, ...) once known; it decides which tabs they get
  canInstall: false,
  updateReady: false,
});
