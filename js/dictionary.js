/**
 * 跃读 (YueDu) — Context-Aware Immersion-First Lookup Engine (v1.4)
 * Priority order:
 *  1. Supabase Edge Function (`lookup-word`) -> Gemini context-aware plain English,
 *     syllable breakdown, IPA phonetic, real audio URL, & hidden Chinese (cached server-side!)
 *  2. Optional user-provided Gemini key in Settings (if Edge Function secret isn't set yet)
 *  3. Curated YueDu plain-English glossary + Free Dictionary API (with stem fallback) +
 *     heuristic syllabifier so lookups always work even offline!
 */

import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from './cloudSync.js?v=1.6.1';

const EDGE_LOOKUP_URL = `${SUPABASE_URL}/functions/v1/lookup-word`;

const CURATED_DICTIONARY = {
  flicker: {
    pos: 'verb',
    syllables: 'flick·er',
    phonetic: '/ˈflɪk.ər/',
    english: 'To shine with an unsteady light that goes brighter and dimmer quickly, like a candle in the wind.',
    example: 'The candle began to flicker when the window opened.',
    chinese: '闪烁；摇曳',
  },
  fogged: {
    pos: 'adjective',
    syllables: 'fogged',
    phonetic: '/fɒɡd/',
    english: 'Covered with tiny drops of mist or steam so it is hard to see clearly through glass.',
    example: 'My glasses fogged up as soon as I walked into the warm kitchen.',
    chinese: '起雾的；蒙上水汽的',
  },
  assumed: {
    pos: 'verb',
    syllables: 'as·sumed',
    phonetic: '/əˈsjuːmd/',
    english: 'Thought something was true without actually checking or having proof.',
    example: 'I assumed the shop was closed because the lights were dim.',
    chinese: '假定；以为',
  },
  stubborn: {
    pos: 'adjective',
    syllables: 'stub·born',
    phonetic: '/ˈstʌb.ən/',
    english: 'Refusing to change your mind or stop doing something, even when it might be easier to stop.',
    example: 'He is too stubborn to ask for directions.',
    chinese: '固执的；倔强的',
  },
  'worked up the courage': {
    pos: 'phrase',
    syllables: 'worked up the cour·age',
    english: 'Slowly gathered enough bravery to do something that made you feel nervous.',
    example: 'She finally worked up the courage to speak on stage.',
    chinese: '鼓起勇气',
  },
  courage: {
    pos: 'noun',
    syllables: 'cour·age',
    phonetic: '/ˈkʌr.ɪdʒ/',
    english: 'The bravery to do something even when you feel scared or unsure.',
    example: 'It takes courage to start learning a new language.',
    chinese: '勇气；胆量',
  },
  reluctant: {
    pos: 'adjective',
    syllables: 're·luc·tant',
    phonetic: '/rɪˈlʌk.tənt/',
    english: 'Not really wanting to do something, so you feel unsure or slow to do it.',
    example: 'He was reluctant to wake her up so early.',
    chinese: '不情愿的；犹豫的',
  },
  interrupt: {
    pos: 'verb',
    syllables: 'in·ter·rupt',
    phonetic: '/ˌɪn.təˈrʌpt/',
    english: 'To stop someone while they are speaking or doing something.',
    example: 'Sorry to interrupt, but you dropped your keys.',
    chinese: '打断；打扰',
  },
  routine: {
    pos: 'noun',
    syllables: 'rou·tine',
    phonetic: '/ruːˈtiːn/',
    english: 'The usual set of things you do regularly in the same order every day or week.',
    example: 'Reading for twenty minutes before bed is part of my evening routine.',
    chinese: '日常习惯；惯例',
  },
  intrude: {
    pos: 'verb',
    syllables: 'in·trude',
    phonetic: '/ɪnˈtruːd/',
    english: 'To step into a private place or situation where you might not be wanted.',
    example: 'I did not mean to intrude on your family dinner.',
    chinese: '打扰；闯入',
  },
  fragrant: {
    pos: 'adjective',
    syllables: 'fra·grant',
    phonetic: '/ˈfreɪ.ɡrənt/',
    english: 'Having a pleasant, sweet, or comforting smell.',
    example: 'The room filled with the fragrant smell of fresh tea.',
    chinese: '芳香的；香气扑鼻的',
  },
  linger: {
    pos: 'verb',
    syllables: 'lin·ger',
    phonetic: '/ˈlɪŋ.ɡər/',
    english: 'To stay around a little longer instead of leaving or fading away right away.',
    example: 'The smell of coffee lingered in the kitchen all morning.',
    chinese: '停留；萦绕不去；流连',
  },
  'give it up': {
    pos: 'phrase',
    syllables: 'give it up',
    english: 'To stop trying to do something and walk away from it.',
    example: 'The climb was tough, but we refused to give it up.',
    chinese: '放弃；不再尝试',
  },
  momentum: {
    pos: 'noun',
    syllables: 'mo·men·tum',
    phonetic: '/məˈmen.təm/',
    english: 'The forward energy and smooth speed you build up once you get going.',
    example: 'Once you finish chapter one, the story builds real momentum.',
    chinese: '势头；推进力；顺畅的节奏',
  },
  curiosity: {
    pos: 'noun',
    syllables: 'cu·ri·os·i·ty',
    phonetic: '/ˌkjʊə.riˈɒs.ə.ti/',
    english: 'A strong, playful desire to learn or find out more about something.',
    example: 'Curiosity pushed him to open the dusty red box.',
    chinese: '好奇心',
  },
};

function normalizeLookupKey(text) {
  return String(text || '')
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Lightweight English syllable heuristic fallback when AI syllables aren't available.
 */
export function estimateSyllables(raw) {
  const words = String(raw || '').trim().split(/\s+/).filter(Boolean);
  return words
    .map((word) => {
      const clean = word.replace(/[^A-Za-z]/g, '');
      if (clean.length <= 4) return word;
      const parts = clean
        .toLowerCase()
        .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '')
        .replace(/^y/, '')
        .match(/[^aeiouy]*[aeiouy]+(?:[^aeiouy](?![aeiouy]))*/g);
      if (!parts || parts.length <= 1) return word;
      // Preserve original slice boundaries cleanly
      let cursor = 0;
      const chunks = [];
      for (let i = 0; i < parts.length; i++) {
        const len = i === parts.length - 1 ? clean.length - cursor : parts[i].length;
        if (len <= 0) continue;
        chunks.push(clean.slice(cursor, cursor + len));
        cursor += len;
      }
      return chunks.length > 1 ? chunks.join('·') : word;
    })
    .join(' ');
}

function getStemCandidates(key) {
  const candidates = [key];
  if (!key.includes(' ')) {
    if (key.endsWith('ies') && key.length > 4) candidates.push(key.slice(0, -3) + 'y');
    if (key.endsWith('ing') && key.length > 5) {
      candidates.push(key.slice(0, -3));
      candidates.push(key.slice(0, -3) + 'e');
      if (key[key.length - 4] === key[key.length - 5]) {
        candidates.push(key.slice(0, -4));
      }
    }
    if (key.endsWith('ed') && key.length > 4) {
      candidates.push(key.slice(0, -2));
      candidates.push(key.slice(0, -1));
      if (key[key.length - 3] === key[key.length - 4]) {
        candidates.push(key.slice(0, -3));
      }
    }
    if (key.endsWith('ly') && key.length > 4) candidates.push(key.slice(0, -2));
    if (key.endsWith('es') && key.length > 4) candidates.push(key.slice(0, -2));
    if (key.endsWith('s') && !key.endsWith('ss') && key.length > 3) candidates.push(key.slice(0, -1));
  }
  return Array.from(new Set(candidates));
}

function matchCurated(rawText) {
  const key = normalizeLookupKey(rawText);
  if (!key) return null;
  for (const c of getStemCandidates(key)) {
    if (CURATED_DICTIONARY[c]) {
      return {
        word: rawText.trim(),
        ...CURATED_DICTIONARY[c],
        audioUrl: '',
        source: 'YueDu Plain-English Glossary',
      };
    }
  }
  return null;
}

/**
 * Primary engine: Supabase Edge Function (`lookup-word`) — Context-aware Gemini + server cache + audio.
 */
async function lookupViaSupabaseEdge(text, sentenceContext) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const res = await fetch(EDGE_LOOKUP_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_PUBLISHABLE_KEY,
      },
      body: JSON.stringify({
        word: text.trim(),
        sentence: (sentenceContext || '').trim(),
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.needsApiKey || !data?.english) {
      return { needsApiKey: Boolean(data?.needsApiKey) };
    }
    return {
      word: data.word || text.trim(),
      pos: data.pos || (text.includes(' ') ? 'phrase' : 'word'),
      syllables: data.syllables || estimateSyllables(text),
      phonetic: data.phonetic || '',
      audioUrl: data.audioUrl || '',
      english: data.english,
      example: data.example || '',
      chinese: data.chinese || '',
      source: data.cached ? 'AI Context Lookup (Instant Cache)' : data.source || 'AI Context Lookup',
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

/**
 * Secondary direct Gemini lookup if user configured their own personal key in Settings.
 */
async function lookupWithUserGemini(text, sentenceContext, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;
  const prompt = [
    `Explain the English word or phrase "${text}" specifically in this sentence: "${sentenceContext || text}".`,
    `Return strict JSON with keys: "pos", "syllables" (middle dots like re·luc·tant), "phonetic" (IPA), "english" (1-2 simple everyday English sentences tailored to this sentence context), "example", "chinese" (concise Chinese meaning for this context).`,
  ].join('\n');

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.2 },
    }),
  });
  if (!res.ok) throw new Error('Gemini lookup failed');
  const data = await res.json();
  const parsed = JSON.parse(data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}');
  return {
    word: text.trim(),
    pos: parsed.pos || 'expression',
    syllables: parsed.syllables || estimateSyllables(text),
    phonetic: parsed.phonetic || '',
    audioUrl: '',
    english: parsed.english || '',
    example: parsed.example || '',
    chinese: parsed.chinese || '',
    source: 'AI Context Lookup',
  };
}

/**
 * Free online dictionary fallback with inflected stem retry + audio URL + Chinese fallback.
 */
async function lookupOnlineFree(text, needsAiKeyNotice = false) {
  const key = normalizeLookupKey(text);
  const isPhrase = key.includes(' ');
  let pos = isPhrase ? 'phrase' : 'word';
  let phonetic = '';
  let audioUrl = '';
  let english = '';
  let example = '';
  let chinese = '';

  if (!isPhrase) {
    for (const candidate of getStemCandidates(key)) {
      try {
        const dictRes = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(candidate)}`);
        if (dictRes.ok) {
          const entries = await dictRes.json();
          const first = entries?.[0];
          const phonetics = Array.isArray(first?.phonetics) ? first.phonetics : [];
          phonetic = first?.phonetic || phonetics.find((p) => p.text)?.text || '';
          audioUrl = phonetics.find((p) => p.audio)?.audio || '';
          const meaning = first?.meanings?.[0];
          if (meaning) {
            pos = meaning.partOfSpeech || pos;
            const def = meaning.definitions?.[0];
            english = def?.definition || '';
            example = def?.example || '';
          }
          if (english) break;
        }
      } catch {
        // Continue cleanly
      }
    }
  }

  try {
    const zhRes = await fetch(
      `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text.trim())}&langpair=en|zh-CN`
    );
    if (zhRes.ok) {
      const zhData = await zhRes.json();
      const translated = zhData?.responseData?.translatedText;
      if (translated && translated.toLowerCase() !== text.trim().toLowerCase()) {
        chinese = translated;
      }
    }
  } catch {
    // Offline fallback
  }

  if (!english) {
    english = needsAiKeyNotice
      ? `Context-aware AI lookup is ready on your server — add your free GEMINI_API_KEY in Supabase Secrets to get instant sentence-aware plain-English explanations for "${text.trim()}" and any idiom!`
      : `Could not find a dictionary entry for "${text.trim()}". Tap below to reveal the Chinese translation or check your connection.`;
  }

  return {
    word: text.trim(),
    pos,
    syllables: estimateSyllables(text),
    phonetic,
    audioUrl,
    english,
    example,
    chinese: chinese || '暂无在线中文释义',
    source: needsAiKeyNotice ? 'Fallback Dictionary (Add GEMINI_API_KEY for AI Context)' : 'Live English Dictionary',
  };
}

/**
 * Play pronunciation audio: uses real human dictionary MP3 if available,
 * otherwise native Web Speech API (clear Apple English voice on iPhone Safari!).
 */
let currentAudioEl = null;

export function speakEnglishText(text, audioUrl = '') {
  if (currentAudioEl) {
    currentAudioEl.pause();
    currentAudioEl = null;
  }

  if (audioUrl) {
    try {
      const audio = new Audio(audioUrl);
      currentAudioEl = audio;
      audio.play().catch(() => speakWithWebSpeech(text));
      return;
    } catch {
      // Fall through to Web Speech
    }
  }
  speakWithWebSpeech(text);
}

function speakWithWebSpeech(text) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(String(text || '').trim());
    utter.lang = 'en-US';
    utter.rate = 0.92;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const preferred =
      voices.find((v) => /en[-_]US/i.test(v.lang) && /(Samantha|Ava|Allison|Aaron|Alex|Google US)/i.test(v.name)) ||
      voices.find((v) => /en[-_]US/i.test(v.lang)) ||
      voices.find((v) => /^en/i.test(v.lang));
    if (preferred) utter.voice = preferred;
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech errors
  }
}

/**
 * Main lookup entry point.
 */
export async function lookupSelection(text, sentenceContext = '', geminiApiKey = '') {
  // 1. Try server-side Context AI Edge Function first (handles any word, conjugated verb, or phrase!)
  const edgeRes = await lookupViaSupabaseEdge(text, sentenceContext);
  if (edgeRes && edgeRes.english) {
    return edgeRes;
  }

  // 2. Try optional user-provided Gemini key in Settings
  if (geminiApiKey && geminiApiKey.trim()) {
    try {
      return await lookupWithUserGemini(text, sentenceContext, geminiApiKey.trim());
    } catch {
      // Fall through
    }
  }

  // 3. Curated glossary fallback (instant for sample chapters)
  const curated = matchCurated(text);
  if (curated) return curated;

  // 4. Free live dictionary with stem fallback + syllable estimation
  return lookupOnlineFree(text, Boolean(edgeRes?.needsApiKey));
}
