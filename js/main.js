/**
 * 跃读 (YueDu) — Main Application Bootstrap & Router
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
} from './storage.js';
import { SAMPLE_BOOKS, buildStarterClozes } from './sampleBooks.js';
import { parseUploadedBook } from './epubParser.js';
import { renderLibraryView } from './components/libraryView.js';
import { ReaderController } from './components/readerView.js';
import { ReviewController } from './components/reviewView.js';
import { openLookupSheet } from './components/lookupSheet.js';

const state = {
  view: 'library', // 'library' | 'reader' | 'review'
  books: [],
  clozes: [],
  settings: { inputMode: 'tiles', geminiApiKey: '' },
  activeBookId: null,
  activeChapterIndex: 0,
  reviewBookId: null,
  activeController: null,
};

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
  }, 2600);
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
}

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
          <h3 style="margin:0;font-size:20px;font-weight:800;">跃读 Settings</h3>
          <p style="margin:4px 0 0;font-size:13px;color:var(--ink-muted);">All books &amp; progress are stored locally in this browser.</p>
        </div>
        <button class="lookup-close" id="settings-close-btn" aria-label="Close">✕</button>
      </div>

      <div style="margin-bottom:18px;">
        <label class="field-label" for="gemini-key-input">Optional Gemini API Key (AI Contextual Lookup)</label>
        <input
          type="password"
          id="gemini-key-input"
          class="field-input"
          placeholder="AIza... (optional)"
          value="${state.settings.geminiApiKey ? state.settings.geminiApiKey.replace(/"/g, '&quot;') : ''}"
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
    state.settings = await saveSettings({ geminiApiKey: key });
    close();
    showToast(key ? 'AI contextual lookup enabled!' : 'Settings saved.', 'green');
  });
}

function renderTopbar(appEl) {
  const totalClozes = state.clozes.length;
  const header = document.createElement('header');
  header.className = 'topbar';
  header.innerHTML = `
    <div class="topbar-inner">
      <button type="button" class="brand" id="nav-brand-home" aria-label="Go to Library">
        <div class="brand-mark">跃</div>
        <div class="brand-text">
          <span class="brand-name">跃读 <span style="font-weight:600;color:var(--orange-600);font-size:14px;">YueDu</span></span>
          <span class="brand-sub">Leap Into English</span>
        </div>
      </button>

      <nav class="topbar-nav" aria-label="Main navigation">
        <button type="button" class="nav-pill ${state.view === 'library' ? 'active' : ''}" id="nav-library">
          Shelf
        </button>
        <button type="button" class="nav-pill ${state.view === 'review' ? 'active' : ''}" id="nav-review">
          <span>Sentence Review</span>
          <span class="nav-badge" id="nav-review-badge">${totalClozes}</span>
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
  header.querySelector('#nav-settings')?.addEventListener('click', openSettingsModal);

  appEl.appendChild(header);
}

function updateNavBadge() {
  const badge = document.querySelector('#nav-review-badge');
  if (badge) badge.textContent = String(state.clozes.length);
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
  return cloze;
}

async function handleRemoveCloze(clozeId) {
  await deleteCloze(clozeId);
  state.clozes = await getAllClozes();
  updateNavBadge();
  state.activeController?.updateClozes?.(state.clozes);
}

async function handleSubmitAttempt(cloze, attempt) {
  const updated = await recordClozeAttempt(cloze, attempt);
  state.clozes = state.clozes.map((c) => (c.id === updated.id ? updated : c));
  updateNavBadge();
  return updated;
}

async function handleUploadFile(file) {
  try {
    showToast(`Importing “${file.name}”…`, 'orange');
    const book = await parseUploadedBook(file);
    await saveBook(book);
    state.books = await getAllBooks();
    showToast(`Added “${book.title}” (${book.chapters.length} chapters)!`, 'green');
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
      book.lastOpenedAt = Date.now();
      await saveBook(book);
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
      inputMode: state.settings.inputMode,
      onBack: () => navigate('library'),
      onChapterChange: async (chIdx) => {
        state.activeChapterIndex = chIdx;
        book.lastChapterIndex = chIdx;
        await saveBook(book);
      },
      onOpenReview: (bookId) => navigate('review', { reviewBookId: bookId }),
      onCreateCloze: handleCreateCloze,
      onRemoveCloze: handleRemoveCloze,
      onSubmitAttempt: handleSubmitAttempt,
      onLookup: handleLookup,
      onModeChange: async (mode) => {
        state.settings = await saveSettings({ inputMode: mode });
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
      onOpenBookChapter: (bookId, chapterIndex) => navigate('reader', { bookId, chapterIndex }),
      onSubmitAttempt: handleSubmitAttempt,
      onRemoveCloze: handleRemoveCloze,
      onLookup: handleLookup,
      onModeChange: async (mode) => {
        state.settings = await saveSettings({ inputMode: mode });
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
  } catch (err) {
    console.error('Failed to boot YueDu:', err);
    const appEl = document.querySelector('#app');
    if (appEl) {
      appEl.innerHTML = `<div style="padding:40px;text-align:center;"><h2>Oops, failed to load 跃读</h2><p>${err.message}</p></div>`;
    }
  }
}

boot();
