/**
 * 跃读 (YueDu) — Local Persistence Layer (IndexedDB with clean async API)
 * Zero login required: books, clozes, attempt history, and preferences persist locally.
 */

const DB_NAME = 'yuedu_db_v1';
const DB_VERSION = 1;

const STORES = {
  BOOKS: 'books',
  CLOZES: 'clozes',
  META: 'meta',
};

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.BOOKS)) {
        db.createObjectStore(STORES.BOOKS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORES.CLOZES)) {
        const store = db.createObjectStore(STORES.CLOZES, { keyPath: 'id' });
        store.createIndex('by_book', 'bookId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const transaction = db.transaction(storeName, mode);
        const store = transaction.objectStore(storeName);
        const request = fn(store);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      })
  );
}

/* ---------- Meta / Settings ---------- */

export async function getMeta(key, fallback = null) {
  const rec = await tx(STORES.META, 'readonly', (s) => s.get(key));
  return rec ? rec.value : fallback;
}

export async function setMeta(key, value) {
  return tx(STORES.META, 'readwrite', (s) => s.put({ key, value }));
}

export async function getSettings() {
  const saved = await getMeta('settings', {});
  return {
    inputMode: saved.inputMode || 'tiles', // 'type' | 'tiles'
    geminiApiKey: saved.geminiApiKey || '',
    soundEnabled: saved.soundEnabled !== false, // default true
  };
}

export async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await setMeta('settings', next);
  return next;
}

/* ---------- Books ---------- */

export async function getAllBooks() {
  const list = await tx(STORES.BOOKS, 'readonly', (s) => s.getAll());
  return list.sort((a, b) => (b.lastOpenedAt || b.createdAt || 0) - (a.lastOpenedAt || a.createdAt || 0));
}

export async function getBook(bookId) {
  return tx(STORES.BOOKS, 'readonly', (s) => s.get(bookId));
}

export async function saveBook(book) {
  return tx(STORES.BOOKS, 'readwrite', (s) => s.put(book));
}

export async function deleteBook(bookId) {
  await tx(STORES.BOOKS, 'readwrite', (s) => s.delete(bookId));
  const clozes = await getClozesForBook(bookId);
  for (const c of clozes) {
    await deleteCloze(c.id);
  }
}

/* ---------- Clozes & Mastery State ---------- */

export async function getAllClozes() {
  const list = await tx(STORES.CLOZES, 'readonly', (s) => s.getAll());
  return list.sort((a, b) => {
    if (a.bookId !== b.bookId) return a.bookId.localeCompare(b.bookId);
    if (a.chapterIndex !== b.chapterIndex) return a.chapterIndex - b.chapterIndex;
    if (a.paragraphIndex !== b.paragraphIndex) return a.paragraphIndex - b.paragraphIndex;
    return a.start - b.start;
  });
}

export async function getClozesForBook(bookId) {
  const all = await getAllClozes();
  return all.filter((c) => c.bookId === bookId);
}

export async function saveCloze(cloze) {
  return tx(STORES.CLOZES, 'readwrite', (s) => s.put(cloze));
}

export async function deleteCloze(clozeId) {
  return tx(STORES.CLOZES, 'readwrite', (s) => s.delete(clozeId));
}

/**
 * Compute visual mastery status for a cloze:
 * - 'gray'   : unattempted (0 attempts)
 * - 'yellow' : last attempt was wrong / "I don't know" / full hint reveal
 * - 'green1' : last attempt correct, total correctCount is 1 or 2
 * - 'green2' : last attempt correct, total correctCount >= 3 (deeper green)
 */
export function getClozeStatus(cloze) {
  if (!cloze || !cloze.lastResult) return 'gray';
  if (cloze.lastResult === 'wrong') return 'yellow';
  if ((cloze.correctCount || 0) >= 3) return 'green2';
  return 'green1';
}

export function getStatusLabel(status, cloze) {
  switch (status) {
    case 'gray':
      return 'New blank';
    case 'yellow':
      return (cloze?.correctCount || 0) > 0
        ? `Needs practice (${cloze.correctCount}× saved)`
        : 'Needs practice';
    case 'green1':
      return `Recalled ${cloze?.correctCount || 1}×`;
    case 'green2':
      return `Mastered ${cloze?.correctCount || 3}×`;
    default:
      return '';
  }
}

export async function recordClozeAttempt(cloze, { result, mode, hintsUsed = 0 }) {
  const isCorrect = result === 'correct';
  const updated = {
    ...cloze,
    correctCount: (cloze.correctCount || 0) + (isCorrect ? 1 : 0),
    wrongCount: (cloze.wrongCount || 0) + (isCorrect ? 0 : 1),
    lastResult: isCorrect ? 'correct' : 'wrong',
    lastAttemptAt: Date.now(),
    history: [
      ...(cloze.history || []),
      {
        timestamp: Date.now(),
        result: isCorrect ? 'correct' : 'wrong',
        mode,
        hintsUsed,
      },
    ],
  };
  await saveCloze(updated);
  return updated;
}

export function computeClozeStats(clozes) {
  const stats = { total: clozes.length, gray: 0, yellow: 0, green1: 0, green2: 0 };
  for (const c of clozes) {
    const st = getClozeStatus(c);
    stats[st] += 1;
  }
  return stats;
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}
