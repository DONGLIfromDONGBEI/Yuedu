/**
 * 跃读 (YueDu) — Supabase Cloud Sync Engine (Optional Sign-In + Two-Way Merge)
 * Guest Mode stays 100% local in IndexedDB. When signed in, books (including
 * uploaded EPUB/TXT), clozes, mastery counts, and deletions sync across Mac & iPhone.
 */

import {
  deleteBook as deleteLocalBook,
  deleteCloze as deleteLocalCloze,
  getAllBooks,
  getAllClozes,
  saveBook as saveLocalBook,
  saveCloze as saveLocalCloze,
} from './storage.js?v=1.6.1';

export const SUPABASE_URL = 'https://mgoxipwnkqktajpifzaz.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Z03d1PlX7K5Cj61ZSgGZIg_yj0MYK2l';
const SUPABASE_ESM_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm';

let supabasePromise = null;
let syncInFlight = null;

export async function getSupabaseClient() {
  if (!supabasePromise) {
    supabasePromise = import(SUPABASE_ESM_URL)
      .then(({ createClient }) =>
        createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
          auth: {
            persistSession: true,
            autoRefreshToken: true,
            detectSessionInUrl: true,
          },
        })
      )
      .catch((err) => {
        supabasePromise = null;
        throw err;
      });
  }
  return supabasePromise;
}

/* ---------- Auth Helpers ---------- */

export async function getCurrentUser() {
  const client = await getSupabaseClient();
  const { data, error } = await client.auth.getSession();
  if (error) return null;
  return data?.session?.user || null;
}

export async function subscribeAuthChanges(callback) {
  const client = await getSupabaseClient();
  const { data } = client.auth.onAuthStateChange((_event, session) => {
    callback(session?.user || null);
  });
  return () => data?.subscription?.unsubscribe?.();
}

export async function signInWithEmail(email, password) {
  const client = await getSupabaseClient();
  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw error;
  return data;
}

export async function signUpWithEmail(email, password) {
  const client = await getSupabaseClient();
  const redirectTo = window.location.origin + window.location.pathname;
  const { data, error } = await client.auth.signUp({
    email: email.trim(),
    password,
    options: { emailRedirectTo: redirectTo },
  });
  if (error) throw error;
  return data;
}

export async function signOutCloud() {
  const client = await getSupabaseClient();
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

/* ---------- Row Mappers ---------- */

function bookToRow(book, userId, deletedAt = null) {
  return {
    user_id: userId,
    id: book.id,
    title: book.title || 'Untitled Book',
    author: book.author || '',
    level: book.level || '',
    blurb: book.blurb || '',
    theme: book.theme || 'theme-orange',
    is_sample: Boolean(book.isSample),
    chapters: Array.isArray(book.chapters) ? book.chapters : [],
    last_chapter_index: Number(book.lastChapterIndex || 0),
    last_para_index: Number(book.lastParaIndex || 0),
    bookmarks: Array.isArray(book.bookmarks) ? book.bookmarks : [],
    created_at: Number(book.createdAt || Date.now()),
    last_opened_at: Number(book.lastOpenedAt || book.createdAt || Date.now()),
    deleted_at: deletedAt,
  };
}

function rowToBook(row) {
  return {
    id: row.id,
    title: row.title,
    author: row.author || '',
    level: row.level || '',
    blurb: row.blurb || '',
    theme: row.theme || 'theme-orange',
    isSample: Boolean(row.is_sample),
    chapters: Array.isArray(row.chapters) ? row.chapters : [],
    lastChapterIndex: Number(row.last_chapter_index || 0),
    lastParaIndex: Number(row.last_para_index || 0),
    bookmarks: Array.isArray(row.bookmarks) ? row.bookmarks : [],
    createdAt: Number(row.created_at || Date.now()),
    lastOpenedAt: Number(row.last_opened_at || row.created_at || Date.now()),
  };
}

function clozeToRow(cloze, userId, deletedAt = null) {
  return {
    user_id: userId,
    id: cloze.id,
    book_id: cloze.bookId,
    chapter_index: Number(cloze.chapterIndex || 0),
    paragraph_index: Number(cloze.paragraphIndex || 0),
    start_offset: Number(cloze.start || 0),
    end_offset: Number(cloze.end || 0),
    text: cloze.text || '',
    sentence_text: cloze.sentenceText || '',
    sentence_start: Number(cloze.sentenceStart || 0),
    sentence_end: Number(cloze.sentenceEnd || 0),
    correct_count: Number(cloze.correctCount || 0),
    wrong_count: Number(cloze.wrongCount || 0),
    last_result: cloze.lastResult === 'correct' || cloze.lastResult === 'wrong' ? cloze.lastResult : null,
    created_at: Number(cloze.createdAt || Date.now()),
    last_attempt_at: cloze.lastAttemptAt ? Number(cloze.lastAttemptAt) : null,
    history: Array.isArray(cloze.history) ? cloze.history : [],
    deleted_at: deletedAt,
  };
}

function rowToCloze(row) {
  return {
    id: row.id,
    bookId: row.book_id,
    chapterIndex: Number(row.chapter_index || 0),
    paragraphIndex: Number(row.paragraph_index || 0),
    start: Number(row.start_offset || 0),
    end: Number(row.end_offset || 0),
    text: row.text || '',
    sentenceText: row.sentence_text || '',
    sentenceStart: Number(row.sentence_start || 0),
    sentenceEnd: Number(row.sentence_end || 0),
    correctCount: Number(row.correct_count || 0),
    wrongCount: Number(row.wrong_count || 0),
    lastResult: row.last_result || null,
    createdAt: Number(row.created_at || Date.now()),
    lastAttemptAt: row.last_attempt_at ? Number(row.last_attempt_at) : null,
    history: Array.isArray(row.history) ? row.history : [],
  };
}

/**
 * Merge two versions of the same cloze without losing any recall history from either device.
 */
function mergeClozeRecords(localCloze, remoteCloze) {
  const byTs = new Map();
  for (const h of [...(remoteCloze.history || []), ...(localCloze.history || [])]) {
    if (!h || !h.timestamp) continue;
    const key = `${h.timestamp}_${h.result}_${h.mode || ''}`;
    if (!byTs.has(key)) byTs.set(key, h);
  }
  const mergedHistory = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);

  let correctCount = Math.max(localCloze.correctCount || 0, remoteCloze.correctCount || 0);
  let wrongCount = Math.max(localCloze.wrongCount || 0, remoteCloze.wrongCount || 0);
  let lastResult = localCloze.lastResult || remoteCloze.lastResult || null;
  let lastAttemptAt = Math.max(localCloze.lastAttemptAt || 0, remoteCloze.lastAttemptAt || 0) || null;

  if (mergedHistory.length > 0) {
    const histCorrect = mergedHistory.filter((h) => h.result === 'correct').length;
    const histWrong = mergedHistory.filter((h) => h.result === 'wrong').length;
    correctCount = Math.max(correctCount, histCorrect);
    wrongCount = Math.max(wrongCount, histWrong);
    const latest = mergedHistory[mergedHistory.length - 1];
    lastResult = latest.result;
    lastAttemptAt = latest.timestamp;
  } else if ((remoteCloze.lastAttemptAt || 0) > (localCloze.lastAttemptAt || 0)) {
    lastResult = remoteCloze.lastResult;
  }

  return {
    ...remoteCloze,
    ...localCloze,
    createdAt: Math.min(localCloze.createdAt || Date.now(), remoteCloze.createdAt || Date.now()),
    correctCount,
    wrongCount,
    lastResult,
    lastAttemptAt,
    history: mergedHistory,
  };
}

/* ---------- Full Two-Way Sync ---------- */

export async function syncAllWithCloud() {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const user = await getCurrentUser();
    if (!user) return { synced: false, reason: 'guest' };

    const client = await getSupabaseClient();
    const userId = user.id;

    // 1. Fetch remote books & clozes (including soft-deleted tombstones)
    const [remoteBooksRes, remoteClozesRes, localBooks, localClozes] = await Promise.all([
      client.from('yuedu_books').select('*').eq('user_id', userId),
      client.from('yuedu_clozes').select('*').eq('user_id', userId),
      getAllBooks(),
      getAllClozes(),
    ]);

    if (remoteBooksRes.error) throw remoteBooksRes.error;
    if (remoteClozesRes.error) throw remoteClozesRes.error;

    const remoteBookMap = new Map((remoteBooksRes.data || []).map((r) => [r.id, r]));
    const localBookMap = new Map(localBooks.map((b) => [b.id, b]));
    const booksToPush = [];
    let pulledBooks = 0;

    // 2. Reconcile books
    for (const [id, rRow] of remoteBookMap.entries()) {
      if (rRow.deleted_at) {
        if (localBookMap.has(id)) {
          await deleteLocalBook(id);
          localBookMap.delete(id);
        }
        continue;
      }

      const remoteBook = rowToBook(rRow);
      const localBook = localBookMap.get(id);

      if (!localBook) {
        await saveLocalBook(remoteBook);
        localBookMap.set(id, remoteBook);
        pulledBooks++;
      } else {
        // Keep the freshest reading position, paragraph index & bookmarks
        const localNewer = (localBook.lastOpenedAt || 0) > (remoteBook.lastOpenedAt || 0);
        const merged = localNewer
          ? { ...remoteBook, ...localBook }
          : { ...localBook, ...remoteBook };
        await saveLocalBook(merged);
        localBookMap.set(id, merged);
        const progressChanged =
          localBook.lastChapterIndex !== remoteBook.lastChapterIndex ||
          (localBook.lastParaIndex || 0) !== (remoteBook.lastParaIndex || 0) ||
          JSON.stringify(localBook.bookmarks || []) !== JSON.stringify(remoteBook.bookmarks || []);
        if (localNewer && progressChanged) {
          booksToPush.push(bookToRow(merged, userId, null));
        }
      }
    }

    // Push any local-only books (including uploaded EPUBs/TXTs!) up to Supabase
    for (const [id, localBook] of localBookMap.entries()) {
      if (!remoteBookMap.has(id)) {
        booksToPush.push(bookToRow(localBook, userId, null));
      }
    }

    // Upload books in small batches (EPUB jsonb can be a few hundred KB each)
    for (const row of booksToPush) {
      const { error } = await client.from('yuedu_books').upsert(row, { onConflict: 'user_id,id' });
      if (error) throw error;
    }

    // 3. Reconcile clozes
    const remoteClozeMap = new Map((remoteClozesRes.data || []).map((r) => [r.id, r]));
    const localClozeMap = new Map(localClozes.map((c) => [c.id, c]));
    const clozesToPush = [];
    let pulledClozes = 0;

    for (const [id, rRow] of remoteClozeMap.entries()) {
      if (rRow.deleted_at) {
        if (localClozeMap.has(id)) {
          await deleteLocalCloze(id);
          localClozeMap.delete(id);
        }
        continue;
      }

      // Skip orphan clozes whose parent book was deleted
      if (!localBookMap.has(rRow.book_id)) continue;

      const remoteCloze = rowToCloze(rRow);
      const localCloze = localClozeMap.get(id);

      if (!localCloze) {
        await saveLocalCloze(remoteCloze);
        localClozeMap.set(id, remoteCloze);
        pulledClozes++;
      } else {
        const merged = mergeClozeRecords(localCloze, remoteCloze);
        await saveLocalCloze(merged);
        localClozeMap.set(id, merged);
        const changedVsRemote =
          merged.correctCount !== remoteCloze.correctCount ||
          merged.wrongCount !== remoteCloze.wrongCount ||
          merged.lastResult !== remoteCloze.lastResult ||
          merged.history.length !== (remoteCloze.history || []).length;
        if (changedVsRemote) {
          clozesToPush.push(clozeToRow(merged, userId, null));
        }
      }
    }

    for (const [id, localCloze] of localClozeMap.entries()) {
      if (!remoteClozeMap.has(id) && localBookMap.has(localCloze.bookId)) {
        clozesToPush.push(clozeToRow(localCloze, userId, null));
      }
    }

    if (clozesToPush.length > 0) {
      const { error } = await client.from('yuedu_clozes').upsert(clozesToPush, { onConflict: 'user_id,id' });
      if (error) throw error;
    }

    return {
      synced: true,
      pushedBooks: booksToPush.length,
      pulledBooks,
      pushedClozes: clozesToPush.length,
      pulledClozes,
      syncedAt: Date.now(),
    };
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}

/* ---------- Real-Time Incremental Push Helpers ---------- */

export async function pushBookToCloud(book) {
  const user = await getCurrentUser();
  if (!user) return false;
  const client = await getSupabaseClient();
  const { error } = await client
    .from('yuedu_books')
    .upsert(bookToRow(book, user.id, null), { onConflict: 'user_id,id' });
  if (error) throw error;
  return true;
}

/**
 * Lightweight 50-byte progress update (avoids re-uploading full book chapters JSONB
 * on every chapter switch or book open over mobile networks!).
 */
export async function updateBookProgressInCloud(book) {
  const user = await getCurrentUser();
  if (!user) return false;
  const client = await getSupabaseClient();
  const { data, error } = await client
    .from('yuedu_books')
    .update({
      last_chapter_index: Number(book.lastChapterIndex || 0),
      last_para_index: Number(book.lastParaIndex || 0),
      bookmarks: Array.isArray(book.bookmarks) ? book.bookmarks : [],
      last_opened_at: Number(book.lastOpenedAt || Date.now()),
    })
    .eq('user_id', user.id)
    .eq('id', book.id)
    .select('id');
  if (error) throw error;
  // If book isn't in cloud yet, fall back to full upsert once
  if (!data || data.length === 0) {
    return pushBookToCloud(book);
  }
  return true;
}

export async function softDeleteBookInCloud(bookId) {
  const user = await getCurrentUser();
  if (!user) return false;
  const client = await getSupabaseClient();
  const nowIso = new Date().toISOString();
  await client
    .from('yuedu_clozes')
    .update({ deleted_at: nowIso })
    .eq('user_id', user.id)
    .eq('book_id', bookId);
  const { error } = await client
    .from('yuedu_books')
    .update({ deleted_at: nowIso })
    .eq('user_id', user.id)
    .eq('id', bookId);
  if (error) throw error;
  return true;
}

export async function pushClozeToCloud(cloze, parentBook = null) {
  const user = await getCurrentUser();
  if (!user) return false;
  const client = await getSupabaseClient();
  const { error } = await client
    .from('yuedu_clozes')
    .upsert(clozeToRow(cloze, user.id, null), { onConflict: 'user_id,id' });
  if (error) {
    // If parent book hasn't been pushed yet (FK violation), push book first then retry
    if (parentBook && error.code === '23503') {
      await pushBookToCloud(parentBook);
      const retry = await client
        .from('yuedu_clozes')
        .upsert(clozeToRow(cloze, user.id, null), { onConflict: 'user_id,id' });
      if (retry.error) throw retry.error;
      return true;
    }
    throw error;
  }
  return true;
}

export async function softDeleteClozeInCloud(clozeId) {
  const user = await getCurrentUser();
  if (!user) return false;
  const client = await getSupabaseClient();
  const { error } = await client
    .from('yuedu_clozes')
    .update({ deleted_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .eq('id', clozeId);
  if (error) throw error;
  return true;
}
