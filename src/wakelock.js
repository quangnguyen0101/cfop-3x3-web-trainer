// Screen Wake Lock helper: keeps the phone/computer screen awake while the timer is in use.
let wakeLock = null;
let wantLock = false;
let pendingRequest = null;

export function isWakeLockSupported() {
  try {
    if (typeof navigator === 'undefined' || typeof document === 'undefined') return false;
    const wl = navigator.wakeLock;
    return !!(wl && typeof wl.request === 'function');
  } catch {
    return false;
  }
}

export function isWakeLockHeld() {
  return !!(wakeLock && !wakeLock.released);
}

async function releaseCurrent() {
  const lock = wakeLock;
  wakeLock = null;
  if (lock) {
    try { await lock.release(); } catch {}
  }
}

async function requestLock() {
  if (!isWakeLockSupported() || !wantLock) return false;
  if (wakeLock && !wakeLock.released) return true;
  if (pendingRequest) return pendingRequest;
  if (document.visibilityState !== 'visible') return false;

  pendingRequest = (async () => {
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (!wantLock) {
        try { await lock.release(); } catch {}
        return false;
      }
      wakeLock = lock;
      lock.addEventListener('release', () => {
        if (wakeLock === lock) wakeLock = null;
      });
      return true;
    } catch {
      return false;
    } finally {
      pendingRequest = null;
    }
  })();
  return pendingRequest;
}

export function setWakeLock(shouldHold) {
  wantLock = !!shouldHold;
  if (!wantLock) {
    return releaseCurrent().then(() => false);
  }
  return requestLock();
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && wantLock) requestLock();
  });
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', () => {
      releaseCurrent();
    });
  }
}
