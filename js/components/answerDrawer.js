/**
 * 跃读 (YueDu) — Sleek Single-Row Bottom Answer Drawer (v1.4)
 * - Compact 💡 icon-only Hint button on the right (maximizes room for blank slots!)
 * - Single-row auto-sizing letter slots so all blanks sit cleanly on one line
 * - Crisp 1-word action buttons: Left "Forgot" (yellow) | Mid "Known" (green) | Right "Check"
 * - Post-submit "Continue" button jumping smoothly to the next blank
 */

import { getClozeStatus, getStatusLabel } from '../storage.js?v=1.4';
import { getClozeUnits, normalizeAnswer, scrambleUnits } from '../textEngine.js?v=1.4';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export class AnswerDrawerController {
  constructor({
    mountEl,
    initialMode = 'tiles',
    onModeChange,
    onSubmitAttempt,
    onContinue,
    onLookup,
    onRemoveCloze,
    onClose,
  }) {
    this.mountEl = mountEl;
    this.mode = initialMode; // 'type' | 'tiles'
    this.onModeChange = onModeChange;
    this.onSubmitAttempt = onSubmitAttempt;
    this.onContinue = onContinue;
    this.onLookup = onLookup;
    this.onRemoveCloze = onRemoveCloze;
    this.onClose = onClose;

    this.cloze = null;
    this.hasNextBlank = false;
    this.unitInfo = null;
    this.scrambledBank = [];
    this.placedTileIds = [];
    this.hintCount = 0;
    this.typedValue = '';
    this.submission = null;

    this._onKeyDown = this._handleKeyDown.bind(this);
    this._onViewportResize = this._syncKeyboardOffset.bind(this);
  }

  open(cloze, { hasNextBlank = false, alreadySubmitted = null } = {}) {
    this.cloze = cloze;
    this.hasNextBlank = hasNextBlank;
    this.unitInfo = getClozeUnits(cloze.text);
    this.scrambledBank = scrambleUnits(this.unitInfo.units);
    this.placedTileIds = [];
    this.hintCount = 0;
    this.typedValue = '';
    this.submission = alreadySubmitted;

    document.removeEventListener('keydown', this._onKeyDown);
    document.addEventListener('keydown', this._onKeyDown);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this._onViewportResize);
      window.visualViewport.removeEventListener('scroll', this._onViewportResize);
      window.visualViewport.addEventListener('resize', this._onViewportResize);
      window.visualViewport.addEventListener('scroll', this._onViewportResize);
    }
    this.render();
    this._syncKeyboardOffset();

    if (this.mode === 'type' && !this.submission) {
      requestAnimationFrame(() => {
        this.mountEl.querySelector('#drawer-type-input')?.focus();
      });
    }
  }

  close() {
    this.cloze = null;
    this.submission = null;
    document.removeEventListener('keydown', this._onKeyDown);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this._onViewportResize);
      window.visualViewport.removeEventListener('scroll', this._onViewportResize);
    }
    this.mountEl.innerHTML = '';
    this.onClose?.();
  }

  _syncKeyboardOffset() {
    const wrap = this.mountEl.querySelector('.answer-drawer-wrap');
    if (!wrap || !window.visualViewport) return;
    const vv = window.visualViewport;
    const keyboardHeight = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
    wrap.style.setProperty('--keyboard-offset', `${keyboardHeight}px`);
  }

  _handleKeyDown(e) {
    if (!this.cloze) return;
    if (document.querySelector('#yuedu-lookup-backdrop')) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      this.close();
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (this.submission) {
        this.onContinue?.();
      } else {
        this._handleCheck();
      }
    }
  }

  _setMode(nextMode) {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    this.onModeChange?.(nextMode);
    this._syncPrefixToCurrentMode();
    this.render();
    if (this.mode === 'type' && !this.submission) {
      requestAnimationFrame(() => {
        const input = this.mountEl.querySelector('#drawer-type-input');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      });
    }
  }

  _syncPrefixToCurrentMode() {
    const { isPhrase, units } = this.unitInfo;
    if (this.hintCount > 0) {
      const prefixUnits = units.slice(0, this.hintCount);
      this.typedValue = isPhrase ? prefixUnits.join(' ') + (this.hintCount < units.length ? ' ' : '') : prefixUnits.join('');
      this.placedTileIds = [];
      for (let i = 0; i < this.hintCount; i++) {
        const targetVal = units[i].toLowerCase();
        const found = this.scrambledBank.find(
          (t) => t.value.toLowerCase() === targetVal && !this.placedTileIds.includes(t.id)
        );
        if (found) this.placedTileIds.push(found.id);
      }
    }
  }

  _handleHint() {
    if (this.submission || !this.unitInfo) return;
    const { isPhrase, units } = this.unitInfo;
    this.hintCount = Math.min(units.length, this.hintCount + 1);

    const prefixUnits = units.slice(0, this.hintCount);
    this.typedValue = isPhrase
      ? prefixUnits.join(' ') + (this.hintCount < units.length ? ' ' : '')
      : prefixUnits.join('');

    const nextPlaced = [];
    for (let i = 0; i < this.hintCount; i++) {
      const targetVal = units[i].toLowerCase();
      const match = this.scrambledBank.find(
        (t) => t.value.toLowerCase() === targetVal && !nextPlaced.includes(t.id)
      );
      if (match) nextPlaced.push(match.id);
    }
    this.placedTileIds = nextPlaced;

    if (this.hintCount >= units.length) {
      this._finalize('wrong', 'full_hint', `Answer: “${this.cloze.text}” — marked yellow to practice again.`);
      return;
    }

    this.render();
    if (this.mode === 'type') {
      requestAnimationFrame(() => {
        const input = this.mountEl.querySelector('#drawer-type-input');
        if (input) {
          input.focus();
          input.setSelectionRange(input.value.length, input.value.length);
        }
      });
    }
  }

  _getCurrentUserAnswer() {
    const { isPhrase } = this.unitInfo;
    if (this.mode === 'type') {
      return this.typedValue;
    }
    const tileMap = new Map(this.scrambledBank.map((t) => [t.id, t.value]));
    const vals = this.placedTileIds.map((id) => tileMap.get(id) || '');
    return isPhrase ? vals.join(' ') : vals.join('');
  }

  _handleCheck() {
    if (this.submission || !this.cloze) return;
    const rawUser = this._getCurrentUserAnswer();
    if (!rawUser.trim()) {
      const input = this.mountEl.querySelector('#drawer-type-input');
      if (input) input.focus();
      return;
    }

    const expected = normalizeAnswer(this.cloze.text);
    const actual = normalizeAnswer(rawUser);

    if (actual === expected) {
      const nextCount = (this.cloze.correctCount || 0) + 1;
      const tierMsg =
        nextCount >= 3
          ? `Nice! Mastered (${nextCount}× · Deep Green)`
          : `Correct! (${nextCount}× · Light Green)`;
      this._finalize('correct', this.mode, tierMsg);
    } else {
      this._finalize('wrong', this.mode, `Answer: “${this.cloze.text}” — saved in yellow.`);
    }
  }

  _handleDontKnow() {
    if (this.submission || !this.cloze) return;
    this._finalize('wrong', 'dont_know', `Answer: “${this.cloze.text}” — marked yellow.`);
  }

  _handleAlreadyKnow() {
    if (this.submission || !this.cloze) return;
    const nextCount = (this.cloze.correctCount || 0) + 1;
    const tierMsg =
      nextCount >= 3
        ? `Known — Mastered (${nextCount}× · Deep Green)`
        : `Known — Recalled (${nextCount}× · Light Green)`;
    this._finalize('correct', 'already_know', tierMsg);
  }

  async _finalize(result, modeUsed, message) {
    const updated = await this.onSubmitAttempt(this.cloze, {
      result,
      mode: modeUsed,
      hintsUsed: this.hintCount,
    });
    this.cloze = updated;
    const status = getClozeStatus(updated);
    this.submission = { result, status, message };
    this.render();
  }

  _handleTilePick(tileId) {
    if (this.submission) return;
    if (this.placedTileIds.includes(tileId)) return;
    if (this.placedTileIds.length >= this.unitInfo.units.length) return;
    this.placedTileIds.push(tileId);
    this.render();
  }

  _handleSlotRemove(slotIndex) {
    if (this.submission) return;
    if (slotIndex < this.hintCount) return;
    this.placedTileIds.splice(slotIndex, 1);
    this.render();
  }

  render() {
    if (!this.cloze) {
      this.mountEl.innerHTML = '';
      return;
    }

    const status = getClozeStatus(this.cloze);
    const statusLabel = getStatusLabel(status, this.cloze);
    const { isPhrase, units } = this.unitInfo;
    const tileMap = new Map(this.scrambledBank.map((t) => [t.id, t.value]));
    const unitNoun = isPhrase ? 'word' : 'letter';
    const remainingHints = Math.max(0, units.length - this.hintCount);
    const denseSlotsClass = !isPhrase && units.length >= 10 ? 'is-dense' : '';

    const feedbackHtml = this.submission
      ? `
        <div class="drawer-feedback ${
          this.submission.result === 'correct'
            ? this.submission.status === 'green2'
              ? 'correct-2'
              : 'correct-1'
            : 'wrong'
        }">
          <span>${this.submission.result === 'correct' ? '✓' : '★'} ${escapeHtml(this.submission.message)}</span>
          <button type="button" class="drawer-small-action" id="drawer-lookup-after" style="color:inherit;text-decoration:underline;">
            Look up
          </button>
        </div>
      `
      : '';

    const hintBtnHtml = `
      <button
        type="button"
        class="hint-btn-compact"
        id="drawer-hint-btn"
        title="Hint: reveal next ${unitNoun} (${remainingHints} left)"
        aria-label="Hint (${remainingHints} left)"
        ${this.submission || remainingHints === 0 ? 'disabled' : ''}
      >💡</button>
    `;

    const inputAreaHtml =
      this.mode === 'type'
        ? `
          <div class="drawer-input-row">
            <div class="type-input-wrap">
              <input
                type="text"
                id="drawer-type-input"
                class="answer-text-input"
                value="${escapeHtml(this.submission ? this.cloze.text : this.typedValue)}"
                placeholder="${isPhrase ? `Type ${units.length}-word phrase…` : `Type ${units.length}-letter word…`}"
                autocomplete="off"
                autocorrect="off"
                autocapitalize="off"
                spellcheck="false"
                ${this.submission ? 'disabled' : ''}
              />
            </div>
            ${hintBtnHtml}
          </div>
        `
        : `
          <div class="drawer-input-row">
            <div class="tile-slots-box ${isPhrase ? 'is-phrase' : 'is-word'} ${denseSlotsClass}" id="tile-slots-box" aria-label="Answer slots">
              ${units
                .map((_, idx) => {
                  const placedId = this.placedTileIds[idx];
                  const isHinted = idx < this.hintCount;
                  const displayVal = this.submission
                    ? units[idx]
                    : placedId
                    ? tileMap.get(placedId)
                    : '';
                  const cls = this.submission
                    ? 'tile-slot hinted'
                    : placedId
                    ? isHinted
                      ? 'tile-slot hinted'
                      : 'tile-slot filled'
                    : 'tile-slot';
                  return `<button type="button" class="${cls}" data-slot-idx="${idx}" ${
                    this.submission || !placedId || isHinted ? 'disabled' : ''
                  }>${escapeHtml(displayVal || '·')}</button>`;
                })
                .join('')}
            </div>
            ${hintBtnHtml}
          </div>
          ${
            !this.submission
              ? `
                <div class="tile-bank" id="tile-bank" aria-label="Scrambled tiles">
                  ${this.scrambledBank
                    .map((tile) => {
                      const used = this.placedTileIds.includes(tile.id);
                      return `
                        <button
                          type="button"
                          class="scramble-tile ${used ? 'used' : ''}"
                          data-tile-id="${escapeHtml(tile.id)}"
                          ${used ? 'disabled' : ''}
                        >${escapeHtml(tile.value)}</button>
                      `;
                    })
                    .join('')}
                </div>
              `
              : ''
          }
        `;

    const bottomButtonsHtml = this.submission
      ? `
        <button type="button" class="drawer-continue-btn" id="drawer-continue-btn">
          <span>${this.hasNextBlank ? 'Continue' : 'Finish'}</span>
          <span>→</span>
        </button>
      `
      : `
        <div class="drawer-actions-3">
          <button type="button" class="drawer-btn dont-know" id="drawer-dont-know">
            Forgot
          </button>
          <button type="button" class="drawer-btn already-know" id="drawer-already-know">
            Known
          </button>
          <button type="button" class="drawer-btn check" id="drawer-check">
            Check
          </button>
        </div>
      `;

    this.mountEl.innerHTML = `
      <div class="answer-drawer-wrap">
        <section class="answer-drawer" role="region" aria-label="Fill in the blank">
          <div class="drawer-top-row">
            <div class="mode-switch" role="tablist" aria-label="Answer input mode">
              <button type="button" class="mode-tab ${this.mode === 'tiles' ? 'active' : ''}" data-mode="tiles">
                Tiles
              </button>
              <button type="button" class="mode-tab ${this.mode === 'type' ? 'active' : ''}" data-mode="type">
                Type
              </button>
            </div>

            <div class="drawer-meta-right">
              <span class="drawer-status-chip ${status}">${escapeHtml(statusLabel)}</span>
              <button type="button" class="drawer-small-action" id="drawer-lookup-btn" title="Look up">
                Look up
              </button>
              <button type="button" class="drawer-small-action danger" id="drawer-remove-btn" title="Remove this blank">
                Remove
              </button>
              <button type="button" class="drawer-small-action" id="drawer-close-btn" aria-label="Close drawer">
                ✕
              </button>
            </div>
          </div>

          ${feedbackHtml}
          ${inputAreaHtml}
          ${bottomButtonsHtml}
        </section>
      </div>
    `;

    this.mountEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => this._setMode(btn.getAttribute('data-mode')));
    });

    this.mountEl.querySelector('#drawer-close-btn')?.addEventListener('click', () => this.close());
    this.mountEl.querySelector('#drawer-lookup-btn')?.addEventListener('click', () => {
      this.onLookup?.(this.cloze.text, this.cloze.sentenceText);
    });
    this.mountEl.querySelector('#drawer-lookup-after')?.addEventListener('click', () => {
      this.onLookup?.(this.cloze.text, this.cloze.sentenceText);
    });
    this.mountEl.querySelector('#drawer-remove-btn')?.addEventListener('click', () => {
      const id = this.cloze.id;
      this.close();
      this.onRemoveCloze?.(id);
    });

    const typeInput = this.mountEl.querySelector('#drawer-type-input');
    typeInput?.addEventListener('input', (e) => {
      this.typedValue = e.target.value;
    });

    this.mountEl.querySelector('#drawer-hint-btn')?.addEventListener('click', () => this._handleHint());

    this.mountEl.querySelectorAll('[data-tile-id]').forEach((btn) => {
      btn.addEventListener('click', () => this._handleTilePick(btn.getAttribute('data-tile-id')));
    });

    this.mountEl.querySelectorAll('[data-slot-idx]').forEach((btn) => {
      btn.addEventListener('click', () => this._handleSlotRemove(Number(btn.getAttribute('data-slot-idx'))));
    });

    this.mountEl.querySelector('#drawer-dont-know')?.addEventListener('click', () => this._handleDontKnow());
    this.mountEl.querySelector('#drawer-already-know')?.addEventListener('click', () => this._handleAlreadyKnow());
    this.mountEl.querySelector('#drawer-check')?.addEventListener('click', () => this._handleCheck());
    this.mountEl.querySelector('#drawer-continue-btn')?.addEventListener('click', () => this.onContinue?.());
    this._syncKeyboardOffset();
  }
}
