/**
 * 跃读 (YueDu) — Sentence-by-Sentence Review Mode
 * Pulls out only sentences containing clozes so learners can rapidly drill blanks
 * without scrolling through the whole book, with flexible sorting (Book Order,
 * Earliest -> Latest, Latest -> Earliest, Random / Mixed across or within books).
 */

import { computeClozeStats, getClozeStatus } from '../storage.js?v=1.4';
import { AnswerDrawerController } from './answerDrawer.js?v=1.4';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shuffleArray(items) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export class ReviewController {
  constructor(
    container,
    {
      books,
      clozes,
      initialBookId = null,
      inputMode = 'tiles',
      onBack,
      onOpenBookChapter,
      onSubmitAttempt,
      onRemoveCloze,
      onLookup,
      onModeChange,
      showToast,
    }
  ) {
    this.container = container;
    this.books = books;
    this.clozes = clozes;
    this.bookFilter = initialBookId || 'all';
    this.statusFilter = 'all'; // 'all' | 'practice' | 'mastered'
    this.sortOrder = 'book'; // 'book' | 'earliest' | 'latest' | 'random'
    this.inputMode = inputMode;

    this.onBack = onBack;
    this.onOpenBookChapter = onOpenBookChapter;
    this.onSubmitAttempt = onSubmitAttempt;
    this.onRemoveCloze = onRemoveCloze;
    this.onLookup = onLookup;
    this.onModeChange = onModeChange;
    this.showToast = showToast;

    this.sessionRevealedIds = new Set();
    // Keep any blank opened/answered in this session visible in the current filter view
    // so changing green -> yellow or gray -> green never makes a blank disappear mid-drill!
    this.sessionPinnedIds = new Set();
    this.randomCardOrder = [];
    this.activeClozeId = null;
    this.drawer = null;
  }

  mount() {
    this.render();
  }

  destroy() {
    this.drawer?.close();
  }

  updateClozes(nextClozes) {
    this.clozes = nextClozes;
    this.render();
  }

  _matchesStatusFilter(cloze) {
    const st = getClozeStatus(cloze);
    if (this.statusFilter === 'practice') return st === 'gray' || st === 'yellow';
    if (this.statusFilter === 'mastered') return st === 'green1' || st === 'green2';
    return true;
  }

  _getFilteredClozes() {
    return this.clozes.filter((c) => {
      if (this.bookFilter !== 'all' && c.bookId !== this.bookFilter) return false;
      if (this.sessionPinnedIds.has(c.id)) return true;
      return this._matchesStatusFilter(c);
    });
  }

  /**
   * Group clozes belonging to the exact same sentence, then apply the selected sort order
   * (book / earliest / latest / random) — naturally mixing sentences across books when All Books is chosen.
   */
  _getOrderedSentenceCards() {
    const filteredClozes = this._getFilteredClozes();
    const groups = [];
    const byKey = new Map();

    for (const c of filteredClozes) {
      const key = `${c.bookId}::${c.chapterIndex}::${c.paragraphIndex}::${c.sentenceText}`;
      if (!byKey.has(key)) {
        const group = {
          key,
          bookId: c.bookId,
          chapterIndex: c.chapterIndex,
          paragraphIndex: c.paragraphIndex,
          sentenceText: c.sentenceText || c.text,
          clozes: [],
          earliestCreatedAt: c.createdAt || 0,
          latestCreatedAt: c.createdAt || 0,
        };
        byKey.set(key, group);
        groups.push(group);
      }
      const g = byKey.get(key);
      g.clozes.push(c);
      const ts = c.createdAt || 0;
      if (ts < g.earliestCreatedAt) g.earliestCreatedAt = ts;
      if (ts > g.latestCreatedAt) g.latestCreatedAt = ts;
    }

    for (const g of groups) {
      g.clozes.sort((a, b) => a.sentenceStart - b.sentenceStart);
    }

    if (this.sortOrder === 'earliest') {
      groups.sort((a, b) => a.earliestCreatedAt - b.earliestCreatedAt);
    } else if (this.sortOrder === 'latest') {
      groups.sort((a, b) => b.latestCreatedAt - a.latestCreatedAt);
    } else if (this.sortOrder === 'random') {
      const currentKeys = groups.map((g) => g.key);
      const existingSet = new Set(this.randomCardOrder);
      const missingKeys = currentKeys.filter((k) => !existingSet.has(k));
      if (this.randomCardOrder.length === 0) {
        this.randomCardOrder = shuffleArray(currentKeys);
      } else if (missingKeys.length > 0) {
        this.randomCardOrder = [...this.randomCardOrder, ...shuffleArray(missingKeys)];
      }
      const rank = new Map(this.randomCardOrder.map((k, idx) => [k, idx]));
      groups.sort((a, b) => (rank.get(a.key) ?? 0) - (rank.get(b.key) ?? 0));
    } else {
      // 'book' order: book -> chapter -> paragraph -> first blank start
      groups.sort((a, b) => {
        if (a.bookId !== b.bookId) return a.bookId.localeCompare(b.bookId);
        if (a.chapterIndex !== b.chapterIndex) return a.chapterIndex - b.chapterIndex;
        if (a.paragraphIndex !== b.paragraphIndex) return a.paragraphIndex - b.paragraphIndex;
        return (a.clozes[0]?.start || 0) - (b.clozes[0]?.start || 0);
      });
    }

    return groups;
  }

  _getOrderedClozes() {
    return this._getOrderedSentenceCards().flatMap((g) => g.clozes);
  }

  _reshuffleRandom() {
    const groups = this._getOrderedSentenceCards();
    this.randomCardOrder = shuffleArray(groups.map((g) => g.key));
  }

  _renderSentenceHtml(group) {
    const text = group.sentenceText;
    let html = '';
    let cursor = 0;

    for (const c of group.clozes) {
      const start = Math.max(cursor, Math.min(text.length, c.sentenceStart ?? text.indexOf(c.text, cursor)));
      const end = Math.max(start, Math.min(text.length, c.sentenceEnd ?? start + c.text.length));
      if (start > cursor) {
        html += escapeHtml(text.slice(cursor, start));
      }

      const status = getClozeStatus(c);
      const isRevealed = this.sessionRevealedIds.has(c.id);
      const isActive = this.activeClozeId === c.id;
      const widthPx = Math.min(180, Math.max(46, c.text.length * 8.5));

      if (isRevealed) {
        const countTag =
          status === 'green1' || status === 'green2'
            ? `<span class="cloze-count-pip">${c.correctCount}×</span>`
            : '';
        html += `<button type="button" class="cloze-pill is-revealed state-${status} ${
          isActive ? 'is-active' : ''
        }" data-review-cloze-id="${escapeHtml(c.id)}">${escapeHtml(c.text)}${countTag}</button>`;
      } else {
        html += `<button type="button" class="cloze-pill is-blank state-${status} ${
          isActive ? 'is-active' : ''
        }" data-review-cloze-id="${escapeHtml(
          c.id
        )}" aria-label="Fill in the blank"><span class="blank-dashes" style="width:${widthPx}px;"></span></button>`;
      }

      cursor = end;
    }

    if (cursor < text.length) {
      html += escapeHtml(text.slice(cursor));
    }

    return html;
  }

  _renderFilterPillsInner() {
    const scopeClozes =
      this.bookFilter === 'all' ? this.clozes : this.clozes.filter((c) => c.bookId === this.bookFilter);
    const stats = computeClozeStats(scopeClozes);
    const practiceCount = stats.gray + stats.yellow;
    const masteredCount = stats.green1 + stats.green2;

    return `
      <button type="button" class="filter-pill ${this.statusFilter === 'all' ? 'active' : ''}" data-status-filter="all">
        All Blanks (${stats.total})
      </button>
      <button type="button" class="filter-pill ${this.statusFilter === 'practice' ? 'active' : ''}" data-status-filter="practice">
        Needs Practice (${practiceCount})
      </button>
      <button type="button" class="filter-pill ${this.statusFilter === 'mastered' ? 'active' : ''}" data-status-filter="mastered">
        Green / Recalled (${masteredCount})
      </button>
      ${
        this.sortOrder === 'random'
          ? `<button type="button" class="filter-pill" id="review-reshuffle-btn" style="margin-left:auto;">🔀 Shuffle Again</button>`
          : ''
      }
      ${
        this.sessionRevealedIds.size > 0
          ? `<button type="button" class="filter-pill" id="review-reblank-btn" ${
              this.sortOrder === 'random' ? '' : 'style="margin-left:auto;"'
            }>↻ Re-blank All</button>`
          : ''
      }
    `;
  }

  _bindFilterPillEvents() {
    this.container.querySelectorAll('[data-status-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.statusFilter = btn.getAttribute('data-status-filter');
        this.sessionPinnedIds.clear();
        this.randomCardOrder = [];
        this.activeClozeId = null;
        this.drawer?.close();
        this.render();
      });
    });

    this.container.querySelector('#review-reshuffle-btn')?.addEventListener('click', () => {
      this._reshuffleRandom();
      this.activeClozeId = null;
      this.drawer?.close();
      this._refreshSentenceCardsOnly();
      this.showToast?.('Sentences shuffled randomly!', 'orange');
    });

    this.container.querySelector('#review-reblank-btn')?.addEventListener('click', () => {
      this.sessionRevealedIds.clear();
      this.sessionPinnedIds.clear();
      this.activeClozeId = null;
      this.drawer?.close();
      this.render();
      this.showToast?.('All review sentences re-blanked!', 'green');
    });
  }

  render() {
    const bookMap = new Map(this.books.map((b) => [b.id, b]));
    const cards = this._getOrderedSentenceCards();
    const orderedClozes = cards.flatMap((g) => g.clozes);

    this.container.innerHTML = `
      <main class="review-container">
        <section class="review-header-card">
          <div>
            <div style="font-size:12px;font-weight:800;color:var(--orange-600);text-transform:uppercase;letter-spacing:0.06em;margin-bottom:4px;">
              Sentence-by-Sentence Review
            </div>
            <h1 style="margin:0 0 6px;font-size:24px;font-weight:800;letter-spacing:-0.02em;">
              Recall words in their original sentences
            </h1>
            <p style="margin:0;font-size:14px;color:var(--ink-secondary);">
              Mix sentences across books or drill one book by creation time or random order.
            </p>
          </div>

          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <select class="chapter-select" id="review-book-select" aria-label="Filter by book">
              <option value="all" ${this.bookFilter === 'all' ? 'selected' : ''}>All Books (${this.clozes.length})</option>
              ${this.books
                .map((b) => {
                  const cnt = this.clozes.filter((c) => c.bookId === b.id).length;
                  return `<option value="${escapeHtml(b.id)}" ${this.bookFilter === b.id ? 'selected' : ''}>${escapeHtml(
                    b.title
                  )} (${cnt})</option>`;
                })
                .join('')}
            </select>

            <select class="chapter-select" id="review-sort-select" aria-label="Sentence review order">
              <option value="book" ${this.sortOrder === 'book' ? 'selected' : ''}>Order: Book Flow</option>
              <option value="earliest" ${this.sortOrder === 'earliest' ? 'selected' : ''}>Order: Earliest → Latest</option>
              <option value="latest" ${this.sortOrder === 'latest' ? 'selected' : ''}>Order: Latest → Earliest</option>
              <option value="random" ${this.sortOrder === 'random' ? 'selected' : ''}>Order: Random / Mixed</option>
            </select>

            <button
              type="button"
              class="btn-primary"
              id="review-start-btn"
              ${orderedClozes.length === 0 ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}
            >
              <span>Start Drill</span>
              <span>→</span>
            </button>
          </div>
        </section>

        <div class="filter-pills" id="review-filter-pills" role="tablist" aria-label="Filter blanks by mastery">
          ${this._renderFilterPillsInner()}
        </div>

        <section class="sentence-list" id="review-sentence-list">
          ${
            cards.length === 0
              ? `
                <div class="empty-state">
                  <h3>No blanks match this filter yet</h3>
                  <p>
                    Open any book on your shelf, select a word or phrase you want to remember, and tap <strong>Cloze</strong> — its sentence will appear right here automatically.
                  </p>
                  <button type="button" class="btn-primary" id="review-go-shelf">Go to Shelf</button>
                </div>
              `
              : cards
                  .map((group) => {
                    const book = bookMap.get(group.bookId);
                    const chTitle = book?.chapters?.[group.chapterIndex]?.title || `Chapter ${group.chapterIndex + 1}`;
                    const hasActive = group.clozes.some((c) => c.id === this.activeClozeId);
                    return `
                      <article class="sentence-card ${hasActive ? 'is-active' : ''}">
                        <div class="sentence-card-meta">
                          <span>${escapeHtml(book?.title || 'Book')} · ${escapeHtml(chTitle)}</span>
                          <button
                            type="button"
                            class="drawer-small-action"
                            data-jump-book="${escapeHtml(group.bookId)}"
                            data-jump-ch="${group.chapterIndex}"
                            data-jump-para="${group.paragraphIndex || 0}"
                          >
                            Open in book →
                          </button>
                        </div>
                        <p class="sentence-card-text">${this._renderSentenceHtml(group)}</p>
                      </article>
                    `;
                  })
                  .join('')
          }
        </section>

        <div id="review-drawer-root"></div>
      </main>
    `;

    // Bind controls
    this.container.querySelector('#review-book-select')?.addEventListener('change', (e) => {
      this.bookFilter = e.target.value;
      this.sessionPinnedIds.clear();
      this.randomCardOrder = [];
      this.activeClozeId = null;
      this.drawer?.close();
      this.render();
    });

    this.container.querySelector('#review-sort-select')?.addEventListener('change', (e) => {
      this.sortOrder = e.target.value;
      this.randomCardOrder = [];
      if (this.sortOrder === 'random') {
        this._reshuffleRandom();
      }
      this.activeClozeId = null;
      this.drawer?.close();
      this.render();
    });

    this._bindFilterPillEvents();

    this.container.querySelector('#review-go-shelf')?.addEventListener('click', () => this.onBack?.());

    this.container.querySelector('#review-start-btn')?.addEventListener('click', () => {
      const list = this._getOrderedClozes();
      if (list.length === 0) return;
      const firstUnrevealed = list.find((c) => !this.sessionRevealedIds.has(c.id)) || list[0];
      this._openCloze(firstUnrevealed.id);
    });

    this.container.querySelectorAll('[data-jump-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onOpenBookChapter?.(
          btn.getAttribute('data-jump-book'),
          Number(btn.getAttribute('data-jump-ch')),
          Number(btn.getAttribute('data-jump-para') || 0)
        );
      });
    });

    this.container.querySelectorAll('[data-review-cloze-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._openCloze(btn.getAttribute('data-review-cloze-id'));
      });
    });

    // Mount drawer
    const drawerRoot = this.container.querySelector('#review-drawer-root');
    this.drawer = new AnswerDrawerController({
      mountEl: drawerRoot,
      initialMode: this.inputMode,
      onModeChange: (m) => {
        this.inputMode = m;
        this.onModeChange?.(m);
      },
      onSubmitAttempt: async (cloze, attempt) => {
        const updated = await this.onSubmitAttempt(cloze, attempt);
        this.sessionRevealedIds.add(updated.id);
        this.sessionPinnedIds.add(updated.id);
        this.clozes = this.clozes.map((c) => (c.id === updated.id ? updated : c));
        this._refreshSentenceCardsOnly();
        this._refreshFilterPillsOnly();
        return updated;
      },
      onContinue: () => this._advanceNext(),
      onLookup: (text, sentence) => this.onLookup?.(text, sentence, { canCloze: false }),
      onRemoveCloze: async (clozeId) => {
        await this.onRemoveCloze(clozeId);
        this.sessionRevealedIds.delete(clozeId);
        this.sessionPinnedIds.delete(clozeId);
        this.activeClozeId = null;
        this.showToast?.('Blank removed.');
      },
      onClose: () => {
        this.activeClozeId = null;
        this._refreshSentenceCardsOnly();
      },
    });
  }

  _refreshFilterPillsOnly() {
    const pillsEl = this.container.querySelector('#review-filter-pills');
    if (!pillsEl) return;
    pillsEl.innerHTML = this._renderFilterPillsInner();
    this._bindFilterPillEvents();
  }

  _refreshSentenceCardsOnly() {
    const listEl = this.container.querySelector('#review-sentence-list');
    if (!listEl) return;
    const bookMap = new Map(this.books.map((b) => [b.id, b]));
    const cards = this._getOrderedSentenceCards();

    listEl.innerHTML = cards
      .map((group) => {
        const book = bookMap.get(group.bookId);
        const chTitle = book?.chapters?.[group.chapterIndex]?.title || `Chapter ${group.chapterIndex + 1}`;
        const hasActive = group.clozes.some((c) => c.id === this.activeClozeId);
        return `
          <article class="sentence-card ${hasActive ? 'is-active' : ''}">
            <div class="sentence-card-meta">
              <span>${escapeHtml(book?.title || 'Book')} · ${escapeHtml(chTitle)}</span>
              <button
                type="button"
                class="drawer-small-action"
                data-jump-book="${escapeHtml(group.bookId)}"
                data-jump-ch="${group.chapterIndex}"
                data-jump-para="${group.paragraphIndex || 0}"
              >
                Open in book →
              </button>
            </div>
            <p class="sentence-card-text">${this._renderSentenceHtml(group)}</p>
          </article>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-jump-book]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onOpenBookChapter?.(
          btn.getAttribute('data-jump-book'),
          Number(btn.getAttribute('data-jump-ch')),
          Number(btn.getAttribute('data-jump-para') || 0)
        );
      });
    });

    listEl.querySelectorAll('[data-review-cloze-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._openCloze(btn.getAttribute('data-review-cloze-id'));
      });
    });
  }

  _openCloze(clozeId) {
    const ordered = this._getOrderedClozes();
    const idx = ordered.findIndex((c) => c.id === clozeId);
    if (idx === -1) return;

    const cloze = ordered[idx];
    this.activeClozeId = cloze.id;
    this.sessionPinnedIds.add(cloze.id);
    this.sessionRevealedIds.delete(cloze.id);
    this._refreshSentenceCardsOnly();

    const hasNext = ordered.some((c, i) => i > idx && !this.sessionRevealedIds.has(c.id));
    this.drawer.open(cloze, { hasNextBlank: hasNext });

    requestAnimationFrame(() => {
      const el = this.container.querySelector(`[data-review-cloze-id="${CSS.escape(cloze.id)}"]`);
      if (el) {
        const rect = el.getBoundingClientRect();
        const targetY = window.scrollY + rect.top - Math.min(220, window.innerHeight * 0.28);
        window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
      }
    });
  }

  _advanceNext() {
    const ordered = this._getOrderedClozes();
    const currentIdx = ordered.findIndex((c) => c.id === this.activeClozeId);
    let next = ordered.slice(currentIdx + 1).find((c) => !this.sessionRevealedIds.has(c.id));
    if (!next) {
      next = ordered.find((c) => !this.sessionRevealedIds.has(c.id));
    }

    if (next) {
      this._openCloze(next.id);
    } else {
      this.drawer?.close();
      this.activeClozeId = null;
      this.render();
      this.showToast?.('Sentence review complete! Great leap forward 🎉', 'green');
    }
  }
}
