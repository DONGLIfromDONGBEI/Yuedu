/**
 * 跃读 (YueDu) — Library Home View & EPUB/TXT Upload
 */

import { computeClozeStats } from '../storage.js?v=1.6.1';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function renderLibraryView(container, { books, clozes, onOpenBook, onOpenReview, onUploadFile, onDeleteBook }) {
  const globalStats = computeClozeStats(clozes);

  const clozesByBook = new Map();
  for (const c of clozes) {
    if (!clozesByBook.has(c.bookId)) clozesByBook.set(c.bookId, []);
    clozesByBook.get(c.bookId).push(c);
  }

  container.innerHTML = `
    <main class="page-container">
      <section class="hero-banner">
        <div class="hero-copy">
          <div class="hero-kicker">✦ Active-Recall Reading · 跃读 v1.6.1</div>
          <h1 class="hero-title">
            Leap over language barriers, <span class="accent-orange">remember</span> words inside <span class="accent-green">real stories</span>.
          </h1>
          <p class="hero-desc">
            Select or long-press any word or phrase while reading to look it up in plain English — or turn it straight into a fill-in-the-blank for your next reread.
          </p>
          <div class="hero-steps">
            <span class="hero-chip"><span class="step-num">1</span> Select word / phrase</span>
            <span class="hero-chip"><span class="step-num">2</span> Look up or Cloze</span>
            <span class="hero-chip green"><span class="step-num">3</span> Reread &amp; Recall</span>
          </div>
        </div>
        <div class="hero-actions">
          <button class="btn-primary" id="hero-start-reading">
            <span>Start Reading</span>
            <span>→</span>
          </button>
          <button class="btn-green" id="hero-sentence-review" ${globalStats.total === 0 ? 'disabled style="opacity:0.5;cursor:not-allowed;"' : ''}>
            <span>Sentence Review (${globalStats.total})</span>
          </button>
        </div>
      </section>

      <section class="stats-strip" aria-label="Cloze mastery summary">
        <div class="stat-card">
          <span class="stat-dot gray"></span>
          <div>
            <div class="stat-value">${globalStats.gray}</div>
            <div class="stat-label">New Blanks</div>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-dot yellow"></span>
          <div>
            <div class="stat-value">${globalStats.yellow}</div>
            <div class="stat-label">Needs Practice</div>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-dot green1"></span>
          <div>
            <div class="stat-value">${globalStats.green1}</div>
            <div class="stat-label">Recalled (1–2×)</div>
          </div>
        </div>
        <div class="stat-card">
          <span class="stat-dot green2"></span>
          <div>
            <div class="stat-value">${globalStats.green2}</div>
            <div class="stat-label">Mastered (3+×)</div>
          </div>
        </div>
      </section>

      <div class="section-header">
        <h2 class="section-title">Your Reading Shelf</h2>
        <span style="font-size:13px;color:var(--ink-muted);font-weight:600;">Saved locally · Optional Cloud Sync across Mac &amp; iPhone</span>
      </div>

      <section class="books-grid" id="books-grid">
        ${books
          .map((book) => {
            const bookClozes = clozesByBook.get(book.id) || [];
            const st = computeClozeStats(bookClozes);
            const initials = book.title
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0] || '')
              .join('')
              .toUpperCase();

            return `
              <article class="book-card" data-book-id="${escapeHtml(book.id)}">
                ${
                  !book.isSample
                    ? `<button class="book-delete-btn" data-delete-book="${escapeHtml(book.id)}" title="Remove book" aria-label="Remove book">✕</button>`
                    : ''
                }
                <div class="book-card-top">
                  <div class="book-cover ${escapeHtml(book.theme || 'theme-orange')}">
                    <span style="opacity:0.8;font-size:10px;">跃读</span>
                    <span style="font-size:17px;letter-spacing:-0.02em;">${escapeHtml(initials)}</span>
                  </div>
                  <div class="book-meta">
                    <div class="book-tag-row">
                      <span class="book-tag ${book.isSample ? '' : 'green'}">${escapeHtml(book.level || 'Book')}</span>
                      <span class="book-tag green">${book.chapters.length} ${book.chapters.length === 1 ? 'ch' : 'chs'}</span>
                    </div>
                    <h3 class="book-title">${escapeHtml(book.title)}</h3>
                    <p class="book-author">${escapeHtml(book.author)}</p>
                  </div>
                </div>
                <p class="book-blurb">${escapeHtml(book.blurb || '')}</p>
                <div class="book-cloze-bar">
                  <span><strong>${st.total}</strong> ${st.total === 1 ? 'blank' : 'blanks'}</span>
                  <div class="mini-dots" title="Gray: New · Yellow: Wrong · Light Green: 1-2× · Deep Green: 3+×">
                    <span class="mini-dot-item"><span class="stat-dot gray" style="width:8px;height:8px;"></span>${st.gray}</span>
                    <span class="mini-dot-item"><span class="stat-dot yellow" style="width:8px;height:8px;"></span>${st.yellow}</span>
                    <span class="mini-dot-item"><span class="stat-dot green1" style="width:8px;height:8px;"></span>${st.green1}</span>
                    <span class="mini-dot-item"><span class="stat-dot green2" style="width:8px;height:8px;"></span>${st.green2}</span>
                  </div>
                </div>
                <div class="book-card-actions">
                  <button class="btn-primary" data-open-book="${escapeHtml(book.id)}">Read Book</button>
                  <button class="btn-soft" data-review-book="${escapeHtml(book.id)}" ${st.total === 0 ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}>
                    Review (${st.total})
                  </button>
                </div>
              </article>
            `;
          })
          .join('')}

        <label class="upload-card" id="upload-dropzone" tabindex="0">
          <input type="file" id="book-file-input" accept=".epub,.txt" hidden />
          <div class="upload-icon-circle">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="17 8 12 3 7 8"/>
              <line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
          </div>
          <h3 class="upload-title">Upload EPUB or TXT</h3>
          <p class="upload-sub">Drop any English ebook or text file here — parsed privately in your browser.</p>
        </label>
      </section>
    </main>
  `;

  // Hero quick actions
  container.querySelector('#hero-start-reading')?.addEventListener('click', () => {
    if (books.length > 0) onOpenBook(books[0].id);
  });

  container.querySelector('#hero-sentence-review')?.addEventListener('click', () => {
    if (globalStats.total > 0) onOpenReview(null);
  });

  // Book cards
  container.querySelectorAll('[data-open-book]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenBook(btn.getAttribute('data-open-book')));
  });

  container.querySelectorAll('[data-review-book]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenReview(btn.getAttribute('data-review-book')));
  });

  container.querySelectorAll('[data-delete-book]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-delete-book');
      const book = books.find((b) => b.id === id);
      if (book && confirm(`Remove "${book.title}" and its saved blanks from this browser?`)) {
        onDeleteBook(id);
      }
    });
  });

  // Upload handling
  const fileInput = container.querySelector('#book-file-input');
  const dropzone = container.querySelector('#upload-dropzone');

  fileInput?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) onUploadFile(file);
    fileInput.value = '';
  });

  if (dropzone) {
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fileInput?.click();
      }
    });
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('dragover');
      const file = e.dataTransfer?.files?.[0];
      if (file) onUploadFile(file);
    });
  }
}
