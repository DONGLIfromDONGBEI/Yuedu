/**
 * 跃读 (YueDu) — Warm, Tactile Web Audio Sound Effects (v1.6)
 * Zero external MP3s, instant response, tuned for iPhone Safari AudioContext unlock.
 */

let audioCtx = null;
let enabled = true;

export function setSoundEnabled(val) {
  enabled = Boolean(val);
}

export function isSoundEnabled() {
  return enabled;
}

function getContext() {
  if (!enabled) return null;
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(ctx, { freq, endFreq = null, type = 'sine', startOffset = 0, duration = 0.12, gain = 0.12 }) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }

  amp.gain.setValueAtTime(0.0001, now);
  amp.gain.linearRampToValueAtTime(gain, now + Math.min(0.014, duration * 0.25));
  amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(amp);
  amp.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Soft, crisp wooden pop when tapping a tile */
export function playTileTap() {
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, { freq: 520, endFreq: 660, type: 'triangle', duration: 0.045, gain: 0.08 });
}

/** Gentle subtle blip when tapping 💡 Hint */
export function playHintSound() {
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, { freq: 680, endFreq: 860, type: 'sine', duration: 0.08, gain: 0.07 });
}

/** Bright, warm rising chime ("ding-whoo!") when getting a blank right */
export function playCorrectSound(isMastered = false) {
  const ctx = getContext();
  if (!ctx) return;
  // Crisp warm rising fifth + gentle airy lift
  playTone(ctx, { freq: 523.25, endFreq: 554, type: 'sine', startOffset: 0, duration: 0.11, gain: 0.13 });
  playTone(ctx, { freq: 659.25, type: 'triangle', startOffset: 0.075, duration: 0.14, gain: 0.11 });
  playTone(ctx, { freq: 783.99, endFreq: 800, type: 'sine', startOffset: 0.14, duration: 0.22, gain: 0.12 });
  if (isMastered) {
    // Extra shimmer when hitting 3× Deep Green Mastered!
    playTone(ctx, { freq: 1046.5, type: 'sine', startOffset: 0.22, duration: 0.28, gain: 0.11 });
  }
}

/** Gentle, warm muted low double-tap when wrong or Forgot (calm, never harsh) */
export function playWrongSound() {
  const ctx = getContext();
  if (!ctx) return;
  playTone(ctx, { freq: 310, endFreq: 265, type: 'sine', startOffset: 0, duration: 0.12, gain: 0.11 });
  playTone(ctx, { freq: 245, endFreq: 215, type: 'triangle', startOffset: 0.10, duration: 0.17, gain: 0.09 });
}

/** Warm celebratory arpeggio on completing a Sentence Review drill */
export function playDrillCompleteSound() {
  const ctx = getContext();
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((freq, idx) => {
    playTone(ctx, {
      freq,
      type: idx === notes.length - 1 ? 'sine' : 'triangle',
      startOffset: idx * 0.085,
      duration: idx === notes.length - 1 ? 0.36 : 0.16,
      gain: 0.11,
    });
  });
}
