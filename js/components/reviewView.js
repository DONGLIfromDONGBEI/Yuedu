/**
 * 跃读 (YueDu) — Dedicated Anki-Style Sentence-by-Sentence Review (v1.5)
 * Three immersive stages:
 *  1. 'lobby'   — Pick Book, Mastery Filter, and Order (Book Flow / Earliest / Latest / Random) + Start Drill
 *  2. 'drill'   — Distraction-free single-sentence focus stage with progress bar, ← Exit, and Bottom Answer Drawer
 *  3. 'summary' — Session score, accuracy %, recalled/missed stats, missed-word recap, and Retry Missed CTA
 */

import { computeClozeStats, getClozeStatus } from '../storage.js?v=1.6.1';
import { AnswerDrawerController } from './answerDrawer.js?v=1.6.1';
import { isSoundEnabled, playDrillCompleteSound } from '../soundEffects.js?v=1.6.1';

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
      onToggleSound,
      showToast,
    }
  ) {
    this.container = container;
    this.books = books;
    this.clozes = clozes;
    this.bookFilter = initialBookId || 'all';
    this.statusFilter = 'all'; // 'all' | 'practice' | 'mastered'
    this.sortOrder = 'random'; // 'book' | 'earliest' | 'latest' | 'random'
    this.inputMode = inputMode;

    this.onBack = onBack;
    this.onOpenBookChapter = onOpenBookChapter;
    this.onSubmitAttempt = onSubmitAttempt;
    this.onRemoveCloze = onRemoveCloze;
    this.onLookup = onLookup;
    this.onModeChange = onModeChange;
    this.onToggleSound = onToggleSound;
    this.showToast = showToast;

    // 3-stage UI state
    this.stage = 'lobby'; // 'lobby' | 'drill' | 'summary'
    this.drawer = null;

    // Active drill session state (locked queue so answers never shuffle/drop mid-drill!)
    this.drillQueue = []; // array of sentence groups: [{ key, bookId, chapterIndex, paragraphIndex, sentenceText, clozes }]
    this.drillSteps = []; // flat ordered steps: [{ cardIdx, clozeId }]
    this.currentStepIdx = 0;
    this.drillRevealedIds = new Set();
    this.sessionStats = this._createEmptyStats();
  }

  _createEmptyStats() {
    return {
      startedAt: Date.now(),
      answered: 0,
      correct: 0,
      wrong: 0,
      newlyMastered: 0,
      missedIds: [],
    };
  }

  mount() {
    this.render();
  }

  destroy() {
    document.body.classList.remove('is-drill-mode');
    if (this.drawer) {
      this.drawer.onClose = null;
      this.drawer.close();
      this.drawer = null;
    }
  }

  updateClozes(nextClozes) {
    this.clozes = nextClozes;
    if (this.stage === 'lobby') {
      this.render();
    } else if (this.stage === 'drill') {
      this._syncDrillClozesFromMaster();
      this._renderDrillCardOnly();
    }
  }

  _syncDrillClozesFromMaster() {
    const map = new Map(this.clozes.map((c) => [c.id, c]));
    for (const card of this.drillQueue) {
      card.clozes = card.clozes.map((c) => map.get(c.id)).filter(Boolean);
    }
  }

  _getMatchingClozes() {
    return this.clozes.filter((c) => {
      if (this.bookFilter !== 'all' && c.bookId !== this.bookFilter) return false;
      const st = getClozeStatus(c);
      if (this.statusFilter === 'practice') return st === 'gray' || st === 'yellow';
      if (this.statusFilter === 'mastered') return st === 'green1' || st === 'green2';
      return true;
    });
  }

  /**
   * Build ordered sentence cards from a cloze list using the selected sortOrder.
   */
  _buildOrderedCards(clozeList, sortOrder = this.sortOrder) {
    const groups = [];
    const byKey = new Map();

    for (const c of clozeList) {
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
      g.clozes.sort((a, b) => (a.sentenceStart ?? a.start) - (b.sentenceStart ?? b.start));
    }

    if (sortOrder === 'earliest') {
      groups.sort((a, b) => a.earliestCreatedAt - b.earliestCreatedAt);
    } else if (sortOrder === 'latest') {
      groups.sort((a, b) => b.latestCreatedAt - a.latestCreatedAt);
    } else if (sortOrder === 'random') {
      return shuffleArray(groups);
    } else {
      groups.sort((a, b) => {
        if (a.bookId !== b.bookId) return a.bookId.localeCompare(b.bookId);
        if (a.chapterIndex !== b.chapterIndex) return a.chapterIndex - b.chapterIndex;
        if (a.paragraphIndex !== b.paragraphIndex) return a.paragraphIndex - b.paragraphIndex;
        return (a.clozes[0]?.start || 0) - (b.clozes[0]?.start || 0);
      });
    }

    return groups;
  }

  _startDrillSession({ customClozes = null, startClozeId = null } = {}) {
    const sourceClozes = customClozes || this._getMatchingClozes();
    if (sourceClozes.length === 0) {
      this.showToast?.('No blanks available for this filter yet.', 'orange');
      return;
    }

    const cards = this._buildOrderedCards(sourceClozes, this.sortOrder);
    const steps = [];
    cards.forEach((card, cardIdx) => {
      card.clozes.forEach((c) => {
        steps.push({ cardIdx, clozeId: c.id });
      });
    });

    if (steps.length === 0) return;

    this.drillQueue = cards;
    this.drillSteps = steps;
    this.drillRevealedIds = new Set();
    this.sessionStats = this._createEmptyStats();

    if (startClozeId) {
      const idx = steps.findIndex((s) => s.clozeId === startClozeId);
      this.currentStepIdx = idx >= 0 ? idx : 0;
    } else {
      this.currentStepIdx = 0;
    }

    this.stage = 'drill';
    this.render();
    window.scrollTo({ top: 0 });
  }

  _exitDrill() {
    if (this.stage !== 'drill') return;
    this.stage = this.sessionStats.answered > 0 ? 'summary' : 'lobby';
    this.drawer?.close();
    this.render();
    window.scrollTo({ top: 0 });
  }

  _renderSentenceHtml(group, { activeClozeId = null, interactive = false } = {}) {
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
      const isRevealed = interactive && this.drillRevealedIds.has(c.id);
      const isActive = activeClozeId === c.id;
      const widthPx = Math.min(180, Math.max(48, c.text.length * 9));

      if (isRevealed) {
        const countTag =
          status === 'green1' || status === 'green2'
            ? `<span class="cloze-count-pip">${c.correctCount}×</span>`
            : '';
        html += `<span class="cloze-pill is-revealed state-${status} ${
          isActive ? 'is-active' : ''
        }">${escapeHtml(c.text)}${countTag}</span>`;
      } else {
        html += `<span class="cloze-pill is-blank state-${status} ${
          isActive ? 'is-active' : ''
        }"><span class="blank-dashes" style="width:${widthPx}px;"></span></span>`;
      }

      cursor = end;
    }

    if (cursor < text.length) {
      html += escapeHtml(text.slice(cursor));
    }

    return html;
  }

  render() {
    document.body.classList.toggle('is-drill-mode', this.stage === 'drill');
    if (this.drawer) {
      this.drawer.onClose = null;
      this.drawer.close();
      this.drawer = null;
    }
    if (this.stage === 'drill') {
      this._renderDrillStage();
    } else if (this.stage === 'summary') {
      this._renderSummaryStage();
    } else {
      this._renderLobbyStage();
    }
  }

  /* ========================================================================
     STAGE 1: REVIEW SETUP LOBBY
     ======================================================================== */

  _renderLobbyStage() {
    const bookMap = new Map(this.books.map((b) => [b.id, b]));
    const scopeClozes =
      this.bookFilter === 'all' ? this.clozes : this.clozes.filter((c) => c.bookId === this.bookFilter);
    const stats = computeClozeStats(scopeClozes);
    const practiceCount = stats.gray + stats.yellow;
    const masteredCount = stats.green1 + stats.green2;

    const matchingClozes = this._getMatchingClozes();
    const previewCards = this._buildOrderedCards(matchingClozes, this.sortOrder === 'random' ? 'book' : this.sortOrder);

    const orderOptions = [
      { id: 'random', label: '🔀 Random / Mixed', desc: 'Shuffles sentences' },
      { id: 'earliest', label: '⏳ Earliest → Latest', desc: 'Oldest blanks first' },
      { id: 'latest', label: '✨ Latest → Earliest', desc: 'Newest blanks first' },
      { id: 'book', label: '📖 Book Flow', desc: 'Chapter order' },
    ];

    this.container.innerHTML = `
      <main class="review-container" style="padding-bottom:80px;">
        <section class="review-setup-card">
          <div style="margin-bottom:18px;">
            <div style="font-size:12px;font-weight:800;color:var(--orange-600);text-transform:uppercase;letter-spacing:0.06em;margin-bottom:4px;">
              Immersive Sentence Review
            </div>
            <h1 style="margin:0 0 6px;font-size:25px;font-weight:800;letter-spacing:-0.02em;">
              Choose your deck &amp; order
            </h1>
            <p style="margin:0;font-size:14px;color:var(--ink-secondary);line-height:1.5;">
              Practice one sentence at a time in a distraction-free Anki-style drill, then see your session score.
            </p>
          </div>

          <div class="setup-section">
            <label class="setup-label" for="review-book-select">1. Book</label>
            <select class="chapter-select setup-select-full" id="review-book-select" aria-label="Filter by book">
              <option value="all" ${this.bookFilter === 'all' ? 'selected' : ''}>All Books Mixed (${this.clozes.length} blanks)</option>
              ${this.books
                .map((b) => {
                  const cnt = this.clozes.filter((c) => c.bookId === b.id).length;
                  return `<option value="${escapeHtml(b.id)}" ${this.bookFilter === b.id ? 'selected' : ''}>${escapeHtml(
                    b.title
                  )} (${cnt})</option>`;
                })
                .join('')}
            </select>
          </div>

          <div class="setup-section">
            <div class="setup-label">2. Focus Filter</div>
            <div class="filter-pills" style="margin-bottom:0;" role="tablist">
              <button type="button" class="filter-pill ${this.statusFilter === 'all' ? 'active' : ''}" data-status-filter="all">
                All (${stats.total})
              </button>
              <button type="button" class="filter-pill ${this.statusFilter === 'practice' ? 'active' : ''}" data-status-filter="practice">
                Needs Practice (${practiceCount})
              </button>
              <button type="button" class="filter-pill ${this.statusFilter === 'mastered' ? 'active' : ''}" data-status-filter="mastered">
                Green (${masteredCount})
              </button>
            </div>
          </div>

          <div class="setup-section">
            <div class="setup-label">3. Review Order</div>
            <div class="order-chip-grid" role="radiogroup" aria-label="Review order">
              ${orderOptions
                .map(
                  (opt) => `
                    <button
                      type="button"
                      class="order-chip ${this.sortOrder === opt.id ? 'active' : ''}"
                      data-sort-order="${opt.id}"
                      aria-checked="${this.sortOrder === opt.id}"
                    >
                      <span class="order-chip-title">${opt.label}</span>
                      <span class="order-chip-sub">${opt.desc}</span>
                    </button>
                  `
                )
                .join('')}
            </div>
          </div>

          <button
            type="button"
            class="btn-primary setup-start-btn"
            id="review-start-btn"
            ${matchingClozes.length === 0 ? 'disabled style="opacity:0.45;cursor:not-allowed;"' : ''}
          >
            <span>Start Focus Drill (${matchingClozes.length} ${matchingClozes.length === 1 ? 'blank' : 'blanks'} · ${previewCards.length} ${previewCards.length === 1 ? 'sentence' : 'sentences'})</span>
            <span>→</span>
          </button>
        </section>

        ${
          previewCards.length === 0
            ? `
              <div class="empty-state">
                <h3>No blanks match this setup yet</h3>
                <p>
                  Open any book on your shelf, long-press a word or phrase you want to remember, and tap <strong>Cloze</strong> — its sentence will queue up here automatically.
                </p>
                <button type="button" class="btn-primary" id="review-go-shelf">Go to Shelf</button>
              </div>
            `
            : `
              <div class="section-header" style="margin-top:24px;">
                <h2 class="section-title" style="font-size:16px;">Queue Preview (${previewCards.length})</h2>
                <span style="font-size:12.5px;color:var(--ink-muted);font-weight:600;">Tap any sentence to start there</span>
              </div>
              <section class="sentence-list">
                ${previewCards
                  .slice(0, 30)
                  .map((group) => {
                    const book = bookMap.get(group.bookId);
                    const chTitle = book?.chapters?.[group.chapterIndex]?.title || `Chapter ${group.chapterIndex + 1}`;
                    return `
                      <button type="button" class="sentence-card sentence-preview-btn" data-start-cloze="${escapeHtml(
                        group.clozes[0].id
                      )}">
                        <div class="sentence-card-meta">
                          <span>${escapeHtml(book?.title || 'Book')} · ${escapeHtml(chTitle)}</span>
                          <span style="color:var(--orange-600);">Practice →</span>
                        </div>
                        <p class="sentence-card-text" style="font-size:17.5px;text-align:left;">${this._renderSentenceHtml(
                          group,
                          { interactive: false }
                        )}</p>
                      </button>
                    `;
                  })
                  .join('')}
                ${
                  previewCards.length > 30
                    ? `<p style="text-align:center;font-size:13px;color:var(--ink-muted);margin:8px 0;">+ ${
                        previewCards.length - 30
                      } more sentences included when you start the drill</p>`
                    : ''
                }
              </section>
            `
        }
      </main>
    `;

    this.container.querySelector('#review-book-select')?.addEventListener('change', (e) => {
      this.bookFilter = e.target.value;
      this.render();
    });

    this.container.querySelectorAll('[data-status-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.statusFilter = btn.getAttribute('data-status-filter');
        this.render();
      });
    });

    this.container.querySelectorAll('[data-sort-order]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sortOrder = btn.getAttribute('data-sort-order');
        this.render();
      });
    });

    this.container.querySelector('#review-start-btn')?.addEventListener('click', () => {
      this._startDrillSession();
    });

    this.container.querySelector('#review-go-shelf')?.addEventListener('click', () => this.onBack?.());

    this.container.querySelectorAll('[data-start-cloze]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._startDrillSession({ startClozeId: btn.getAttribute('data-start-cloze') });
      });
    });
  }

  /* ========================================================================
     STAGE 2: DEDICATED ANKI-STYLE SINGLE-SENTENCE FOCUS DRILL
     ======================================================================== */

  _renderDrillStage() {
    const step = this.drillSteps[this.currentStepIdx];
    if (!step) {
      this.stage = 'summary';
      this.render();
      return;
    }

    const total = this.drillSteps.length;
    const progressPct = Math.round(((this.currentStepIdx) / total) * 100);
    const soundOn = isSoundEnabled();

    this.container.innerHTML = `
      <main class="drill-stage">
        <div class="drill-topbar">
          <button type="button" class="icon-btn" id="drill-exit-btn" style="padding:6px 11px;">← Exit</button>

          <div class="drill-progress-wrap" aria-label="Drill progress">
            <div class="drill-progress-track">
              <div class="drill-progress-fill" id="drill-progress-fill" style="width:${progressPct}%;"></div>
            </div>
            <span class="drill-progress-count" id="drill-progress-count">${this.currentStepIdx + 1}/${total}</span>
          </div>

          <div class="drill-score-tally" id="drill-score-tally">
            <span class="tally-ok">✓ ${this.sessionStats.correct}</span>
            <span class="tally-miss">★ ${this.sessionStats.wrong}</span>
          </div>

          <button type="button" class="icon-btn" id="drill-sound-btn" title="${
            soundOn ? 'Mute sound effects' : 'Enable sound effects'
          }" aria-label="Toggle sound" style="padding:6px 9px;">
            ${soundOn ? '🔊' : '🔇'}
          </button>
        </div>

        <section class="drill-focus-area" id="drill-focus-area"></section>
        <div id="drill-drawer-root" class="drill-drawer-slot"></div>
      </main>
    `;

    this.container.querySelector('#drill-exit-btn')?.addEventListener('click', () => this._exitDrill());
    this.container.querySelector('#drill-sound-btn')?.addEventListener('click', async (e) => {
      const next = !isSoundEnabled();
      await this.onToggleSound?.(next);
      e.currentTarget.textContent = next ? '🔊' : '🔇';
      e.currentTarget.title = next ? 'Mute sound effects' : 'Enable sound effects';
    });

    const drawerRoot = this.container.querySelector('#drill-drawer-root');
    this.drawer = new AnswerDrawerController({
      mountEl: drawerRoot,
      initialMode: this.inputMode,
      docked: true,
      onModeChange: (m) => {
        this.inputMode = m;
        this.onModeChange?.(m);
      },
      onSubmitAttempt: async (cloze, attempt) => {
        const prevCorrectCount = cloze.correctCount || 0;
        const updated = await this.onSubmitAttempt(cloze, attempt);
        this.drillRevealedIds.add(updated.id);
        this.clozes = this.clozes.map((c) => (c.id === updated.id ? updated : c));
        this._syncDrillClozesFromMaster();

        // Update session score
        this.sessionStats.answered += 1;
        if (attempt.result === 'correct') {
          this.sessionStats.correct += 1;
          if (prevCorrectCount < 3 && (updated.correctCount || 0) >= 3) {
            this.sessionStats.newlyMastered += 1;
          }
        } else {
          this.sessionStats.wrong += 1;
          if (!this.sessionStats.missedIds.includes(updated.id)) {
            this.sessionStats.missedIds.push(updated.id);
          }
        }

        this._renderDrillCardOnly();
        this._updateDrillHeader();
        return updated;
      },
      onContinue: () => this._advanceDrillStep(),
      onLookup: (text, sentence) => this.onLookup?.(text, sentence, { canCloze: false }),
      onRemoveCloze: async (clozeId) => {
        await this.onRemoveCloze(clozeId);
        this.drillSteps = this.drillSteps.filter((s) => s.clozeId !== clozeId);
        this._syncDrillClozesFromMaster();
        this.showToast?.('Blank removed.');
        if (this.currentStepIdx >= this.drillSteps.length) {
          this.stage = this.sessionStats.answered > 0 ? 'summary' : 'lobby';
          this.render();
        } else {
          this._openCurrentDrillStep();
        }
      },
      onClose: () => {
        if (this.stage === 'drill') {
          this._exitDrill();
        }
      },
    });

    this._openCurrentDrillStep();
  }

  _updateDrillHeader() {
    const total = this.drillSteps.length;
    const done = Math.min(total, this.currentStepIdx + (this.drawer?.submission ? 1 : 0));
    const pct = total > 0 ? Math.round((done / total) * 100) : 100;

    const fillEl = this.container.querySelector('#drill-progress-fill');
    const countEl = this.container.querySelector('#drill-progress-count');
    const tallyEl = this.container.querySelector('#drill-score-tally');

    if (fillEl) fillEl.style.width = `${pct}%`;
    if (countEl) countEl.textContent = `${Math.min(this.currentStepIdx + 1, total)} / ${total}`;
    if (tallyEl) {
      tallyEl.innerHTML = `
        <span class="tally-ok">✓ ${this.sessionStats.correct}</span>
        <span class="tally-miss">★ ${this.sessionStats.wrong}</span>
      `;
    }
  }

  _renderDrillCardOnly() {
    const areaEl = this.container.querySelector('#drill-focus-area');
    const step = this.drillSteps[this.currentStepIdx];
    if (!areaEl || !step) return;

    const card = this.drillQueue[step.cardIdx];
    const book = this.books.find((b) => b.id === card.bookId);
    const chTitle = book?.chapters?.[card.chapterIndex]?.title || `Chapter ${card.chapterIndex + 1}`;
    const cardBlankIndex = card.clozes.findIndex((c) => c.id === step.clozeId) + 1;

    areaEl.innerHTML = `
      <article class="drill-focus-card">
        <div class="drill-card-meta">
          <span class="drill-book-badge">${escapeHtml(book?.title || 'Book')} · ${escapeHtml(chTitle)}</span>
          <button type="button" class="drawer-small-action" id="drill-open-book-btn">
            Open in book →
          </button>
        </div>

        ${
          card.clozes.length > 1
            ? `<div class="drill-multi-hint">Blank ${cardBlankIndex} of ${card.clozes.length} in this sentence</div>`
            : ''
        }

        <p class="drill-sentence-text">
          ${this._renderSentenceHtml(card, { activeClozeId: step.clozeId, interactive: true })}
        </p>
      </article>
    `;

    areaEl.querySelector('#drill-open-book-btn')?.addEventListener('click', () => {
      this.stage = 'lobby';
      if (this.drawer) {
        this.drawer.onClose = null;
        this.drawer.close();
      }
      this.onOpenBookChapter?.(card.bookId, card.chapterIndex, card.paragraphIndex || 0);
    });
  }

  _openCurrentDrillStep() {
    const step = this.drillSteps[this.currentStepIdx];
    if (!step) {
      this.stage = 'summary';
      this.render();
      return;
    }

    const card = this.drillQueue[step.cardIdx];
    const cloze = card?.clozes?.find((c) => c.id === step.clozeId);
    if (!cloze) {
      this._advanceDrillStep();
      return;
    }

    this.drillRevealedIds.delete(cloze.id);
    this._renderDrillCardOnly();
    this._updateDrillHeader();

    const hasNext = this.currentStepIdx < this.drillSteps.length - 1;
    this.drawer.open(cloze, { hasNextBlank: hasNext });
  }

  _advanceDrillStep() {
    if (this.currentStepIdx < this.drillSteps.length - 1) {
      this.currentStepIdx += 1;
      this._openCurrentDrillStep();
    } else {
      playDrillCompleteSound();
      this.stage = 'summary';
      if (this.drawer) {
        this.drawer.onClose = null;
        this.drawer.close();
      }
      this.render();
      window.scrollTo({ top: 0 });
    }
  }

  /* ========================================================================
     STAGE 3: SESSION SCORE & SUMMARY
     ======================================================================== */

  _renderSummaryStage() {
    const { answered, correct, wrong, newlyMastered, missedIds } = this.sessionStats;
    const accuracy = answered > 0 ? Math.round((correct / answered) * 100) : 0;
    const missedClozes = missedIds
      .map((id) => this.clozes.find((c) => c.id === id))
      .filter(Boolean);

    const headline =
      accuracy >= 90
        ? 'Outstanding leap forward!'
        : accuracy >= 70
        ? 'Great recall session!'
        : answered > 0
        ? 'Solid workout — every miss builds memory!'
        : 'Session ended';

    this.container.innerHTML = `
      <main class="review-container" style="padding-bottom:80px;">
        <section class="summary-card">
          <div class="summary-score-ring ${accuracy >= 70 ? 'is-great' : 'is-practice'}">
            <div class="summary-score-pct">${accuracy}%</div>
            <div class="summary-score-sub">Accuracy</div>
          </div>

          <h1 class="summary-title">${headline}</h1>
          <p class="summary-subtitle">
            You completed <strong>${answered}</strong> of <strong>${this.drillSteps.length}</strong> ${
              this.drillSteps.length === 1 ? 'blank' : 'blanks'
            } in this session.${
              newlyMastered > 0
                ? ` <strong>${newlyMastered}</strong> word${newlyMastered > 1 ? 's' : ''} just reached Deep Green (3+× Mastered)!`
                : ''
            }
          </p>

          <div class="summary-stats-grid">
            <div class="summary-stat">
              <div class="summary-stat-num">${answered}</div>
              <div class="summary-stat-label">Reviewed</div>
            </div>
            <div class="summary-stat green">
              <div class="summary-stat-num">${correct}</div>
              <div class="summary-stat-label">Recalled ✓</div>
            </div>
            <div class="summary-stat yellow">
              <div class="summary-stat-num">${wrong}</div>
              <div class="summary-stat-label">Practice ★</div>
            </div>
          </div>

          ${
            missedClozes.length > 0
              ? `
                <div class="summary-missed-box">
                  <div class="summary-missed-title">Marked Yellow for Next Time (${missedClozes.length})</div>
                  <div class="summary-missed-chips">
                    ${missedClozes
                      .map(
                        (c) => `
                          <button type="button" class="summary-missed-chip" data-summary-lookup="${escapeHtml(c.id)}">
                            <span>${escapeHtml(c.text)}</span>
                            <span style="opacity:0.65;font-size:11px;">Look up</span>
                          </button>
                        `
                      )
                      .join('')}
                  </div>
                </div>
              `
              : ''
          }

          <div class="summary-actions">
            ${
              missedClozes.length > 0
                ? `<button type="button" class="btn-primary" id="summary-retry-missed">Retry Missed (${missedClozes.length}) →</button>`
                : `<button type="button" class="btn-green" id="summary-drill-again">Drill Again →</button>`
            }
            <button type="button" class="btn-soft" id="summary-back-setup">Change Order / Book</button>
            <button type="button" class="btn-soft" id="summary-back-shelf">Back to Shelf</button>
          </div>
        </section>
      </main>
    `;

    this.container.querySelector('#summary-retry-missed')?.addEventListener('click', () => {
      this._startDrillSession({ customClozes: missedClozes });
    });

    this.container.querySelector('#summary-drill-again')?.addEventListener('click', () => {
      this._startDrillSession();
    });

    this.container.querySelector('#summary-back-setup')?.addEventListener('click', () => {
      this.stage = 'lobby';
      this.render();
    });

    this.container.querySelector('#summary-back-shelf')?.addEventListener('click', () => {
      this.onBack?.();
    });

    this.container.querySelectorAll('[data-summary-lookup]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = this.clozes.find((x) => x.id === btn.getAttribute('data-summary-lookup'));
        if (c) this.onLookup?.(c.text, c.sentenceText, { canCloze: false });
      });
    });
  }
}
