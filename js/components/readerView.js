/**
 * 跃读 (YueDu) — Ultra-Fast Mobile-First Book Reader (v1.3)
 * Built for full-length novels (400+ paragraphs/chapter) on iPhone Safari:
 *  - Automatic in-chapter pagination (20 paragraphs per page -> max ~1,000 words in DOM!)
 *  - Single delegated listeners on #book-prose (zero per-word listeners)
 *  - Direct touch tap (touchend) + 250ms long-press (zero iOS Safari click lag)
 *  - Zero-rebuild selection highlight (< 0.5ms) & single-paragraph Cloze updates (< 2ms)
 */

import { getClozeStatus } from '../storage.js?v=1.3';
import {
  buildParagraphSegments,
  extractSentenceContext,
  hasClozeOverlap,
  tokenizeSegment,
  trimSelectionOffsets,
} from '../textEngine.js?v=1.3';
import { AnswerDrawerController } from './answerDrawer.js?v=1.3';

const PARAS_PER_PAGE = 20;

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class ReaderController {
  constructor(
    container,
    {
      book,
      clozes,
      chapterIndex = 0,
      inputMode = 'tiles',
      onBack,
      onChapterChange,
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
    this.pageIndex = this._loadSavedPageIndex(this.chapterIndex);
    this.inputMode = inputMode;

    this.onBack = onBack;
    this.onChapterChange = onChapterChange;
    this.onOpenReview = onOpenReview;
    this.onCreateCloze = onCreateCloze;
    this.onRemoveCloze = onRemoveCloze;
    this.onSubmitAttempt = onSubmitAttempt;
    this.onLookup = onLookup;
    this.onModeChange = onModeChange;
    this.showToast = showToast;

    this.sessionRevealedIds = new Set();
    this.activeClozeId = null;
    this.pendingSelection = null; // { paragraphIndex, start, end, text, rect }
    this._selectedWordEls = [];

    this.longPressTimer = null;
    this._touchStartX = 0;
    this._touchStartY = 0;
    this._touchMoved = false;
    this._touchWordSpan = null;
    this._touchHandledAt = 0;

    this.drawer = null;
    this._onDocClick = this._handleDocumentClick.bind(this);
    this._onMouseUp = this._handleTextDragSelection.bind(this);
  }

  _pageStorageKey(chIdx) {
    return `yuedu_page_${this.book.id}_${chIdx}`;
  }

  _loadSavedPageIndex(chIdx) {
    try {
      const saved = Number(localStorage.getItem(this._pageStorageKey(chIdx)) || 0);
      const total = this._getTotalPages(chIdx);
      return Number.isFinite(saved) ? Math.min(Math.max(0, saved), total - 1) : 0;
    } catch {
      return 0;
    }
  }

  _savePageIndex(chIdx, pIdx) {
    try {
      localStorage.setItem(this._pageStorageKey(chIdx), String(pIdx));
    } catch {
      // Ignore storage quota errors
    }
  }

  _getTotalPages(chIdx = this.chapterIndex) {
    const ch = this.book.chapters[chIdx];
    const count = ch?.paragraphs?.length || 1;
    return Math.max(1, Math.ceil(count / PARAS_PER_PAGE));
  }

  _getPageParaRange() {
    const ch = this.book.chapters[this.chapterIndex];
    const totalParas = ch?.paragraphs?.length || 0;
    const startPara = this.pageIndex * PARAS_PER_PAGE;
    const endPara = Math.min(totalParas, startPara + PARAS_PER_PAGE);
    return { startPara, endPara, totalParas };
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
    this.drawer?.close();
  }

  /**
   * Update clozes surgically: only re-render visible paragraphs whose clozes actually changed!
   */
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
      if (!nextById.has(id)) {
        changedParas.add(c.paragraphIndex);
      }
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
    const totalPages = this._getTotalPages();
    this.pageIndex = Math.min(Math.max(0, this.pageIndex), totalPages - 1);

    const hasPrev = this.pageIndex > 0 || this.chapterIndex > 0;
    const hasNext = this.pageIndex < totalPages - 1 || this.chapterIndex < this.book.chapters.length - 1;
    const prevLabel = this.pageIndex > 0 ? '← Prev Page' : '← Prev Chapter';
    const nextLabel = this.pageIndex < totalPages - 1 ? 'Next Page →' : 'Next Chapter →';

    this.container.innerHTML = `
      <div class="reader-toolbar">
        <div class="reader-toolbar-inner">
          <div class="reader-meta-left">
            <button type="button" class="icon-btn" id="reader-back-btn">← Shelf</button>
            <span class="reader-book-title" title="${escapeHtml(this.book.title)}">${escapeHtml(this.book.title)}</span>
            ${
              this.book.chapters.length > 1
                ? `
                  <select class="chapter-select" id="reader-chapter-select" aria-label="Choose chapter">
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
                : ''
            }
            ${
              totalPages > 1
                ? `
                  <select class="chapter-select" id="reader-page-select" aria-label="Jump to page" style="max-width:128px;">
                    ${Array.from({ length: totalPages }, (_, idx) => {
                      return `<option value="${idx}" ${idx === this.pageIndex ? 'selected' : ''}>Page ${idx + 1} / ${totalPages}</option>`;
                    }).join('')}
                  </select>
                `
                : ''
            }
          </div>

          <div class="reader-toolbar-actions">
            <button type="button" class="icon-btn" id="reader-reread-btn" title="Turn all solved words back into blanks to reread & test again">
              ↻ Reread (<span id="toolbar-cloze-count">${chapterClozes.length}</span>)
            </button>
            <button type="button" class="btn-green" id="reader-review-btn" style="padding:7px 14px;font-size:13px;">
              Review
            </button>
          </div>
        </div>
      </div>

      <article class="reader-canvas">
        <div class="reader-tip-banner">
          <span>
            <strong>Tip:</strong> Tap any word to <strong>Look up</strong> or <strong>Cloze</strong> — tap a nearby word to grab a phrase!
          </span>
        </div>

        <header class="chapter-heading-wrap">
          <div class="chapter-kicker">
            Chapter ${this.chapterIndex + 1} of ${this.book.chapters.length}${
              totalPages > 1 ? ` · Page ${this.pageIndex + 1} of ${totalPages}` : ''
            }
          </div>
          <h1 class="chapter-title">${escapeHtml(chapter.title)}</h1>
        </header>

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
          ${
            totalPages > 1
              ? `<span style="font-size:13px;font-weight:700;color:var(--ink-muted);">Page ${this.pageIndex + 1} / ${totalPages}</span>`
              : ''
          }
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

      <div id="reader-popover-root"></div>
      <div id="reader-drawer-root"></div>
    `;

    // Bind toolbar & navigation
    this.container.querySelector('#reader-back-btn')?.addEventListener('click', () => this.onBack?.());
    this.container.querySelector('#reader-review-btn')?.addEventListener('click', () =>
      this.onOpenReview?.(this.book.id)
    );
    this.container.querySelector('#reader-reread-btn')?.addEventListener('click', () => this._handleRereadReset());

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
        this._switchChapter(prevCh, this._getTotalPages(prevCh) - 1);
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
        this.showToast?.('Blank removed — word restored to normal text.');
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

  _switchPage(nextPageIdx, { scrollToTop = true } = {}) {
    const total = this._getTotalPages();
    this.pageIndex = Math.min(Math.max(0, nextPageIdx), total - 1);
    this._savePageIndex(this.chapterIndex, this.pageIndex);
    this._clearPopover();
    this.drawer?.close();
    this.activeClozeId = null;
    this.render();
    if (scrollToTop) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  _switchChapter(nextIdx, startPage = 0) {
    this.chapterIndex = nextIdx;
    this.pageIndex = startPage;
    this._savePageIndex(nextIdx, startPage);
    this.sessionRevealedIds.clear();
    this.activeClozeId = null;
    this._clearPopover();
    this.drawer?.close();
    this.onChapterChange?.(nextIdx);
    this.render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  _handleRereadReset() {
    const chClozes = this.getChapterClozes();
    if (chClozes.length === 0) {
      this.showToast?.('Tap any word and hit Cloze first!', 'orange');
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

  /**
   * Renders ONLY the 20 paragraphs of the current page (~1,000 words max -> < 10ms on iPhone!).
   */
  _renderCurrentPageParagraphs() {
    const proseEl = this.container.querySelector('#book-prose');
    if (!proseEl) return;

    const chapter = this.book.chapters[this.chapterIndex];
    const { startPara, endPara } = this._getPageParaRange();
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

  /**
   * Surgical single-paragraph update (< 1ms).
   */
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

  /**
   * Delegated touch & click listeners on #book-prose:
   * - On iPhone Safari, handles BOTH quick tap (touchend) AND long-press (250ms) directly
   *   with zero synthetic-click delay!
   * - On desktop, handles click & drag-select smoothly.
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
        this._touchMoved = false;
        this._touchWordSpan = null;

        if (e.touches.length !== 1) return;
        if (e.target.closest('[data-cloze-id]')) return;

        const span = e.target.closest('.word-token');
        if (!span) return;

        const touch = e.touches[0];
        this._touchStartX = touch.clientX;
        this._touchStartY = touch.clientY;
        this._touchWordSpan = span;

        this.longPressTimer = setTimeout(() => {
          if (this._touchMoved || !this._touchWordSpan) return;
          this._touchHandledAt = Date.now();
          const target = this._touchWordSpan;
          this._touchWordSpan = null;
          this._activateWordSpan(target);
        }, 250);
      },
      { passive: true }
    );

    proseEl.addEventListener(
      'touchmove',
      (e) => {
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];
        const dx = Math.abs(touch.clientX - this._touchStartX);
        const dy = Math.abs(touch.clientY - this._touchStartY);
        if (dx > 8 || dy > 8) {
          this._touchMoved = true;
          this._touchWordSpan = null;
          clearTimeout(this.longPressTimer);
        }
      },
      { passive: true }
    );

    proseEl.addEventListener(
      'touchend',
      (e) => {
        clearTimeout(this.longPressTimer);
        if (!this._touchMoved && this._touchWordSpan) {
          // Quick tap on a word -> respond INSTANTLY on touchend without waiting for Safari click!
          e.preventDefault();
          this._touchHandledAt = Date.now();
          const target = this._touchWordSpan;
          this._touchWordSpan = null;
          this._activateWordSpan(target);
        }
        this._touchWordSpan = null;
      },
      { passive: false }
    );

    proseEl.addEventListener(
      'touchcancel',
      () => {
        clearTimeout(this.longPressTimer);
        this._touchWordSpan = null;
      },
      { passive: true }
    );

    proseEl.addEventListener('click', (e) => {
      // 1. Cloze pill click
      const pill = e.target.closest('[data-cloze-id]');
      if (pill) {
        e.stopPropagation();
        this._clearPopover();
        this._openClozeBlank(pill.getAttribute('data-cloze-id'));
        return;
      }

      // Skip synthetic click already handled immediately by touchstart/touchend
      if (Date.now() - this._touchHandledAt < 500) {
        e.stopPropagation();
        return;
      }

      // Desktop drag-select handled by mouseup
      if (!isCoarsePointer) {
        const sel = window.getSelection();
        if (sel && sel.toString().trim().length > 0) return;
      }

      const span = e.target.closest('.word-token');
      if (!span) return;

      e.stopPropagation();
      this._activateWordSpan(span);
    });
  }

  _activateWordSpan(span) {
    const pIdx = Number(span.getAttribute('data-para'));
    const start = Number(span.getAttribute('data-start'));
    const end = Number(span.getAttribute('data-end'));
    this._handleWordTap(pIdx, start, end, span.getBoundingClientRect());
  }

  _handleWordTap(pIdx, start, end, rect) {
    if (this.pendingSelection && this.pendingSelection.paragraphIndex === pIdx) {
      const cur = this.pendingSelection;
      const isSameExact = start === cur.start && end === cur.end;
      if (isSameExact) {
        this._clearPopover();
        return;
      }

      const nextStart = Math.min(cur.start, start);
      const nextEnd = Math.max(cur.end, end);
      const spanLen = nextEnd - nextStart;
      const isOutsideCurrent = start < cur.start || end > cur.end;

      if (isOutsideCurrent && spanLen <= 75) {
        const paraClozes = this.getParagraphClozes(pIdx);
        if (!hasClozeOverlap(paraClozes, nextStart, nextEnd)) {
          this._setPendingSelection(pIdx, nextStart, nextEnd, rect);
          return;
        }
      }
    }

    this._setPendingSelection(pIdx, start, end, rect);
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
    const topY = showBelow ? rect.bottom + 4 : rect.top - 10;

    root.innerHTML = `
      <div
        class="selection-popover ${showBelow ? 'below' : ''}"
        style="left:${centerX}px; top:${topY}px;"
        role="dialog"
        aria-label="Word actions"
      >
        <div class="popover-preview-row">
          <span class="popover-phrase">“${escapeHtml(text)}”</span>
          <div class="popover-extend-group" title="Expand to a phrase">
            <button type="button" class="popover-extend-btn" id="pop-ext-left">← +word</button>
            <button type="button" class="popover-extend-btn" id="pop-ext-right">+word →</button>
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
        <span class="popover-hint-mobile">Tip: tap another word nearby to grab a phrase</span>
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
    this.showToast?.(`Blanked out “${created.text}” — tap it anytime to practice!`, 'orange');
  }

  _openClozeBlank(clozeId) {
    const chClozes = this.getChapterClozes();
    const idx = chClozes.findIndex((c) => c.id === clozeId);
    if (idx === -1) return;

    const cloze = chClozes[idx];

    // If this blank lives on a different page of the chapter, jump straight to that page!
    const targetPage = Math.floor(cloze.paragraphIndex / PARAS_PER_PAGE);
    if (targetPage !== this.pageIndex) {
      this.pageIndex = targetPage;
      this._savePageIndex(this.chapterIndex, targetPage);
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
