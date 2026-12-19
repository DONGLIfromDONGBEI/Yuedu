/**
 * 跃读 (YueDu) — Calm Book Reader with Word/Phrase Selection, English-First Lookup,
 * Immediate Cloze Masking, Inline Mastery Pills, and Reread Flow.
 */

import { getClozeStatus } from '../storage.js';
import {
  buildParagraphSegments,
  extractSentenceContext,
  hasClozeOverlap,
  tokenizeSegment,
  trimSelectionOffsets,
} from '../textEngine.js';
import { AnswerDrawerController } from './answerDrawer.js';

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

    // Tracks which clozes were answered in THIS reading session (stay visible colored until next reread)
    this.sessionRevealedIds = new Set();
    this.activeClozeId = null;
    this.pendingSelection = null; // { paragraphIndex, start, end, text, rect }
    this.longPressTimer = null;

    this.drawer = null;
    this._onDocClick = this._handleDocumentClick.bind(this);
    this._onMouseUp = this._handleTextDragSelection.bind(this);
  }

  mount() {
    document.addEventListener('click', this._onDocClick);
    document.addEventListener('mouseup', this._onMouseUp);
    this.render();
  }

  destroy() {
    document.removeEventListener('click', this._onDocClick);
    document.removeEventListener('mouseup', this._onMouseUp);
    this._clearPopover();
    this.drawer?.close();
  }

  updateClozes(nextClozes) {
    this.clozes = nextClozes;
    this._renderProseOnly();
    this._updateToolbarCounts();
  }

  getChapterClozes() {
    return this.clozes
      .filter((c) => c.bookId === this.book.id && c.chapterIndex === this.chapterIndex)
      .sort((a, b) => (a.paragraphIndex !== b.paragraphIndex ? a.paragraphIndex - b.paragraphIndex : a.start - b.start));
  }

  render() {
    const chapter = this.book.chapters[this.chapterIndex];
    const chapterClozes = this.getChapterClozes();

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
          </div>

          <div class="reader-toolbar-actions">
            <button type="button" class="icon-btn" id="reader-reread-btn" title="Turn all solved words back into blanks to reread & test again">
              ↻ Reread (<span id="toolbar-cloze-count">${chapterClozes.length}</span>)
            </button>
            <button type="button" class="btn-green" id="reader-review-btn" style="padding:7px 14px;font-size:13px;">
              Sentence Review
            </button>
          </div>
        </div>
      </div>

      <article class="reader-canvas">
        <div class="reader-tip-banner">
          <span>
            <strong>Tip:</strong> Tap, long-press, or drag across any word/phrase to <strong>Look up</strong> or <strong>Cloze</strong>. Tap any blank to practice!
          </span>
        </div>

        <header class="chapter-heading-wrap">
          <div class="chapter-kicker">Chapter ${this.chapterIndex + 1} of ${this.book.chapters.length}</div>
          <h1 class="chapter-title">${escapeHtml(chapter.title)}</h1>
        </header>

        <div class="book-prose" id="book-prose"></div>

        <footer class="chapter-footer-nav">
          <button
            type="button"
            class="btn-soft"
            id="prev-chapter-btn"
            ${this.chapterIndex === 0 ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}
          >
            ← Previous Chapter
          </button>
          <button
            type="button"
            class="btn-primary"
            id="next-chapter-btn"
            ${this.chapterIndex >= this.book.chapters.length - 1 ? 'disabled style="opacity:0.4;cursor:not-allowed;"' : ''}
          >
            Next Chapter →
          </button>
        </footer>
      </article>

      <div id="reader-popover-root"></div>
      <div id="reader-drawer-root"></div>
    `;

    // Bind toolbar & chapter navigation
    this.container.querySelector('#reader-back-btn')?.addEventListener('click', () => this.onBack?.());
    this.container.querySelector('#reader-review-btn')?.addEventListener('click', () =>
      this.onOpenReview?.(this.book.id)
    );
    this.container.querySelector('#reader-reread-btn')?.addEventListener('click', () => this._handleRereadReset());

    this.container.querySelector('#reader-chapter-select')?.addEventListener('change', (e) => {
      this._switchChapter(Number(e.target.value));
    });
    this.container.querySelector('#prev-chapter-btn')?.addEventListener('click', () => {
      if (this.chapterIndex > 0) this._switchChapter(this.chapterIndex - 1);
    });
    this.container.querySelector('#next-chapter-btn')?.addEventListener('click', () => {
      if (this.chapterIndex < this.book.chapters.length - 1) this._switchChapter(this.chapterIndex + 1);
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
        this._renderProseOnly();
        return updated;
      },
      onContinue: () => this._advanceToNextBlank(),
      onLookup: (text, sentence) => this.onLookup?.(text, sentence, { canCloze: false }),
      onRemoveCloze: async (clozeId) => {
        await this.onRemoveCloze(clozeId);
        this.sessionRevealedIds.delete(clozeId);
        this.activeClozeId = null;
        this.showToast?.('Blank removed — word restored to normal text.');
      },
      onClose: () => {
        this.activeClozeId = null;
        this._renderProseOnly();
      },
    });

    this._renderProseOnly();
  }

  _switchChapter(nextIdx) {
    this.chapterIndex = nextIdx;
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
      this.showToast?.('Select any word or phrase and tap Cloze first!', 'orange');
      return;
    }
    this.sessionRevealedIds.clear();
    this.activeClozeId = null;
    this.drawer?.close();
    this._renderProseOnly();
    // Open the very first blank so user can leap straight into rereading
    this._openClozeBlank(chClozes[0].id);
    this.showToast?.(`Reread mode active — ${chClozes.length} blanks ready!`, 'green');
  }

  _updateToolbarCounts() {
    const el = this.container.querySelector('#toolbar-cloze-count');
    if (el) el.textContent = String(this.getChapterClozes().length);
  }

  _renderProseOnly() {
    const proseEl = this.container.querySelector('#book-prose');
    if (!proseEl) return;

    const chapter = this.book.chapters[this.chapterIndex];
    const chapterClozes = this.getChapterClozes();
    const clozesByPara = new Map();
    for (const c of chapterClozes) {
      if (!clozesByPara.has(c.paragraphIndex)) clozesByPara.set(c.paragraphIndex, []);
      clozesByPara.get(c.paragraphIndex).push(c);
    }

    proseEl.innerHTML = chapter.paragraphs
      .map((paraText, pIdx) => {
        const paraClozes = clozesByPara.get(pIdx) || [];
        const segments = buildParagraphSegments(paraText, paraClozes);

        const innerHtml = segments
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

            // Plain text segment -> tokenize words for instant tap/long-press & phrase extension
            const tokens = tokenizeSegment(seg.text, seg.start);
            return tokens
              .map((tok) => {
                if (tok.type === 'word') {
                  const isSelected =
                    this.pendingSelection &&
                    this.pendingSelection.paragraphIndex === pIdx &&
                    tok.start >= this.pendingSelection.start &&
                    tok.end <= this.pendingSelection.end;

                  return `<span class="word-token ${isSelected ? 'selected' : ''}" data-para="${pIdx}" data-start="${
                    tok.start
                  }" data-end="${tok.end}">${escapeHtml(tok.text)}</span>`;
                }
                return escapeHtml(tok.text);
              })
              .join('');
          })
          .join('');

        return `<p class="book-paragraph" data-para-idx="${pIdx}">${innerHtml}</p>`;
      })
      .join('');

    this._bindProseEvents(proseEl);
  }

  _bindProseEvents(proseEl) {
    // Cloze pill clicks -> open Bottom Answer Drawer
    proseEl.querySelectorAll('[data-cloze-id]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this._clearPopover();
        const clozeId = btn.getAttribute('data-cloze-id');
        this._openClozeBlank(clozeId);
      });
    });

    // Word token tap, two-tap phrase extend, & touch long-press (Safari-safe)
    const isCoarsePointer = window.matchMedia?.('(pointer: coarse)')?.matches;
    proseEl.querySelectorAll('.word-token').forEach((span) => {
      let touchMoved = false;
      let longPressFired = false;

      span.addEventListener('contextmenu', (e) => {
        if (isCoarsePointer) e.preventDefault();
      });

      span.addEventListener('click', (e) => {
        if (longPressFired) {
          longPressFired = false;
          e.stopPropagation();
          return;
        }
        // If user just finished dragging a multi-word text selection on desktop, let mouseup handle it
        const sel = window.getSelection();
        if (!isCoarsePointer && sel && sel.toString().trim().length > 0) return;

        e.stopPropagation();
        const pIdx = Number(span.getAttribute('data-para'));
        const start = Number(span.getAttribute('data-start'));
        const end = Number(span.getAttribute('data-end'));
        const rect = span.getBoundingClientRect();
        this._handleWordTap(pIdx, start, end, rect);
      });

      span.addEventListener(
        'touchstart',
        () => {
          touchMoved = false;
          longPressFired = false;
          clearTimeout(this.longPressTimer);
          this.longPressTimer = setTimeout(() => {
            if (touchMoved) return;
            longPressFired = true;
            const pIdx = Number(span.getAttribute('data-para'));
            const start = Number(span.getAttribute('data-start'));
            const end = Number(span.getAttribute('data-end'));
            const rect = span.getBoundingClientRect();
            this._handleWordTap(pIdx, start, end, rect);
          }, 300);
        },
        { passive: true }
      );

      span.addEventListener('touchend', () => clearTimeout(this.longPressTimer), { passive: true });
      span.addEventListener(
        'touchmove',
        () => {
          touchMoved = true;
          clearTimeout(this.longPressTimer);
        },
        { passive: true }
      );
    });
  }

  _handleWordTap(pIdx, start, end, rect) {
    // Two-tap phrase selection: if a word is already selected in the same paragraph
    // and the user taps a nearby word (within ~75 chars), span the entire phrase A -> B!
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
        const paraClozes = this.getChapterClozes().filter((c) => c.paragraphIndex === pIdx);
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

    // Find intersecting word spans inside this paragraph
    const wordSpans = Array.from(pStart.querySelectorAll('.word-token')).filter((el) => range.intersectsNode(el));
    if (wordSpans.length === 0) return;

    const rawStart = Number(wordSpans[0].getAttribute('data-start'));
    const rawEnd = Number(wordSpans[wordSpans.length - 1].getAttribute('data-end'));
    const trimmed = trimSelectionOffsets(paraText, rawStart, rawEnd);
    if (!trimmed.text) return;

    // Check overlap with existing clozes
    const paraClozes = this.getChapterClozes().filter((c) => c.paragraphIndex === pIdx);
    if (hasClozeOverlap(paraClozes, trimmed.start, trimmed.end)) {
      sel.removeAllRanges();
      this.showToast?.('Selection overlaps an existing blank.', 'orange');
      return;
    }

    const rect = range.getBoundingClientRect();
    sel.removeAllRanges();
    this._setPendingSelection(pIdx, trimmed.start, trimmed.end, rect);
  }

  _setPendingSelection(paragraphIndex, start, end, rect) {
    const paraText = this.book.chapters[this.chapterIndex].paragraphs[paragraphIndex];
    const text = paraText.slice(start, end);
    if (!text.trim()) return;

    // Close drawer if open so user sees popover cleanly
    if (this.activeClozeId) {
      this.drawer?.close();
      this.activeClozeId = null;
    }

    this.pendingSelection = { paragraphIndex, start, end, text, rect };
    this._renderProseOnly();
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

    const paraClozes = this.getChapterClozes().filter((c) => c.paragraphIndex === paragraphIndex);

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
    this._renderProseOnly();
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
    const paraClozes = this.getChapterClozes().filter((c) => c.paragraphIndex === sel.paragraphIndex);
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

    // Immediately masked as gray blank (NOT revealed)
    this.sessionRevealedIds.delete(created.id);
    this.showToast?.(`Blanked out “${created.text}” — tap it anytime to practice!`, 'orange');
  }

  _openClozeBlank(clozeId) {
    const chClozes = this.getChapterClozes();
    const idx = chClozes.findIndex((c) => c.id === clozeId);
    if (idx === -1) return;

    const cloze = chClozes[idx];
    this.activeClozeId = cloze.id;
    // If clicking an already-revealed pill during the session, re-blank it so the user can re-practice right away!
    this.sessionRevealedIds.delete(cloze.id);
    this._renderProseOnly();

    const remainingAfter = chClozes.some((c, i) => i > idx && !this.sessionRevealedIds.has(c.id));
    this.drawer.open(cloze, { hasNextBlank: remainingAfter });

    // Smoothly scroll the active blank into the upper-middle viewport above the bottom drawer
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

    // Find next unrevealed blank after current index
    let next = chClozes.slice(currentIdx + 1).find((c) => !this.sessionRevealedIds.has(c.id));
    // Or wrap around if earlier blanks in this chapter are still unrevealed
    if (!next) {
      next = chClozes.find((c) => !this.sessionRevealedIds.has(c.id));
    }

    if (next) {
      this._openClozeBlank(next.id);
    } else {
      this.drawer?.close();
      this.activeClozeId = null;
      this._renderProseOnly();
      this.showToast?.('All blanks in this chapter completed! 🎉', 'green');
    }
  }

  _clearPopover() {
    this.pendingSelection = null;
    const root = this.container.querySelector('#reader-popover-root');
    if (root) root.innerHTML = '';
    this._renderProseOnly();
  }

  _handleDocumentClick() {
    if (this.pendingSelection) {
      this._clearPopover();
    }
  }
}
