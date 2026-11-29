import type { Draft } from "./editor/editor";

// IndexedDB, not localStorage: a few full-size screenshots exceed its ~5MB cap.
const DB = "fast-share-drafts";
const STORE = "kv";
const KEY = "drafts";

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) {
    return dbPromise;
  }
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        dbPromise = null;
      };
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });
  return dbPromise;
}

async function run<T>(
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const request = action(db.transaction(STORE, mode).objectStore(STORE));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

let timer = 0;
let pendingDraftsToFlush: Draft[] | null = null;
let lifecycleBound = false;

function commitNow(drafts: Draft[]): void {
  const snapshot = structuredClone(drafts);
  const write =
    snapshot.length > 0
      ? run("readwrite", (s) => s.put(snapshot, KEY))
      : run("readwrite", (s) => s.delete(KEY));
  void write.catch(() => {});
}

function bindLifecycleFlush(): void {
  if (lifecycleBound || typeof window === "undefined") {
    return;
  }
  lifecycleBound = true;
  const flush = (): void => {
    if (pendingDraftsToFlush !== null) {
      const next = pendingDraftsToFlush;
      pendingDraftsToFlush = null;
      window.clearTimeout(timer);
      timer = 0;
      commitNow(next);
    }
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      flush();
    }
  });
}

export function saveDrafts(drafts: Draft[]): void {
  bindLifecycleFlush();
  window.clearTimeout(timer);
  timer = 0;
  // Clearing after send/discard happens immediately so closing the app cannot resurrect sent drafts.
  if (drafts.length === 0) {
    pendingDraftsToFlush = null;
    commitNow([]);
    return;
  }
  pendingDraftsToFlush = drafts;
  timer = window.setTimeout(() => {
    timer = 0;
    const next = pendingDraftsToFlush;
    pendingDraftsToFlush = null;
    if (next) {
      commitNow(next);
    }
  }, 300);
}

export async function loadDrafts(): Promise<Draft[]> {
  try {
    const saved = await run<Draft[] | undefined>("readonly", (s) => s.get(KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}
