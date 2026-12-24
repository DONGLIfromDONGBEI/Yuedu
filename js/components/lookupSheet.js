/**
 * 跃读 (YueDu) — Context-Aware Lookup Sheet (v1.4)
 * Features:
 *  - Syllable breakdown (e.g., re·luc·tant) + IPA phonetic
 *  - Tap-to-hear pronunciation button (real MP3 audio + iOS native English speech)
 *  - Context-aware plain English explanation tailored to the exact sentence
 *  - Hidden tap-to-reveal Chinese meaning
 */

import { estimateSyllables, lookupSelection, speakEnglishText } from '../dictionary.js?v=1.6.1';

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function openLookupSheet({
  text,
  sentenceContext = '',
  geminiApiKey = '',
  canCloze = true,
  onCloze,
  onClose,
}) {
  document.querySelector('#yuedu-lookup-backdrop')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'yuedu-lookup-backdrop';
  backdrop.className = 'sheet-backdrop';

  const initialSyllables = estimateSyllables(text);

  backdrop.innerHTML = `
    <div class="lookup-card" role="dialog" aria-modal="true" aria-label="Word lookup">
      <div class="lookup-header">
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
            <h3 class="lookup-word">${escapeHtml(text)}</h3>
            <button type="button" class="audio-play-btn" id="lookup-audio-btn" title="Listen to pronunciation" aria-label="Listen to pronunciation">
              🔊
            </button>
          </div>
          <div class="lookup-meta-line" id="lookup-meta-line">
            <span class="syllable-pill" id="lookup-syllables">${escapeHtml(initialSyllables)}</span>
            <span id="lookup-loading-tag">Analyzing sentence context…</span>
          </div>
        </div>
        <button class="lookup-close" id="lookup-close-btn" aria-label="Close">✕</button>
      </div>

      ${
        sentenceContext
          ? `<div class="lookup-context-quote">In context: “${escapeHtml(
              sentenceContext.length > 170 ? sentenceContext.slice(0, 168) + '…' : sentenceContext
            )}”</div>`
          : ''
      }

      <div class="lookup-english-box">
        <div class="lookup-label">Meaning in This Sentence</div>
        <p class="lookup-english-text" id="lookup-english-text">Reading context and crafting plain-English explanation…</p>
        <p class="lookup-example" id="lookup-example" style="display:none;"></p>
      </div>

      <button class="chinese-reveal-box" id="chinese-reveal-btn" type="button">
        <span id="chinese-reveal-label">Tap to reveal Chinese meaning · 点击查看中文释义</span>
        <span id="chinese-reveal-icon">👁</span>
      </button>

      <div class="lookup-footer">
        <span class="lookup-source-note" id="lookup-source-note">English-first immersion mode</span>
        ${
          canCloze
            ? `<button class="btn-primary" id="lookup-cloze-btn" type="button">Blank Out (Cloze)</button>`
            : `<button class="btn-soft" id="lookup-done-btn" type="button">Got it</button>`
        }
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  let chineseRevealed = false;
  let loadedChinese = '';
  let loadedAudioUrl = '';

  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onEsc);
    onClose?.();
  };

  const onEsc = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onEsc);

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  backdrop.querySelector('#lookup-close-btn')?.addEventListener('click', close);
  backdrop.querySelector('#lookup-done-btn')?.addEventListener('click', close);

  backdrop.querySelector('#lookup-audio-btn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    btn.classList.add('playing');
    speakEnglishText(text, loadedAudioUrl);
    setTimeout(() => btn.classList.remove('playing'), 650);
  });

  backdrop.querySelector('#lookup-cloze-btn')?.addEventListener('click', () => {
    close();
    onCloze?.();
  });

  const revealBtn = backdrop.querySelector('#chinese-reveal-btn');
  const revealLabel = backdrop.querySelector('#chinese-reveal-label');
  const revealIcon = backdrop.querySelector('#chinese-reveal-icon');

  revealBtn?.addEventListener('click', () => {
    if (!loadedChinese) return;
    chineseRevealed = !chineseRevealed;
    if (chineseRevealed) {
      revealBtn.classList.add('revealed');
      revealLabel.textContent = loadedChinese;
      revealIcon.textContent = '隐藏';
    } else {
      revealBtn.classList.remove('revealed');
      revealLabel.textContent = 'Tap to reveal Chinese meaning · 点击查看中文释义';
      revealIcon.textContent = '👁';
    }
  });

  lookupSelection(text, sentenceContext, geminiApiKey).then((entry) => {
    if (!document.body.contains(backdrop)) return;
    const metaEl = backdrop.querySelector('#lookup-meta-line');
    const engEl = backdrop.querySelector('#lookup-english-text');
    const exEl = backdrop.querySelector('#lookup-example');
    const srcEl = backdrop.querySelector('#lookup-source-note');

    loadedAudioUrl = entry.audioUrl || '';
    const syllablesText = entry.syllables || initialSyllables;

    metaEl.innerHTML = `
      ${entry.pos ? `<span class="pos-pill">${escapeHtml(entry.pos)}</span>` : ''}
      ${syllablesText ? `<span class="syllable-pill">${escapeHtml(syllablesText)}</span>` : ''}
      ${entry.phonetic ? `<span class="phonetic-text">${escapeHtml(entry.phonetic)}</span>` : ''}
    `;
    engEl.textContent = entry.english;
    if (entry.example) {
      exEl.textContent = `“${entry.example}”`;
      exEl.style.display = 'block';
    }
    srcEl.textContent = entry.source || 'English-first immersion mode';
    loadedChinese = entry.chinese || '暂无中文释义';
  });
}
