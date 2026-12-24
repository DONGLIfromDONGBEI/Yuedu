/**
 * 跃读 (YueDu) — iOS-Safari-Friendly Warm Sound Effects (v1.6.1)
 * Synthesizes tiny in-memory 16-bit PCM WAV clips played via native HTML5 <audio>
 * + iOS audioSession = 'playback' so sounds work reliably on iPhone Safari
 * even when the side Silent/Ringer switch is muted (controlled by media volume, like Duolingo!).
 */

const SAMPLE_RATE = 22050;
let enabled = true;
let initialized = false;
let unlocked = false;

const wavUrls = {};
const audioPool = {};

export function setSoundEnabled(val) {
  enabled = Boolean(val);
}

export function isSoundEnabled() {
  return enabled;
}

/**
 * Synthesize a sequence of soft notes into an in-memory 16-bit mono PCM WAV Blob URL.
 */
function buildWavUrl(notes) {
  let maxEnd = 0;
  for (const n of notes) {
    const end = (n.startOffset || 0) + (n.duration || 0.12);
    if (end > maxEnd) maxEnd = end;
  }

  const totalSamples = Math.max(1, Math.ceil((maxEnd + 0.03) * SAMPLE_RATE));
  const mix = new Float32Array(totalSamples);

  for (const n of notes) {
    const startSample = Math.floor((n.startOffset || 0) * SAMPLE_RATE);
    const durSamples = Math.max(1, Math.floor((n.duration || 0.12) * SAMPLE_RATE));
    const attackSamples = Math.max(1, Math.floor(Math.min(0.012, (n.duration || 0.12) * 0.2) * SAMPLE_RATE));
    const f0 = n.freq;
    const f1 = n.endFreq || f0;
    const gain = n.gain || 0.22;
    const type = n.type || 'sine';

    let phase = 0;
    for (let i = 0; i < durSamples; i++) {
      const idx = startSample + i;
      if (idx >= totalSamples) break;

      const t = i / durSamples;
      // Smooth exponential frequency glide if f1 != f0
      const freq = f0 === f1 ? f0 : f0 * Math.pow(f1 / f0, t);
      phase += (2 * Math.PI * freq) / SAMPLE_RATE;

      let wave;
      if (type === 'triangle') {
        // Warm soft triangle wave
        wave = (2 / Math.PI) * Math.asin(Math.sin(phase));
      } else {
        wave = Math.sin(phase);
      }

      // Crisp attack + smooth exponential decay (zero pop/click!)
      let env;
      if (i < attackSamples) {
        env = i / attackSamples;
      } else {
        const decayT = (i - attackSamples) / Math.max(1, durSamples - attackSamples);
        env = Math.pow(0.004, decayT);
      }

      mix[idx] += wave * gain * env;
    }
  }

  // Encode 44-byte RIFF/WAVE header + 16-bit signed PCM samples
  const dataBytes = totalSamples * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // Mono
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  for (let i = 0; i < totalSamples; i++) {
    const clamped = Math.max(-0.98, Math.min(0.98, mix[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

function ensureInitialized() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Tell iOS 17+ Safari to route audio to the Media Playback channel (ignores physical Silent switch!)
  try {
    if (navigator.audioSession && 'type' in navigator.audioSession) {
      navigator.audioSession.type = 'playback';
    }
  } catch {
    // Ignore on unsupported browsers
  }

  wavUrls.tile = buildWavUrl([
    { freq: 540, endFreq: 680, type: 'triangle', startOffset: 0, duration: 0.05, gain: 0.24 },
  ]);

  wavUrls.hint = buildWavUrl([
    { freq: 680, endFreq: 880, type: 'sine', startOffset: 0, duration: 0.09, gain: 0.22 },
  ]);

  wavUrls.correct = buildWavUrl([
    { freq: 523.25, endFreq: 554, type: 'sine', startOffset: 0, duration: 0.12, gain: 0.28 },
    { freq: 659.25, type: 'triangle', startOffset: 0.075, duration: 0.15, gain: 0.24 },
    { freq: 783.99, endFreq: 805, type: 'sine', startOffset: 0.145, duration: 0.24, gain: 0.28 },
  ]);

  wavUrls.mastered = buildWavUrl([
    { freq: 523.25, type: 'sine', startOffset: 0, duration: 0.12, gain: 0.26 },
    { freq: 659.25, type: 'triangle', startOffset: 0.07, duration: 0.15, gain: 0.24 },
    { freq: 783.99, type: 'sine', startOffset: 0.14, duration: 0.20, gain: 0.26 },
    { freq: 1046.5, type: 'sine', startOffset: 0.22, duration: 0.30, gain: 0.26 },
  ]);

  wavUrls.wrong = buildWavUrl([
    { freq: 315, endFreq: 270, type: 'sine', startOffset: 0, duration: 0.13, gain: 0.28 },
    { freq: 248, endFreq: 218, type: 'triangle', startOffset: 0.11, duration: 0.18, gain: 0.24 },
  ]);

  wavUrls.complete = buildWavUrl([
    { freq: 523.25, type: 'triangle', startOffset: 0, duration: 0.15, gain: 0.25 },
    { freq: 659.25, type: 'triangle', startOffset: 0.085, duration: 0.15, gain: 0.25 },
    { freq: 783.99, type: 'triangle', startOffset: 0.17, duration: 0.17, gain: 0.25 },
    { freq: 1046.5, type: 'sine', startOffset: 0.255, duration: 0.38, gain: 0.28 },
  ]);

  // Pre-build a 2-slot pool per sound so rapid tile taps never cut each other off
  for (const [name, url] of Object.entries(wavUrls)) {
    audioPool[name] = {
      idx: 0,
      els: [createAudioEl(url), createAudioEl(url)],
    };
  }
}

function createAudioEl(url) {
  const el = new Audio(url);
  el.preload = 'auto';
  el.setAttribute('playsinline', '');
  el.volume = 0.85;
  return el;
}

function playClip(name) {
  if (!enabled) return;
  ensureInitialized();

  try {
    if (navigator.audioSession && navigator.audioSession.type !== 'playback') {
      navigator.audioSession.type = 'playback';
    }
  } catch {}

  const pool = audioPool[name];
  if (!pool) return;

  const el = pool.els[pool.idx];
  pool.idx = (pool.idx + 1) % pool.els.length;

  try {
    el.pause();
    el.currentTime = 0;
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {});
    }
    unlocked = true;
  } catch {
    // Ignore autoplay restriction if triggered outside user gesture
  }
}

// Pre-warm audio elements on first user touch on iOS Safari so even the very first tap plays cleanly
if (typeof window !== 'undefined') {
  const warmUp = () => {
    if (unlocked) return;
    ensureInitialized();
    window.removeEventListener('touchstart', warmUp);
    window.removeEventListener('pointerdown', warmUp);
  };
  window.addEventListener('touchstart', warmUp, { passive: true, once: true });
  window.addEventListener('pointerdown', warmUp, { passive: true, once: true });
}

export function playTileTap() {
  playClip('tile');
}

export function playHintSound() {
  playClip('hint');
}

export function playCorrectSound(isMastered = false) {
  playClip(isMastered ? 'mastered' : 'correct');
}

export function playWrongSound() {
  playClip('wrong');
}

export function playDrillCompleteSound() {
  playClip('complete');
}
