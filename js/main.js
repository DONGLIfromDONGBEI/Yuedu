/**
 * 跃读 (YueDu) — Main Application Bootstrap, Router & Optional Cloud Sync
 */

import {
  deleteBook,
  deleteCloze,
  generateId,
  getAllBooks,
  getAllClozes,
  getMeta,
  getSettings,
  recordClozeAttempt,
  saveBook,
  saveCloze,
  saveSettings,
  setMeta,
} from './storage.js?v=1.6.1';
import {
  getCurrentUser,
  pushBookToCloud,
  pushClozeToCloud,
  signInWithEmail,
  signOutCloud,
  signUpWithEmail,
  softDeleteBookInCloud,
  softDeleteClozeInCloud,
  subscribeAuthChanges,
  syncAllWithCloud,
  updateBookProgressInCloud,
} from './cloudSync.js?v=1.6.1';
import { SAMPLE_BOOKS, buildStarterClozes } from './sampleBooks.js?v=1.6.1';
import { parseUploadedBook } from './epubParser.js?v=1.6.1';
import { renderLibraryView } from './components/libraryView.js?v=1.6.1';
import { ReaderController } from './components/readerView.js?v=1.6.1';
import { ReviewController } from './components/reviewView.js?v=1.6.1';
import { openLookupSheet } from './components/lookupSheet.js?v=1.6.1';
import { setSoundEnabled } from './soundEffects.js?v=1.6.1';

const state = {
  view: 'library', // 'library' | 'reader' | 'review'
  books: [],
  clozes: [],
  settings: { inputMode: 'tiles', geminiApiKey: '', soundEnabled: true },
  activeBookId: null,
  activeChapterIndex: 0,
  activeParaIndex: 0,
  reviewBookId: null,
  activeController: null,
  cloudUser: null,
  syncStatus: 'guest', // 'guest' | 'syncing' | 'synced' | 'error'
  lastSyncedAt: null,
};

let lastAutoSyncTs = 0;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, tone = 'dark') {
  const root = document.querySelector('#toast-root');
  if (!root) return;
  const el = document.createElement('div');
  el.className = `toast ${tone === 'green' ? 'green' : tone === 'orange' ? 'orange' : ''}`;
  el.textContent = message;
  root.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity 0.25s ease';
    setTimeout(() => el.remove(), 260);
  }, 2800);
}

async function seedInitialDataIfNeeded() {
  const seeded = await getMeta('seeded_v1', false);
  if (seeded) return;

  for (const book of SAMPLE_BOOKS) {
    await saveBook(book);
  }
  const starterClozes = buildStarterClozes();
  for (const c of starterClozes) {
    await saveCloze(c);
  }
  await setMeta('seeded_v1', true);
}

async function refreshData() {
  state.books = await getAllBooks();
  state.clozes = await getAllClozes();
  state.settings = await getSettings();
  setSoundEnabled(state.settings.soundEnabled);
}

function updateSyncPillUI() {
  const pill = document.querySelector('#nav-sync-pill');
  if (!pill) return;

  pill.classList.remove('synced', 'syncing');
  if (!state.cloudUser) {
    pill.innerHTML = `<span class="sync-dot"></span><span>Sync</span>`;
    pill.title = 'Sign in to sync books & blanks across Mac and iPhone';
    return;
  }
  if (state.syncStatus === 'syncing') {
    pill.classList.add('syncing');
    pill.innerHTML = `<span>↻</span><span>Syncing…</span>`;
    pill.title = 'Syncing with Supabase cloud…';
    return;
  }
  if (state.syncStatus === 'error') {
    pill.innerHTML = `<span class="sync-dot"></span><span>Retry Sync</span>`;
    pill.title = 'Sync hit a snag — tap to retry';
    return;
  }
  pill.classList.add('synced');
  pill.innerHTML = `<span class="sync-dot"></span><span>Synced</span>`;
  pill.title = `Synced as ${state.cloudUser.email}`;
}

async function runCloudSync({ silent = false, rerenderAfter = true } = {}) {
  if (!state.cloudUser) return null;
  state.syncStatus = 'syncing';
  updateSyncPillUI();

  try {
    const result = await syncAllWithCloud();
    state.syncStatus = 'synced';
    state.lastSyncedAt = result?.syncedAt || Date.now();
    lastAutoSyncTs = Date.now();
    await refreshData();
    updateNavBadge();
    updateSyncPillUI();

    if (rerenderAfter) {
      // If user is on shelf, re-render cleanly; if in reader/review, update live clozes without disrupting drawer
      if (state.view === 'library') {
        renderApp();
      } else {
        const activeBookStillExists = state.books.some((b) => b.id === state.activeBookId);
        if (state.view === 'reader' && !activeBookStillExists) {
          navigate('library');
        } else {
          state.activeController?.updateClozes?.(state.clozes);
        }
      }
    }

    if (!silent && result?.synced) {
      const changes = (result.pushedBooks || 0) + (result.pulledBooks || 0) + (result.pushedClozes || 0) + (result.pulledClozes || 0);
      if (changes > 0) {
        const parts = [];
        if (result.pushedBooks) parts.push(`↑${result.pushedBooks} book${result.pushedBooks > 1 ? 's' : ''}`);
        if (result.pulledBooks) parts.push(`↓${result.pulledBooks} book${result.pulledBooks > 1 ? 's' : ''}`);
        if (result.pushedClozes) parts.push(`↑${result.pushedClozes} blank${result.pushedClozes > 1 ? 's' : ''}`);
        if (result.pulledClozes) parts.push(`↓${result.pulledClozes} blank${result.pulledClozes > 1 ? 's' : ''}`);
        showToast(`Cloud synced (${parts.join(' · ')})`, 'green');
      } else {
        showToast('Everything is up to date across your devices!', 'green');
      }
    }
    return result;
  } catch (err) {
    console.warn('Cloud sync failed:', err);
    state.syncStatus = 'error';
    updateSyncPillUI();
    if (!silent) {
      showToast(err?.message || 'Cloud sync failed — saved locally.', 'orange');
    }
    return null;
  }
}

/* ---------- Cloud Sync / Optional Sign-In Modal ---------- */

function openSyncModal() {
  document.querySelector('#yuedu-sync-backdrop')?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'yuedu-sync-backdrop';
  backdrop.className = 'sheet-backdrop';
  backdrop.style.alignItems = 'center';

  let authMode = 'signin'; // 'signin' | 'signup'
  let busy = false;
  let alertMsg = null; // { type: 'error'|'success', text: string }

  const close = () => backdrop.remove();

  const renderModal = () => {
    if (state.cloudUser) {
      const timeStr = state.lastSyncedAt
        ? new Date(state.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : 'Just now';

      backdrop.innerHTML = `
        <div class="modal-card" role="dialog" aria-modal="true" aria-label="Cloud Sync">
          <div class="lookup-header" style="margin-bottom:14px;">
            <div>
              <h3 style="margin:0;font-size:20px;font-weight:800;">☁ Cloud Sync</h3>
              <p style="margin:4px 0 0;font-size:13px;color:var(--ink-muted);">Your Mac &amp; iPhone share the same library.</p>
            </div>
            <button class="lookup-close" id="sync-close-btn" aria-label="Close">✕</button>
          </div>

          <div class="sync-account-card">
            <div style="font-size:12px;font-weight:800;color:var(--green-700);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:4px;">
              Connected Account
            </div>
            <div style="font-size:15px;font-weight:800;color:var(--ink-primary);word-break:break-all;">
              ${escapeHtml(state.cloudUser.email || 'Signed in')}
            </div>
            <div style="font-size:12.5px;color:var(--ink-secondary);margin-top:6px;">
              ${state.books.length} books · ${state.clozes.length} blanks · Last synced: ${escapeHtml(timeStr)}
            </div>
          </div>

          ${
            alertMsg
              ? `<div class="auth-alert ${alertMsg.type}">${escapeHtml(alertMsg.text)}</div>`
              : ''
          }

          <div style="display:flex;gap:10px;justify-content:space-between;flex-wrap:wrap;">
            <button type="button" class="btn-soft" id="sync-signout-btn" ${busy ? 'disabled' : ''}>
              Sign Out
            </button>
            <button type="button" class="btn-green" id="sync-now-btn" ${busy ? 'disabled' : ''}>
              ${busy ? 'Syncing…' : '↻ Sync Now'}
            </button>
          </div>
        </div>
      `;

      backdrop.querySelector('#sync-close-btn')?.addEventListener('click', close);
      backdrop.querySelector('#sync-now-btn')?.addEventListener('click', async () => {
        busy = true;
        alertMsg = null;
        renderModal();
        const res = await runCloudSync({ silent: false, rerenderAfter: true });
        busy = false;
        if (res?.synced) {
          alertMsg = { type: 'success', text: 'Synced! All uploaded books and blanks are up to date.' };
        } else {
          alertMsg = { type: 'error', text: 'Could not reach Supabase right now. Your changes stay safe locally.' };
        }
        renderModal();
      });
      backdrop.querySelector('#sync-signout-btn')?.addEventListener('click', async () => {
        busy = true;
        renderModal();
        try {
          await signOutCloud();
          state.cloudUser = null;
          state.syncStatus = 'guest';
          updateSyncPillUI();
          close();
          showToast('Signed out — back to local Guest Mode.');
        } catch (err) {
          busy = false;
          alertMsg = { type: 'error', text: err?.message || 'Sign out failed.' };
          renderModal();
        }
      });
      return;
    }

    // Signed out (Guest Mode)
    backdrop.innerHTML = `
      <div class="modal-card" role="dialog" aria-modal="true" aria-label="Sign in to Cloud Sync">
        <div class="lookup-header" style="margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:20px;font-weight:800;">☁ Sync Mac &amp; iPhone</h3>
            <p style="margin:4px 0 0;font-size:13px;color:var(--ink-muted);">
              Optional — Guest Mode works offline. Sign in to sync uploaded books &amp; blanks across devices.
            </p>
          </div>
          <button class="lookup-close" id="sync-close-btn" aria-label="Close">✕</button>
        </div>

        <div class="auth-tabs" role="tablist">
          <button type="button" class="auth-tab ${authMode === 'signin' ? 'active' : ''}" data-auth-tab="signin">
            Sign In
          </button>
          <button type="button" class="auth-tab ${authMode === 'signup' ? 'active' : ''}" data-auth-tab="signup">
            Create Account
          </button>
        </div>

        ${
          alertMsg
            ? `<div class="auth-alert ${alertMsg.type}">${escapeHtml(alertMsg.text)}</div>`
            : ''
        }

        <form id="sync-auth-form">
          <div style="margin-bottom:12px;">
            <label class="field-label" for="sync-email">Email</label>
            <input type="email" id="sync-email" class="field-input" placeholder="you@example.com" required autocomplete="email" />
          </div>
          <div style="margin-bottom:16px;">
            <label class="field-label" for="sync-password">Password</label>
            <input type="password" id="sync-password" class="field-input" placeholder="${
              authMode === 'signup' ? 'At least 6 characters' : 'Your password'
            }" minlength="6" required autocomplete="${authMode === 'signup' ? 'new-password' : 'current-password'}" />
          </div>

          <button type="submit" class="btn-primary" style="width:100%;" ${busy ? 'disabled' : ''}>
            ${
              busy
                ? 'Connecting…'
                : authMode === 'signin'
                ? 'Sign In & Sync Now'
                : 'Create Free Account & Sync'
            }
          </button>
        </form>

        <p class="field-hint" style="margin-top:12px;text-align:center;">
          Any books &amp; blanks already saved in this browser will automatically upload and merge when you sign in.
        </p>
      </div>
    `;

    backdrop.querySelector('#sync-close-btn')?.addEventListener('click', close);
    backdrop.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        authMode = btn.getAttribute('data-auth-tab');
        alertMsg = null;
        renderModal();
      });
    });

    backdrop.querySelector('#sync-auth-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = backdrop.querySelector('#sync-email')?.value.trim() || '';
      const password = backdrop.querySelector('#sync-password')?.value || '';
      if (!email || password.length < 6) return;

      busy = true;
      alertMsg = null;
      renderModal();

      try {
        if (authMode === 'signin') {
          const data = await signInWithEmail(email, password);
          state.cloudUser = data.user;
          updateSyncPillUI();
          await runCloudSync({ silent: false, rerenderAfter: true });
          close();
        } else {
          const data = await signUpWithEmail(email, password);
          if (data.session && data.user) {
            state.cloudUser = data.user;
            updateSyncPillUI();
            await runCloudSync({ silent: false, rerenderAfter: true });
            close();
          } else {
            busy = false;
            authMode = 'signin';
            alertMsg = {
              type: 'success',
              text: 'Account created! Check your inbox for the confirmation email, then sign in here.',
            };
            renderModal();
          }
        }
      } catch (err) {
        busy = false;
        alertMsg = { type: 'error', text: err?.message || 'Authentication failed. Please check your email and password.' };
        renderModal();
      }
    });
  };

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });

  document.body.appendChild(backdrop);
  renderModal();
}

/* ---------- Settings Modal ---------- */

function openSettingsModal() {
  document.querySelector('#yuedu-settings-backdrop')?.remove();
  const backdrop = document.createElement('div');
  backdrop.id = 'yuedu-settings-backdrop';
  backdrop.className = 'sheet-backdrop';
  backdrop.style.alignItems = 'center';

  backdrop.innerHTML = `
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="Settings">
      <div class="lookup-header" style="margin-bottom:16px;">
        <div>
          <h3 style="margin:0;font-size:20px;font-weight:800;">跃读 Settings <span style="font-size:12px;font-weight:700;color:var(--orange-600);">v1.6.1</span></h3>
          <p style="margin:4px 0 0;font-size:13px;color:var(--ink-muted);">Local IndexedDB storage + optional Supabase cloud sync.</p>
        </div>
        <button class="lookup-close" id="settings-close-btn" aria-label="Close">✕</button>
      </div>

      <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;border-radius:14px;background:var(--bg-canvas);border:1px solid var(--border-soft);margin-bottom:16px;">
        <div>
          <div style="font-size:14px;font-weight:700;color:var(--ink-primary);">🔊 Sound Effects</div>
          <div style="font-size:12px;color:var(--ink-muted);">Soft tile clicks, correct chimes, and gentle miss feedback</div>
        </div>
        <label class="toggle-switch">
          <input type="checkbox" id="sound-enabled-toggle" ${state.settings.soundEnabled ? 'checked' : ''} />
          <span class="toggle-slider"></span>
        </label>
      </div>

      <div style="margin-bottom:18px;">
        <label class="field-label" for="gemini-key-input">Optional Gemini API Key (AI Contextual Lookup)</label>
        <input
          type="password"
          id="gemini-key-input"
          class="field-input"
          placeholder="AIza... (optional)"
          value="${state.settings.geminiApiKey ? escapeHtml(state.settings.geminiApiKey) : ''}"
        />
        <p class="field-hint">
          Built-in plain-English glossary &amp; free live dictionary already work out of the box. Add a Gemini key only if you want AI-tailored plain-English explanations for custom idioms in uploaded books. Stored only in your browser.
        </p>
      </div>

      <div style="display:flex;justify-content:flex-end;gap:10px;">
        <button type="button" class="btn-soft" id="settings-cancel-btn">Cancel</button>
        <button type="button" class="btn-primary" id="settings-save-btn">Save Settings</button>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  const close = () => backdrop.remove();
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('#settings-close-btn')?.addEventListener('click', close);
  backdrop.querySelector('#settings-cancel-btn')?.addEventListener('click', close);
  backdrop.querySelector('#settings-save-btn')?.addEventListener('click', async () => {
    const key = backdrop.querySelector('#gemini-key-input')?.value.trim() || '';
    const soundEnabled = Boolean(backdrop.querySelector('#sound-enabled-toggle')?.checked);
    state.settings = await saveSettings({ geminiApiKey: key, soundEnabled });
    setSoundEnabled(soundEnabled);
    close();
    showToast('Settings saved.', 'green');
  });
}

/* ---------- Topbar & Navigation ---------- */

function renderTopbar(appEl) {
  const totalClozes = state.clozes.length;
  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `
    <div class="topbar-inner">
      <button type="button" class="brand" id="nav-brand-home" aria-label="Go to Library">
        <div class="brand-mark">跃</div>
        <div class="brand-text">
          <span class="brand-name">跃读 <span class="brand-en">YueDu</span></span>
          <span class="brand-sub">Leap Into English</span>
        </div>
      </button>

      <nav class="topbar-nav" aria-label="Main navigation">
        <button type="button" class="nav-pill ${state.view === 'library' ? 'active' : ''}" id="nav-library">
          Shelf
        </button>
        <button type="button" class="nav-pill ${state.view === 'review' ? 'active' : ''}" id="nav-review">
          <span>Review</span>
          <span class="nav-badge" id="nav-review-badge">${totalClozes}</span>
        </button>
        <button type="button" class="sync-pill" id="nav-sync-pill" aria-label="Cloud Sync">
          <span class="sync-dot"></span><span>Sync</span>
        </button>
        <button type="button" class="icon-btn" id="nav-settings" title="Settings" aria-label="Settings">
          ⚙
        </button>
      </nav>
    </div>
  `;

  header.querySelector('#nav-brand-home')?.addEventListener('click', () => navigate('library'));
  header.querySelector('#nav-library')?.addEventListener('click', () => navigate('library'));
  header.querySelector('#nav-review')?.addEventListener('click', () => navigate('review', { reviewBookId: null }));
  header.querySelector('#nav-sync-pill')?.addEventListener('click', openSyncModal);
  header.querySelector('#nav-settings')?.addEventListener('click', openSettingsModal);

  appEl.appendChild(header);
  updateSyncPillUI();
}

function updateNavBadge() {
  const badge = document.querySelector('#nav-review-badge');
  if (badge) badge.textContent = String(state.clozes.length);
}

/* ---------- Mutations (Local-First + Background Cloud Sync) ---------- */

function runBackgroundPush(taskFn) {
  if (!state.cloudUser) return;
  state.syncStatus = 'syncing';
  updateSyncPillUI();
  taskFn()
    .then(() => {
      state.syncStatus = 'synced';
      state.lastSyncedAt = Date.now();
      updateSyncPillUI();
    })
    .catch((err) => {
      console.warn('Background cloud push failed:', err);
      state.syncStatus = 'error';
      updateSyncPillUI();
    });
}

async function handleCreateCloze(payload) {
  const cloze = {
    id: generateId('cloze'),
    ...payload,
    createdAt: Date.now(),
    correctCount: 0,
    wrongCount: 0,
    lastResult: null,
    history: [],
  };
  await saveCloze(cloze);
  state.clozes = await getAllClozes();
  updateNavBadge();
  state.activeController?.updateClozes?.(state.clozes);

  const parentBook = state.books.find((b) => b.id === cloze.bookId) || null;
  runBackgroundPush(() => pushClozeToCloud(cloze, parentBook));
  return cloze;
}

async function handleRemoveCloze(clozeId) {
  await deleteCloze(clozeId);
  state.clozes = await getAllClozes();
  updateNavBadge();
  state.activeController?.updateClozes?.(state.clozes);

  runBackgroundPush(() => softDeleteClozeInCloud(clozeId));
}

async function handleSubmitAttempt(cloze, attempt) {
  const updated = await recordClozeAttempt(cloze, attempt);
  state.clozes = state.clozes.map((c) => (c.id === updated.id ? updated : c));
  updateNavBadge();

  const parentBook = state.books.find((b) => b.id === updated.bookId) || null;
  runBackgroundPush(() => pushClozeToCloud(updated, parentBook));
  return updated;
}

async function handleUploadFile(file) {
  try {
    showToast(`Importing “${file.name}”…`, 'orange');
    const book = await parseUploadedBook(file);
    await saveBook(book);
    state.books = await getAllBooks();

    if (state.cloudUser) {
      runBackgroundPush(async () => {
        await pushBookToCloud(book);
        showToast(`Synced “${book.title}” to cloud!`, 'green');
      });
    } else {
      showToast(`Added “${book.title}” (${book.chapters.length} chapters)!`, 'green');
    }

    navigate('reader', { bookId: book.id, chapterIndex: 0 });
  } catch (err) {
    showToast(err?.message || 'Could not import this file.', 'orange');
  }
}

async function handleDeleteBook(bookId) {
  await deleteBook(bookId);
  await refreshData();
  showToast('Book removed from your shelf.');
  renderApp();

  runBackgroundPush(() => softDeleteBookInCloud(bookId));
}

function handleLookup(text, sentenceContext, opts = {}) {
  openLookupSheet({
    text,
    sentenceContext,
    geminiApiKey: state.settings.geminiApiKey,
    canCloze: opts.canCloze ?? true,
    onCloze: opts.onCloze,
  });
}

async function navigate(view, params = {}) {
  state.activeController?.destroy?.();
  state.activeController = null;

  state.view = view;
  if (view === 'reader' && params.bookId) {
    state.activeBookId = params.bookId;
    const book = state.books.find((b) => b.id === params.bookId);
    if (book) {
      state.activeChapterIndex =
        typeof params.chapterIndex === 'number' ? params.chapterIndex : book.lastChapterIndex || 0;
      state.activeParaIndex =
        typeof params.paraIndex === 'number' ? params.paraIndex : book.lastParaIndex || 0;
      book.lastOpenedAt = Date.now();
      await saveBook(book);
      runBackgroundPush(() => updateBookProgressInCloud(book));
    }
  }
  if (view === 'review') {
    state.reviewBookId = params.reviewBookId || null;
  }

  renderApp();
  window.scrollTo({ top: 0 });
}

function renderApp() {
  const appEl = document.querySelector('#app');
  if (!appEl) return;

  state.activeController?.destroy?.();
  state.activeController = null;
  appEl.innerHTML = '';

  renderTopbar(appEl);

  const viewMount = document.createElement('div');
  viewMount.id = 'view-mount';
  appEl.appendChild(viewMount);

  if (state.view === 'library') {
    renderLibraryView(viewMount, {
      books: state.books,
      clozes: state.clozes,
      onOpenBook: (bookId) => navigate('reader', { bookId }),
      onOpenReview: (bookId) => navigate('review', { reviewBookId: bookId }),
      onUploadFile: handleUploadFile,
      onDeleteBook: handleDeleteBook,
    });
    return;
  }

  if (state.view === 'reader') {
    const book = state.books.find((b) => b.id === state.activeBookId) || state.books[0];
    if (!book) {
      navigate('library');
      return;
    }

    const reader = new ReaderController(viewMount, {
      book,
      clozes: state.clozes,
      chapterIndex: state.activeChapterIndex,
      initialParaIndex: state.activeParaIndex,
      inputMode: state.settings.inputMode,
      onBack: () => navigate('library'),
      onProgressChange: async (chIdx, paraIdx) => {
        state.activeChapterIndex = chIdx;
        state.activeParaIndex = paraIdx;
        book.lastChapterIndex = chIdx;
        book.lastParaIndex = paraIdx;
        book.lastOpenedAt = Date.now();
        await saveBook(book);
        runBackgroundPush(() => updateBookProgressInCloud(book));
      },
      onBookmarksChange: async (bookmarks) => {
        book.bookmarks = bookmarks;
        book.lastOpenedAt = Date.now();
        await saveBook(book);
        runBackgroundPush(() => updateBookProgressInCloud(book));
      },
      onOpenReview: (bookId) => navigate('review', { reviewBookId: bookId }),
      onCreateCloze: handleCreateCloze,
      onRemoveCloze: handleRemoveCloze,
      onSubmitAttempt: handleSubmitAttempt,
      onLookup: handleLookup,
      onModeChange: async (mode) => {
        state.settings = await saveSettings({ inputMode: mode });
      },
      onToggleSound: async (nextVal) => {
        state.settings = await saveSettings({ soundEnabled: nextVal });
        setSoundEnabled(nextVal);
      },
      showToast,
    });
    state.activeController = reader;
    reader.mount();
    return;
  }

  if (state.view === 'review') {
    const review = new ReviewController(viewMount, {
      books: state.books,
      clozes: state.clozes,
      initialBookId: state.reviewBookId,
      inputMode: state.settings.inputMode,
      onBack: () => navigate('library'),
      onOpenBookChapter: (bookId, chapterIndex, paraIndex = 0) =>
        navigate('reader', { bookId, chapterIndex, paraIndex }),
      onSubmitAttempt: handleSubmitAttempt,
      onRemoveCloze: handleRemoveCloze,
      onLookup: handleLookup,
      onModeChange: async (mode) => {
        state.settings = await saveSettings({ inputMode: mode });
      },
      onToggleSound: async (nextVal) => {
        state.settings = await saveSettings({ soundEnabled: nextVal });
        setSoundEnabled(nextVal);
      },
      showToast,
    });
    state.activeController = review;
    review.mount();
  }
}

async function boot() {
  try {
    await seedInitialDataIfNeeded();
    await refreshData();
    renderApp();

    // Initialize optional Supabase session non-blockingly so local reading works even offline
    try {
      state.cloudUser = await getCurrentUser();
      if (state.cloudUser) {
        updateSyncPillUI();
        await runCloudSync({ silent: true, rerenderAfter: true });
      }

      await subscribeAuthChanges((user) => {
        const prevId = state.cloudUser?.id || null;
        const nextId = user?.id || null;
        state.cloudUser = user;
        if (!user) {
          state.syncStatus = 'guest';
          updateSyncPillUI();
        } else if (prevId !== nextId) {
          updateSyncPillUI();
          runCloudSync({ silent: true, rerenderAfter: true });
        }
      });

      // Auto-pull fresh updates whenever returning to YueDu on iPhone or Mac
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && state.cloudUser) {
          if (Date.now() - lastAutoSyncTs > 12000) {
            runCloudSync({ silent: true, rerenderAfter: true });
          }
        }
      });
    } catch (cloudErr) {
      console.warn('Cloud sync initialized offline:', cloudErr);
    }
  } catch (err) {
    console.error('Failed to boot YueDu:', err);
    const appEl = document.querySelector('#app');
    if (appEl) {
      appEl.innerHTML = `<div style="padding:40px;text-align:center;"><h2>Oops, failed to load 跃读</h2><p>${err.message}</p></div>`;
    }
  }
}

boot();
