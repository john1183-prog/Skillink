import { store } from './state.js';

// Install prompt, service worker registration, and the update flow.
// Updates are never applied silently: a new worker waits until the person taps Reload,
// so an exam in progress is never swapped out from under them.
let installEvent = null;
let registration = null;

export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    installEvent = e;
    store.set({ canInstall: true });
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    store.set({ canInstall: false });
  });

  if ('serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      reloading = true;
      location.reload();
    });
    navigator.serviceWorker.register('/sw.js').then(watch).catch(() => {});
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

function watch(reg) {
  registration = reg;
  const check = () => {
    if (reg.waiting && navigator.serviceWorker.controller) store.set({ updateReady: true });
  };
  check();
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    if (!worker) return;
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') check();
    });
  });
}

export function applyUpdate() {
  if (registration && registration.waiting) registration.waiting.postMessage({ type: 'SKIP_WAITING' });
}

export async function promptInstall() {
  if (!installEvent) return false;
  installEvent.prompt();
  const { outcome } = await installEvent.userChoice;
  installEvent = null;
  store.set({ canInstall: false });
  return outcome === 'accepted';
}
