/**
 * 跃读 (YueDu) — Immersion-First Lookup Sheet
 * Plain, everyday English explanation first; Chinese meaning hidden until tapped.
 */

import { lookupSelection } from '../dictionary.js';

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
  // Remove any existing lookup sheet
  document.querySelector('#yuedu-lookup-backdrop')?.remove();

  const backdrop = document.createElement('div');
  backdrop.id = 'yuedu-lookup-backdrop';
  backdrop.className = 'sheet-backdrop';

  backdrop.innerHTML = `
    <div class="lookup-card" role="dialog" aria-modal="true" aria-label="Word lookup">
      <div class="lookup-header">
        <div>
          <h3 class="lookup-word">${escapeHtml(text)}</h3>
          <div class="lookup-meta-line" id="lookup-meta-line">
            <span>Looking up plain English explanation…</span>
          </div>
        </div>
        <button class="lookup-close" id="lookup-close-btn" aria-label="Close">✕</button>
      </div>

      <div class="lookup-english-box">
        <div class="lookup-label">Plain English Meaning</div>
        <p class="lookup-english-text" id="lookup-english-text">Loading simple explanation…</p>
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

  // Fetch definition asynchronously
  lookupSelection(text, sentenceContext, geminiApiKey).then((entry) => {
    if (!document.body.contains(backdrop)) return;
    const metaEl = backdrop.querySelector('#lookup-meta-line');
    const engEl = backdrop.querySelector('#lookup-english-text');
    const exEl = backdrop.querySelector('#lookup-example');
    const srcEl = backdrop.querySelector('#lookup-source-note');

    metaEl.innerHTML = `
      ${entry.pos ? `<span class="pos-pill">${escapeHtml(entry.pos)}</span>` : ''}
      ${entry.phonetic ? `<span>${escapeHtml(entry.phonetic)}</span>` : ''}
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
