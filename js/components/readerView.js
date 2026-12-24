/**
 * 跃读 (YueDu) — Apple Books / Kindle-Style Mobile Reader (v1.4)
 * Features:
 *  - True Long-Press (~320ms) + Hold-and-Slide phrase selection on iPhone (zero accidental scroll taps!)
 *  - Character-budget pagination (~1,150 chars/page on iPhone, ~2,100 on desktop) for frequent, rewarding page turns
 *  - Auto-saved exact paragraph location synced across iPhone & iMac
 *  - Manual Bookmarks (🔖 toggle + Bookmarks jump drawer) synced across devices
 *  - Single-paragraph surgical updates (< 2ms) & delegated listeners
 */

import { generateId, getClozeStatus } from '../storage.js?v=1.6.1';
import {
  buildParagraphSegments,
  extractSentenceContext,
  hasClozeOverlap,
  tokenizeSegment,
  trimSelectionOffsets,
} from '../textEngine.js?v=1.6.1';
import { AnswerDrawerController } from './answerDrawer.js?v=1.6.1';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Compute Kindle/Apple-Books-sized pages for a chapter based on character budget.
 * Mobile: ~1,150 chars (~190-220 words, ~1-1.4 iPhone screens).
 * Desktop: ~2,100 chars.
 * Returns array of { startPara, endPara } ranges.
 */
function buildChapterPages(paragraphs, charBudget) {
  if (!paragraphs || paragraphs.length === 0) return [{ startPara: 0, endPara: 0 }];
  const pages = [];
  let start = 0;

  while (start < paragraphs.length) {
    let chars = 0;
    let end = start;
    while (end < paragraphs.length) {
      const pLen = (paragraphs[end]?.length || 0) + 40; // account for paragraph spacing
      if (end > start && chars + pLen > charBudget) break;
      chars += pLen;
      end++;
    }
    pages.push({ startPara: start, endPara: end });
    start = end;
  }

  return pages;
}

export class ReaderController {
  constructor(
    container,
    {
      book,
      clozes,
      chapterIndex = 0,
      initialParaIndex = 0,
      inputMode = 'tiles',
      onBack,
      onProgressChange,
      onBookmarksChange,
      onOpenReview,
      onCreateCloze,
      onRemoveCloze,
      onSubmitAttempt,
      onLookup,
      onModeChange,
      showToast,
    }
  ) {
    this.container = container;
    this.book = book;
    this.clozes = clozes;
    this.chapterIndex = Math.min(Math.max(0, chapterIndex), book.chapters.length - 1);
    this.inputMode = inputMode;

    this.onBack = onBack;
    this.onProgressChange = onProgressChange;
    this.onBookmarksChange = onBookmarksChange;
    this.onOpenReview = onOpenReview;
    this.onCreateCloze = onCreateCloze;
    this.onRemoveCloze = onRemoveCloze;
    this.onSubmitAttempt = onSubmitAttempt;
    this.onLookup = onLookup;
    this.onModeChange = onModeChange;
    this.showToast = showToast;

    this.pages = this._computePagesForChapter(this.chapterIndex);
    this.pageIndex = this._findPageForPara(this.pages, initialParaIndex);

    this.sessionRevealedIds = new Set();
    this.activeClozeId = null;
    this.pendingSelection = null; // { paragraphIndex, start, end, text, rect }
    this._selectedWordEls = [];

    // Long-press + Hold-and-Drag touch selection state
    this.longPressTimer = null;
    this._touchStartX = 0;
    this._touchStartY = 0;
    this._touchMovedBeforeLock = false;
    this._touchAnchorWord = null; // { paragraphIndex, start, end, rect }
    this._isDragSelecting = false;
    this._touchHandledAt = 0;

    this.drawer = null;
    this._onDocClick = this._handleDocumentClick.bind(this);
    this._onMouseUp = this._handleTextDragSelection.bind(this);
  }

  _getCharBudget() {
    return window.innerWidth <= 768 ? 1150 : 2100;
  }

  _computePagesForChapter(chIdx) {
    const ch = this.book.chapters[chIdx];
    return buildChapterPages(ch?.paragraphs || [], this._getCharBudget());
  }

  _findPageForPara(pages, paraIdx) {
    const p = Math.max(0, Number(paraIdx || 0));
    const found = pages.findIndex((pg) => p >= pg.startPara && p < pg.endPara);
    return found === -1 ? 0 : found;
  }

  _getCurrentPageRange() {
    return this.pages[this.pageIndex] || { startPara: 0, endPara: 0 };
  }

  _getBookmarks() {
    return Array.isArray(this.book.bookmarks) ? this.book.bookmarks : [];
  }

  _findBookmarkOnCurrentPage() {
    const { startPara, endPara } = this._getCurrentPageRange();
    return this._getBookmarks().find(
      (bm) => bm.chapterIndex === this.chapterIndex && bm.paragraphIndex >= startPara && bm.paragraphIndex < endPara
    );
  }

  mount() {
    document.addEventListener('click', this._onDocClick);
    document.addEventListener('mouseup', this._onMouseUp);
    this.render();
  }

  destroy() {
    document.removeEventListener('click', this._onDocClick);
    document.removeEventListener('mouseup', this._onMouseUp);
    clearTimeout(this.longPressTimer);
    this._clearPopover();
    this._hideDragHud();
    document.querySelector('#yuedu-bookmarks-backdrop')?.remove();
    this.drawer?.close();
  }

  updateClozes(nextClozes) {
    const prevChapterClozes = this.getChapterClozes();
    this.clozes = nextClozes;
    const nextChapterClozes = this.getChapterClozes();

    const changedParas = new Set();
    const prevById = new Map(prevChapterClozes.map((c) => [c.id, c]));
    const nextById = new Map(nextChapterClozes.map((c) => [c.id, c]));

    for (const [id, c] of nextById.entries()) {
      const prev = prevById.get(id);
      if (
        !prev ||
        prev.lastResult !== c.lastResult ||
        prev.correctCount !== c.correctCount ||
        prev.start !== c.start ||
        prev.end !== c.end
      ) {
        changedParas.add(c.paragraphIndex);
      }
    }
    for (const [id, c] of prevById.entries()) {
      if (!nextById.has(id)) changedParas.add(c.paragraphIndex);
    }

    for (const pIdx of changedParas) {
      this._renderSingleParagraph(pIdx);
    }
    this._updateToolbarCounts();
  }

  getChapterClozes() {
    return this.clozes
      .filter((c) => c.bookId === this.book.id && c.chapterIndex === this.chapterIndex)
      .sort((a, b) => (a.paragraphIndex !== b.paragraphIndex ? a.paragraphIndex - b.paragraphIndex : a.start - b.start));
  }

  getParagraphClozes(pIdx) {
    return this.clozes
      .filter(
        (c) =>
          c.bookId === this.book.id &&
          c.chapterIndex === this.chapterIndex &&
          c.paragraphIndex === pIdx
      )
      .sort((a, b) => a.start - b.start);
  }

  render() {
    this._selectedWordEls = [];

    const chapter = this.book.chapters[this.chapterIndex];
    const chapterClozes = this.getChapterClozes();
    this.pages = this._computePagesForChapter(this.chapterIndex);
    const totalPages = this.pages.length;
    this.pageIndex = Math.min(Math.max(0, this.pageIndex), totalPages - 1);

    const hasPrev = this.pageIndex > 0 || this.chapterIndex > 0;
    const hasNext = this.pageIndex < totalPages - 1 || this.chapterIndex < this.book.chapters.length - 1;
    const prevLabel = this.pageIndex > 0 ? '← Prev' : '← Prev Ch';
    const nextLabel = this.pageIndex < totalPages - 1 ? 'Next →' : 'Next Ch →';
    const pct = totalPages > 1 ? Math.round(((this.pageIndex + 1) / totalPages) * 100) : 100;

    const currentBookmark = this._findBookmarkOnCurrentPage();
    const totalBookmarks = this._getBookmarks().length;
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;

    this.container.innerHTML = `
      <div class="reader-toolbar">
        <div class="reader-toolbar-inner">
          <div class="reader-meta-left">
            <button type="button" class="icon-btn" id="reader-back-btn">← Shelf</button>
            ${
              this.book.chapters.length > 1
                ? `
                  <select class="chapter-select" id="reader-chapter-select" aria-label="Choose chapter" style="max-width:170px;">
                    ${this.book.chapters
                      .map(
                        (ch, idx) =>
                          `<option value="${idx}" ${idx === this.chapterIndex ? 'selected' : ''}>${escapeHtml(
                            ch.title
                          )}</option>`
                      )
                      .join('')}
                  </select>
                `
                : `<span class="reader-book-title" title="${escapeHtml(this.book.title)}">${escapeHtml(this.book.title)}</span>`
            }
            ${
              totalPages > 1
                ? `
                  <select class="chapter-select" id="reader-page-select" aria-label="Jump to page" style="max-width:118px;">
                    ${Array.from({ length: totalPages }, (_, idx) => {
                      return `<option value="${idx}" ${idx === this.pageIndex ? 'selected' : ''}>P.${idx + 1}/${totalPages}</option>`;
                    }).join('')}
                  </select>
                `
                : ''
            }
          </div>

          <div class="reader-toolbar-actions">
            <button
              type="button"
              class="icon-btn bookmark-toggle-btn ${currentBookmark ? 'is-bookmarked' : ''}"
              id="reader-bookmark-toggle"
              title="${currentBookmark ? 'Remove bookmark on this page' : 'Bookmark this page'}"
              aria-label="Toggle bookmark"
            >
              ${currentBookmark ? '🔖 Saved' : '🔖'}
            </button>
            ${
              totalBookmarks > 0
                ? `<button type="button" class="icon-btn" id="reader-bookmarks-list" title="View saved bookmarks">Marks (${totalBookmarks})</button>`
                : ''
            }
            <button type="button" class="icon-btn" id="reader-reread-btn" title="Turn all solved words back into blanks to reread & test again">
              ↻ (<span id="toolbar-cloze-count">${chapterClozes.length}</span>)
            </button>
            <button type="button" class="btn-green" id="reader-review-btn" style="padding:7px 12px;font-size:13px;">
              Review
            </button>
          </div>
        </div>
      </div>

      <article class="reader-canvas">
        <div class="reader-tip-banner">
          <span>
            ${
              isCoarsePointer
                ? `<strong>Tip:</strong> <strong>Long-press</strong> any word (and slide to select a phrase) to <strong>Look up</strong> or <strong>Cloze</strong>. Scroll freely without accidental taps!`
                : `<strong>Tip:</strong> Click or drag across any word/phrase to <strong>Look up</strong> or <strong>Cloze</strong>. Tap any blank to practice!`
            }
          </span>
        </div>

        ${
          this.pageIndex === 0
            ? `
              <header class="chapter-heading-wrap">
                <div class="chapter-kicker">
                  Chapter ${this.chapterIndex + 1} of ${this.book.chapters.length}${
                    totalPages > 1 ? ` · Page 1 of ${totalPages}` : ''
                  }
                </div>
                <h1 class="chapter-title">${escapeHtml(chapter.title)}</h1>
              </header>
            `
            : `
              <div class="running-page-header">
                <span>${escapeHtml(chapter.title)}</span>
                <span>Page ${this.pageIndex + 1} of ${totalPages} · ${pct}%</span>
              </div>
            `
        }

        <div class="book-prose" id="book-prose"></div>

        <footer class="chapter-footer-nav">
          <button
            type="button"
            class="btn-soft"
            id="prev-page-btn"
            ${!hasPrev ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}
          >
            ${prevLabel}
          </button>
          <span class="page-progress-pill">
            ${totalPages > 1 ? `Page ${this.pageIndex + 1} / ${totalPages} (${pct}%)` : `Ch ${this.chapterIndex + 1}/${this.book.chapters.length}`}
          </span>
          <button
            type="button"
            class="btn-primary"
            id="next-page-btn"
            ${!hasNext ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}
          >
            ${nextLabel}
          </button>
        </footer>
      </article>

      <div id="reader-drag-hud-root"></div>
      <div id="reader-popover-root"></div>
      <div id="reader-drawer-root"></div>
    `;

    // Bind toolbar & navigation
    this.container.querySelector('#reader-back-btn')?.addEventListener('click', () => this.onBack?.());
    this.container.querySelector('#reader-review-btn')?.addEventListener('click', () =>
      this.onOpenReview?.(this.book.id)
    );
    this.container.querySelector('#reader-reread-btn')?.addEventListener('click', () => this._handleRereadReset());
    this.container.querySelector('#reader-bookmark-toggle')?.addEventListener('click', () => this._toggleBookmarkCurrentPage());
    this.container.querySelector('#reader-bookmarks-list')?.addEventListener('click', () => this._openBookmarksModal());

    this.container.querySelector('#reader-chapter-select')?.addEventListener('change', (e) => {
      this._switchChapter(Number(e.target.value), 0);
    });

    this.container.querySelector('#reader-page-select')?.addEventListener('change', (e) => {
      this._switchPage(Number(e.target.value));
    });

    this.container.querySelector('#prev-page-btn')?.addEventListener('click', () => {
      if (this.pageIndex > 0) {
        this._switchPage(this.pageIndex - 1);
      } else if (this.chapterIndex > 0) {
        const prevCh = this.chapterIndex - 1;
        const prevPages = this._computePagesForChapter(prevCh);
        const lastStartPara = prevPages[prevPages.length - 1]?.startPara || 0;
        this._switchChapter(prevCh, lastStartPara);
      }
    });

    this.container.querySelector('#next-page-btn')?.addEventListener('click', () => {
      if (this.pageIndex < totalPages - 1) {
        this._switchPage(this.pageIndex + 1);
      } else if (this.chapterIndex < this.book.chapters.length - 1) {
        this._switchChapter(this.chapterIndex + 1, 0);
      }
    });

    // Init drawer
    const drawerRoot = this.container.querySelector('#reader-drawer-root');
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
        this.clozes = this.clozes.map((c) => (c.id === updated.id ? updated : c));
        this._renderSingleParagraph(updated.paragraphIndex);
        return updated;
      },
      onContinue: () => this._advanceToNextBlank(),
      onLookup: (text, sentence) => this.onLookup?.(text, sentence, { canCloze: false }),
      onRemoveCloze: async (clozeId) => {
        const target = this.clozes.find((c) => c.id === clozeId);
        await this.onRemoveCloze(clozeId);
        this.sessionRevealedIds.delete(clozeId);
        this.activeClozeId = null;
        if (target) this._renderSingleParagraph(target.paragraphIndex);
        this.showToast?.('Blank removed.');
      },
      onClose: () => {
        const prevActiveId = this.activeClozeId;
        this.activeClozeId = null;
        if (prevActiveId) this._setActivePillClass(prevActiveId, false);
      },
    });

    this._renderCurrentPageParagraphs();
    this._bindDelegatedProseEvents();
  }

  _persistCurrentLocation() {
    const { startPara } = this._getCurrentPageRange();
    this.book.lastChapterIndex = this.chapterIndex;
    this.book.lastParaIndex = startPara;
    this.onProgressChange?.(this.chapterIndex, startPara);
  }

  _switchPage(nextPageIdx, { scrollToTop = true } = {}) {
    const total = this.pages.length;
    this.pageIndex = Math.min(Math.max(0, nextPageIdx), total - 1);
    this._clearPopover();
    this.drawer?.close();
    this.activeClozeId = null;
    this._persistCurrentLocation();
    this.render();
    if (scrollToTop) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  _switchChapter(nextIdx, targetParaIdx = 0) {
    this.chapterIndex = nextIdx;
    this.pages = this._computePagesForChapter(nextIdx);
    this.pageIndex = this._findPageForPara(this.pages, targetParaIdx);
    this.sessionRevealedIds.clear();
    this.activeClozeId = null;
    this._clearPopover();
    this.drawer?.close();
    this._persistCurrentLocation();
    this.render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  /* ---------- Bookmarks (Manual + Synced) ---------- */

  _toggleBookmarkCurrentPage() {
    const existing = this._findBookmarkOnCurrentPage();
    const bookmarks = [...this._getBookmarks()];

    if (existing) {
      const next = bookmarks.filter((b) => b.id !== existing.id);
      this.book.bookmarks = next;
      this.onBookmarksChange?.(next);
      this.showToast?.('Bookmark removed.');
      this.render();
      return;
    }

    const { startPara } = this._getCurrentPageRange();
    const chapter = this.book.chapters[this.chapterIndex];
    const rawSnippet = chapter?.paragraphs?.[startPara] || chapter?.title || '';
    const snippet = rawSnippet.length > 82 ? rawSnippet.slice(0, 80).trim() + '…' : rawSnippet;

    const newBm = {
      id: generateId('bm'),
      chapterIndex: this.chapterIndex,
      paragraphIndex: startPara,
      chapterTitle: chapter?.title || `Chapter ${this.chapterIndex + 1}`,
      snippet,
      createdAt: Date.now(),
    };

    const next = [newBm, ...bookmarks];
    this.book.bookmarks = next;
    this.onBookmarksChange?.(next);
    this.showToast?.('Page bookmarked! 🔖', 'green');
    this.render();
  }

  _openBookmarksModal() {
    document.querySelector('#yuedu-bookmarks-backdrop')?.remove();
    const backdrop = document.createElement('div');
    backdrop.id = 'yuedu-bookmarks-backdrop';
    backdrop.className = 'sheet-backdrop';

    const close = () => backdrop.remove();

    const renderList = () => {
      const list = this._getBookmarks();
      backdrop.innerHTML = `
        <div class="lookup-card" role="dialog" aria-modal="true" aria-label="Bookmarks">
          <div class="lookup-header" style="margin-bottom:14px;">
            <div>
              <h3 style="margin:0;font-size:20px;font-weight:800;">🔖 Bookmarks</h3>
              <p style="margin:4px 0 0;font-size:13px;color:var(--ink-muted);">
                Tap any bookmark to jump straight back to that page.
              </p>
            </div>
            <button class="lookup-close" id="bm-close-btn" aria-label="Close">✕</button>
          </div>

          <div class="bookmarks-list">
            ${
              list.length === 0
                ? `<p style="text-align:center;color:var(--ink-muted);padding:20px 0;margin:0;">No bookmarks in this book yet.</p>`
                : list
                    .map((bm) => {
                      const chPages = this._computePagesForChapter(bm.chapterIndex);
                      const pgNum = this._findPageForPara(chPages, bm.paragraphIndex) + 1;
                      return `
                        <div class="bookmark-row">
                          <button type="button" class="bookmark-jump-btn" data-bm-jump="${escapeHtml(bm.id)}">
                            <div class="bookmark-row-title">${escapeHtml(bm.chapterTitle || `Chapter ${bm.chapterIndex + 1}`)} · Page ${pgNum}/${chPages.length}</div>
                            <div class="bookmark-row-snippet">“${escapeHtml(bm.snippet || '')}”</div>
                          </button>
                          <button type="button" class="drawer-small-action danger" data-bm-del="${escapeHtml(bm.id)}" aria-label="Delete bookmark">✕</button>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>
      `;

      backdrop.querySelector('#bm-close-btn')?.addEventListener('click', close);
      backdrop.querySelectorAll('[data-bm-jump]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const bm = this._getBookmarks().find((x) => x.id === btn.getAttribute('data-bm-jump'));
          close();
          if (bm) {
            if (bm.chapterIndex === this.chapterIndex) {
              const targetPage = this._findPageForPara(this.pages, bm.paragraphIndex);
              this._switchPage(targetPage);
            } else {
              this._switchChapter(bm.chapterIndex, bm.paragraphIndex);
            }
          }
        });
      });

      backdrop.querySelectorAll('[data-bm-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.getAttribute('data-bm-del');
          const next = this._getBookmarks().filter((x) => x.id !== id);
          this.book.bookmarks = next;
          this.onBookmarksChange?.(next);
          renderList();
          this.render();
        });
      });
    };

    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) close();
    });
    document.body.appendChild(backdrop);
    renderList();
  }

  _handleRereadReset() {
    const chClozes = this.getChapterClozes();
    if (chClozes.length === 0) {
      this.showToast?.('Long-press a word and tap Cloze first!', 'orange');
      return;
    }
    this.sessionRevealedIds.clear();
    this.activeClozeId = null;
    this.drawer?.close();
    this._openClozeBlank(chClozes[0].id);
    this.showToast?.(`Reread mode active — ${chClozes.length} blanks ready!`, 'green');
  }

  _updateToolbarCounts() {
    const el = this.container.querySelector('#toolbar-cloze-count');
    if (el) el.textContent = String(this.getChapterClozes().length);
  }

  _buildParagraphInnerHtml(paraText, paraClozes, pIdx) {
    const segments = buildParagraphSegments(paraText, paraClozes);

    return segments
      .map((seg) => {
        if (seg.type === 'cloze') {
          const c = seg.cloze;
          const status = getClozeStatus(c);
          const isRevealed = this.sessionRevealedIds.has(c.id);
          const isActive = this.activeClozeId === c.id;
          const widthPx = Math.min(180, Math.max(46, c.text.length * 8.5));

          if (isRevealed) {
            const countTag =
              status === 'green1' || status === 'green2'
                ? `<span class="cloze-count-pip">${c.correctCount}×</span>`
                : '';
            return `<button type="button" class="cloze-pill is-revealed state-${status} ${
              isActive ? 'is-active' : ''
            }" data-cloze-id="${escapeHtml(c.id)}" title="Tap to practice or inspect">${escapeHtml(
              c.text
            )}${countTag}</button>`;
          }

          return `<button type="button" class="cloze-pill is-blank state-${status} ${
            isActive ? 'is-active' : ''
          }" data-cloze-id="${escapeHtml(c.id)}" aria-label="Fill in the blank" title="Tap to fill in the blank"><span class="blank-dashes" style="width:${widthPx}px;"></span></button>`;
        }

        const tokens = tokenizeSegment(seg.text, seg.start);
        return tokens
          .map((tok) => {
            if (tok.type === 'word') {
              return `<span class="word-token" data-para="${pIdx}" data-start="${tok.start}" data-end="${
                tok.end
              }">${escapeHtml(tok.text)}</span>`;
            }
            return escapeHtml(tok.text);
          })
          .join('');
      })
      .join('');
  }

  _renderCurrentPageParagraphs() {
    const proseEl = this.container.querySelector('#book-prose');
    if (!proseEl) return;

    const chapter = this.book.chapters[this.chapterIndex];
    const { startPara, endPara } = this._getCurrentPageRange();
    const chapterClozes = this.getChapterClozes();
    const clozesByPara = new Map();
    for (const c of chapterClozes) {
      if (c.paragraphIndex < startPara || c.paragraphIndex >= endPara) continue;
      if (!clozesByPara.has(c.paragraphIndex)) clozesByPara.set(c.paragraphIndex, []);
      clozesByPara.get(c.paragraphIndex).push(c);
    }

    const htmlParts = [];
    for (let pIdx = startPara; pIdx < endPara; pIdx++) {
      const paraText = chapter.paragraphs[pIdx];
      const paraClozes = clozesByPara.get(pIdx) || [];
      const inner = this._buildParagraphInnerHtml(paraText, paraClozes, pIdx);
      htmlParts.push(`<p class="book-paragraph" data-para-idx="${pIdx}">${inner}</p>`);
    }

    proseEl.innerHTML = htmlParts.join('');
  }

  _renderSingleParagraph(pIdx) {
    const proseEl = this.container.querySelector('#book-prose');
    if (!proseEl) return;
    const pEl = proseEl.querySelector(`.book-paragraph[data-para-idx="${pIdx}"]`);
    if (!pEl) return;

    const chapter = this.book.chapters[this.chapterIndex];
    const paraText = chapter.paragraphs[pIdx];
    if (typeof paraText !== 'string') return;

    const paraClozes = this.getParagraphClozes(pIdx);
    pEl.innerHTML = this._buildParagraphInnerHtml(paraText, paraClozes, pIdx);

    if (this.pendingSelection && this.pendingSelection.paragraphIndex === pIdx) {
      this._applySelectionHighlightDOM();
    }
  }

  _setActivePillClass(clozeId, active) {
    const el = this.container.querySelector(`[data-cloze-id="${CSS.escape(clozeId)}"]`);
    if (el) el.classList.toggle('is-active', active);
  }

  _showDragHud(text) {
    const root = this.container.querySelector('#reader-drag-hud-root');
    if (!root) return;
    root.innerHTML = `
      <div class="drag-selection-hud" role="status">
        <span class="drag-hud-dot"></span>
        <span>Selecting: <strong>“${escapeHtml(text)}”</strong> · slide to expand, lift to confirm</span>
      </div>
    `;
  }

  _hideDragHud() {
    const root = this.container.querySelector('#reader-drag-hud-root');
    if (root) root.innerHTML = '';
  }

  /**
   * Delegated touch & desktop listeners:
   * - TOUCH (iPhone/iPad): NO single-tap selection (scrolling stays 100% accident-free!).
   *   Long-press (~320ms) locks onto the word, then KEEP HOLDING & SLIDE your finger
   *   across neighboring words to highlight a phrase in real time. Lift to show Look up | Cloze!
   * - DESKTOP: Click a word OR drag-select a phrase seamlessly.
   */
  _bindDelegatedProseEvents() {
    const proseEl = this.container.querySelector('#book-prose');
    if (!proseEl) return;

    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;

    proseEl.addEventListener('contextmenu', (e) => {
      if (isCoarsePointer && e.target.closest('.book-paragraph')) {
        e.preventDefault();
      }
    });

    proseEl.addEventListener(
      'touchstart',
      (e) => {
        clearTimeout(this.longPressTimer);
        this._touchMovedBeforeLock = false;
        this._isDragSelecting = false;
        this._touchAnchorWord = null;

        if (e.touches.length !== 1) return;
        if (e.target.closest('[data-cloze-id]')) return;

        const span = e.target.closest('.word-token');
        if (!span) return;

        const touch = e.touches[0];
        this._touchStartX = touch.clientX;
        this._touchStartY = touch.clientY;

        const pIdx = Number(span.getAttribute('data-para'));
        const start = Number(span.getAttribute('data-start'));
        const end = Number(span.getAttribute('data-end'));

        this.longPressTimer = setTimeout(() => {
          if (this._touchMovedBeforeLock) return;
          this._isDragSelecting = true;
          this._touchHandledAt = Date.now();
          this._touchAnchorWord = { paragraphIndex: pIdx, start, end };

          // Close any open popover/drawer cleanly while dragging
          const popRoot = this.container.querySelector('#reader-popover-root');
          if (popRoot) popRoot.innerHTML = '';
          if (this.activeClozeId) {
            this.drawer?.close();
            this.activeClozeId = null;
          }

          if (navigator.vibrate) {
            try { navigator.vibrate(12); } catch {}
          }

          const paraText = this.book.chapters[this.chapterIndex].paragraphs[pIdx];
          this.pendingSelection = {
            paragraphIndex: pIdx,
            start,
            end,
            text: paraText.slice(start, end),
            rect: span.getBoundingClientRect(),
          };
          this._applySelectionHighlightDOM();
          this._showDragHud(this.pendingSelection.text);
        }, 320);
      },
      { passive: true }
    );

    proseEl.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];

        // If long-press has NOT engaged yet, normal scroll cancels long-press cleanly!
        if (!this._isDragSelecting) {
          const dx = Math.abs(touch.clientX - this._touchStartX);
          const dy = Math.abs(touch.clientY - this._touchStartY);
          if (dx > 8 || dy > 8) {
            this._touchMovedBeforeLock = true;
            clearTimeout(this.longPressTimer);
          }
          return;
        }

        // Long-press IS active -> lock page scroll and live-extend phrase under finger!
        e.preventDefault();
        const hit = document.elementFromPoint(touch.clientX, touch.clientY);
        const span = hit?.closest?.('.word-token');
        if (!span || !this._touchAnchorWord) return;

        const pIdx = Number(span.getAttribute('data-para'));
        if (pIdx !== this._touchAnchorWord.paragraphIndex) return;

        const curStart = Number(span.getAttribute('data-start'));
        const curEnd = Number(span.getAttribute('data-end'));
        const nextStart = Math.min(this._touchAnchorWord.start, curStart);
        const nextEnd = Math.max(this._touchAnchorWord.end, curEnd);

        if (nextEnd - nextStart > 120) return;

        const paraClozes = this.getParagraphClozes(pIdx);
        if (hasClozeOverlap(paraClozes, nextStart, nextEnd)) return;

        if (
          this.pendingSelection &&
          this.pendingSelection.start === nextStart &&
          this.pendingSelection.end === nextEnd
        ) {
          return;
        }

        const paraText = this.book.chapters[this.chapterIndex].paragraphs[pIdx];
        const text = paraText.slice(nextStart, nextEnd);
        this.pendingSelection = {
          paragraphIndex: pIdx,
          start: nextStart,
          end: nextEnd,
          text,
          rect: span.getBoundingClientRect(),
        };
        this._applySelectionHighlightDOM();
        this._showDragHud(text);
      },
      { passive: false }
    );

    proseEl.addEventListener(
      'touchend',
      (e) => {
        clearTimeout(this.longPressTimer);
        if (this._isDragSelecting) {
          e.preventDefault();
          this._isDragSelecting = false;
          this._touchAnchorWord = null;
          this._touchHandledAt = Date.now();
          this._hideDragHud();

          if (this.pendingSelection) {
            // Re-anchor popover neatly over the first highlighted span of the phrase
            const anchorRect = this._selectedWordEls[0]?.getBoundingClientRect() || this.pendingSelection.rect;
            this.pendingSelection.rect = anchorRect;
            this._renderPopover();
          }
        }
        // Quick tap on a word on touch devices intentionally does NOTHING -> zero scroll accidents!
      },
      { passive: false }
    );

    proseEl.addEventListener(
      'touchcancel',
      () => {
        clearTimeout(this.longPressTimer);
        this._isDragSelecting = false;
        this._touchAnchorWord = null;
        this._hideDragHud();
      },
      { passive: true }
    );

    proseEl.addEventListener('click', (e) => {
      // 1. Cloze pill click (works identically on both touch & desktop!)
      const pill = e.target.closest('[data-cloze-id]');
      if (pill) {
        e.stopPropagation();
        this._clearPopover();
        this._openClozeBlank(pill.getAttribute('data-cloze-id'));
        return;
      }

      // 2. On touch devices, ignore quick word clicks (long-press + drag handles selection cleanly!)
      if (isCoarsePointer || Date.now() - this._touchHandledAt < 500) {
        if (this.pendingSelection) {
          this._clearPopover();
        }
        return;
      }

      // 3. Desktop mouse click on word (if not a drag selection)
      const sel = window.getSelection();
      if (sel && sel.toString().trim().length > 0) return;

      const span = e.target.closest('.word-token');
      if (!span) return;

      e.stopPropagation();
      const pIdx = Number(span.getAttribute('data-para'));
      const start = Number(span.getAttribute('data-start'));
      const end = Number(span.getAttribute('data-end'));
      this._setPendingSelection(pIdx, start, end, span.getBoundingClientRect());
    });
  }

  _handleTextDragSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return;
    const rawStr = sel.toString();
    if (!rawStr.trim()) return;

    const range = sel.getRangeAt(0);
    const startNode = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const endNode = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;

    const pStart = startNode?.closest?.('.book-paragraph');
    const pEnd = endNode?.closest?.('.book-paragraph');
    if (!pStart || pStart !== pEnd) return;

    const pIdx = Number(pStart.getAttribute('data-para-idx'));
    const paraText = this.book.chapters[this.chapterIndex].paragraphs[pIdx];
    const wordSpans = Array.from(pStart.querySelectorAll('.word-token')).filter((el) => range.intersectsNode(el));
    if (wordSpans.length === 0) return;

    const rawStart = Number(wordSpans[0].getAttribute('data-start'));
    const rawEnd = Number(wordSpans[wordSpans.length - 1].getAttribute('data-end'));
    const trimmed = trimSelectionOffsets(paraText, rawStart, rawEnd);
    if (!trimmed.text) return;

    const paraClozes = this.getParagraphClozes(pIdx);
    if (hasClozeOverlap(paraClozes, trimmed.start, trimmed.end)) {
      sel.removeAllRanges();
      this.showToast?.('Selection overlaps an existing blank.', 'orange');
      return;
    }

    const rect = range.getBoundingClientRect();
    sel.removeAllRanges();
    this._setPendingSelection(pIdx, trimmed.start, trimmed.end, rect);
  }

  _clearSelectionHighlightDOM() {
    for (const el of this._selectedWordEls) {
      el.classList.remove('selected');
    }
    this._selectedWordEls = [];
  }

  _applySelectionHighlightDOM() {
    this._clearSelectionHighlightDOM();
    if (!this.pendingSelection) return;
    const { paragraphIndex, start, end } = this.pendingSelection;
    const pEl = this.container.querySelector(`.book-paragraph[data-para-idx="${paragraphIndex}"]`);
    if (!pEl) return;

    const spans = pEl.querySelectorAll('.word-token');
    for (const el of spans) {
      const s = Number(el.getAttribute('data-start'));
      const e = Number(el.getAttribute('data-end'));
      if (s >= start && e <= end) {
        el.classList.add('selected');
        this._selectedWordEls.push(el);
      }
    }
  }

  _setPendingSelection(paragraphIndex, start, end, rect) {
    const paraText = this.book.chapters[this.chapterIndex].paragraphs[paragraphIndex];
    const text = paraText.slice(start, end);
    if (!text.trim()) return;

    if (this.activeClozeId) {
      this.drawer?.close();
      this.activeClozeId = null;
    }

    this.pendingSelection = { paragraphIndex, start, end, text, rect };
    this._applySelectionHighlightDOM();
    this._renderPopover();
  }

  _extendSelection(direction) {
    if (!this.pendingSelection) return;
    const { paragraphIndex, start, end } = this.pendingSelection;
    const paraEl = this.container.querySelector(`.book-paragraph[data-para-idx="${paragraphIndex}"]`);
    if (!paraEl) return;

    const words = Array.from(paraEl.querySelectorAll('.word-token')).map((el) => ({
      el,
      start: Number(el.getAttribute('data-start')),
      end: Number(el.getAttribute('data-end')),
    }));

    const paraClozes = this.getParagraphClozes(paragraphIndex);

    let nextStart = start;
    let nextEnd = end;

    if (direction === 'left') {
      const prev = [...words].reverse().find((w) => w.end <= start);
      if (!prev) return;
      nextStart = prev.start;
    } else {
      const next = words.find((w) => w.start >= end);
      if (!next) return;
      nextEnd = next.end;
    }

    if (hasClozeOverlap(paraClozes, nextStart, nextEnd)) {
      this.showToast?.('Cannot extend across an existing blank.');
      return;
    }

    const paraText = this.book.chapters[this.chapterIndex].paragraphs[paragraphIndex];
    const matchingEls = words.filter((w) => w.start >= nextStart && w.end <= nextEnd).map((w) => w.el);
    const rect = matchingEls[0]?.getBoundingClientRect() || this.pendingSelection.rect;

    this.pendingSelection = {
      paragraphIndex,
      start: nextStart,
      end: nextEnd,
      text: paraText.slice(nextStart, nextEnd),
      rect,
    };
    this._applySelectionHighlightDOM();
    this._renderPopover();
  }

  _renderPopover() {
    const root = this.container.querySelector('#reader-popover-root');
    if (!root || !this.pendingSelection) return;

    const { text, rect } = this.pendingSelection;
    const centerX = Math.min(window.innerWidth - 150, Math.max(150, rect.left + rect.width / 2));
    const showBelow = rect.top < 150;
    const topY = showBelow ? rect.bottom + 8 : rect.top - 10;

    root.innerHTML = `
      <div
        class="selection-popover ${showBelow ? 'below' : ''}"
        style="left:${centerX}px; top:${topY}px;"
        role="dialog"
        aria-label="Word actions"
      >
        <div class="popover-preview-row">
          <span class="popover-phrase">“${escapeHtml(text)}”</span>
          <div class="popover-extend-group" title="Adjust selection by one word">
            <button type="button" class="popover-extend-btn" id="pop-ext-left">←</button>
            <button type="button" class="popover-extend-btn" id="pop-ext-right">→</button>
          </div>
        </div>
        <div class="popover-actions">
          <button type="button" class="popover-btn lookup" id="pop-lookup-btn">
            <span>🔍 Look up</span>
          </button>
          <button type="button" class="popover-btn cloze" id="pop-cloze-btn">
            <span>✦ Cloze</span>
          </button>
        </div>
      </div>
    `;

    root.querySelector('.selection-popover')?.addEventListener('click', (e) => e.stopPropagation());
    root.querySelector('#pop-ext-left')?.addEventListener('click', () => this._extendSelection('left'));
    root.querySelector('#pop-ext-right')?.addEventListener('click', () => this._extendSelection('right'));

    root.querySelector('#pop-lookup-btn')?.addEventListener('click', () => {
      const sel = this.pendingSelection;
      const paraText = this.book.chapters[this.chapterIndex].paragraphs[sel.paragraphIndex];
      const ctx = extractSentenceContext(paraText, sel.start, sel.end);
      this._clearPopover();
      this.onLookup?.(sel.text, ctx.sentenceText, {
        canCloze: true,
        onCloze: () => this._commitCloze(sel),
      });
    });

    root.querySelector('#pop-cloze-btn')?.addEventListener('click', () => {
      const sel = this.pendingSelection;
      this._clearPopover();
      this._commitCloze(sel);
    });
  }

  async _commitCloze(sel) {
    const paraText = this.book.chapters[this.chapterIndex].paragraphs[sel.paragraphIndex];
    const paraClozes = this.getParagraphClozes(sel.paragraphIndex);
    if (hasClozeOverlap(paraClozes, sel.start, sel.end)) {
      this.showToast?.('That spot is already blanked out.', 'orange');
      return;
    }

    const ctx = extractSentenceContext(paraText, sel.start, sel.end);
    const created = await this.onCreateCloze({
      bookId: this.book.id,
      chapterIndex: this.chapterIndex,
      paragraphIndex: sel.paragraphIndex,
      start: sel.start,
      end: sel.end,
      text: sel.text,
      sentenceText: ctx.sentenceText,
      sentenceStart: ctx.sentenceStart,
      sentenceEnd: ctx.sentenceEnd,
    });

    this.sessionRevealedIds.delete(created.id);
    this._renderSingleParagraph(created.paragraphIndex);
    this.showToast?.(`Blanked out “${created.text}”`, 'orange');
  }

  _openClozeBlank(clozeId) {
    const chClozes = this.getChapterClozes();
    const idx = chClozes.findIndex((c) => c.id === clozeId);
    if (idx === -1) return;

    const cloze = chClozes[idx];

    const targetPage = this._findPageForPara(this.pages, cloze.paragraphIndex);
    if (targetPage !== this.pageIndex) {
      this.pageIndex = targetPage;
      this._persistCurrentLocation();
      this.render();
    }

    const prevActiveId = this.activeClozeId;
    this.activeClozeId = cloze.id;

    if (prevActiveId && prevActiveId !== cloze.id) {
      this._setActivePillClass(prevActiveId, false);
    }

    const wasRevealed = this.sessionRevealedIds.has(cloze.id);
    this.sessionRevealedIds.delete(cloze.id);

    if (wasRevealed) {
      this._renderSingleParagraph(cloze.paragraphIndex);
    } else {
      this._setActivePillClass(cloze.id, true);
    }

    const remainingAfter = chClozes.some((c, i) => i > idx && !this.sessionRevealedIds.has(c.id));
    this.drawer.open(cloze, { hasNextBlank: remainingAfter });

    requestAnimationFrame(() => {
      const el = this.container.querySelector(`[data-cloze-id="${CSS.escape(cloze.id)}"]`);
      if (el) {
        const rect = el.getBoundingClientRect();
        const targetY = window.scrollY + rect.top - Math.min(220, window.innerHeight * 0.28);
        window.scrollTo({ top: Math.max(0, targetY), behavior: 'smooth' });
      }
    });
  }

  _advanceToNextBlank() {
    const chClozes = this.getChapterClozes();
    const currentIdx = chClozes.findIndex((c) => c.id === this.activeClozeId);

    let next = chClozes.slice(currentIdx + 1).find((c) => !this.sessionRevealedIds.has(c.id));
    if (!next) {
      next = chClozes.find((c) => !this.sessionRevealedIds.has(c.id));
    }

    if (next) {
      this._openClozeBlank(next.id);
    } else {
      const prevActiveId = this.activeClozeId;
      this.drawer?.close();
      this.activeClozeId = null;
      if (prevActiveId) this._setActivePillClass(prevActiveId, false);
      this.showToast?.('All blanks in this chapter completed! 🎉', 'green');
    }
  }

  _clearPopover() {
    this.pendingSelection = null;
    this._clearSelectionHighlightDOM();
    const root = this.container.querySelector('#reader-popover-root');
    if (root) root.innerHTML = '';
  }

  _handleDocumentClick() {
    if (Date.now() - this._touchHandledAt < 500) return;
    if (this.pendingSelection) {
      this._clearPopover();
    }
  }
}
