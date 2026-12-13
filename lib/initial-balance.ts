const storageKey = "karman:initial-balance";

export function readInitialBalance(): number | null {
  try {
    const stored = window.localStorage.getItem(storageKey);
    if (stored === null || !/^\d{1,11}$/.test(stored)) return null;
    return Number(stored);
  } catch {
    return null;
  }
}

export function subscribeToInitialBalance(callback: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) callback();
  }

  window.addEventListener("storage", onStorage);
  return () => window.removeEventListener("storage", onStorage);
}
