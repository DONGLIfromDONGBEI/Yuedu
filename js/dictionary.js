/**
 * 跃读 (YueDu) — Immersion-First Lookup Engine
 * Always presents a simple, plain everyday English explanation first,
 * while keeping the Chinese meaning hidden behind a tap-to-reveal button.
 */

const CURATED_DICTIONARY = {
  // Sample Book 1: The Midnight Bakery
  flicker: {
    pos: 'verb',
    phonetic: '/ˈflɪk.ər/',
    english: 'To shine with an unsteady light that goes brighter and dimmer quickly, like a candle in the wind.',
    example: 'The candle began to flicker when the window opened.',
    chinese: '闪烁；摇曳',
  },
  fogged: {
    pos: 'adjective',
    phonetic: '/fɒɡd/',
    english: 'Covered with tiny drops of mist or steam so it is hard to see clearly through glass.',
    example: 'My glasses fogged up as soon as I walked into the warm kitchen.',
    chinese: '起雾的；蒙上水汽的',
  },
  assumed: {
    pos: 'verb',
    phonetic: '/əˈsjuːmd/',
    english: 'Thought something was true without actually checking or having proof.',
    example: 'I assumed the shop was closed because the lights were dim.',
    chinese: '假定；以为',
  },
  stubborn: {
    pos: 'adjective',
    phonetic: '/ˈstʌb.ən/',
    english: 'Refusing to change your mind or stop doing something, even when it might be easier to stop.',
    example: 'He is too stubborn to ask for directions.',
    chinese: '固执的；倔强的',
  },
  'worked up the courage': {
    pos: 'phrase',
    english: 'Slowly gathered enough bravery to do something that made you feel nervous.',
    example: 'She finally worked up the courage to speak on stage.',
    chinese: '鼓起勇气',
  },
  courage: {
    pos: 'noun',
    phonetic: '/ˈkʌr.ɪdʒ/',
    english: 'The bravery to do something even when you feel scared or unsure.',
    example: 'It takes courage to start learning a new language.',
    chinese: '勇气；胆量',
  },
  reluctant: {
    pos: 'adjective',
    phonetic: '/rɪˈlʌk.tənt/',
    english: 'Not really wanting to do something, so you feel unsure or slow to do it.',
    example: 'He was reluctant to wake her up so early.',
    chinese: '不情愿的；犹豫的',
  },
  interrupt: {
    pos: 'verb',
    phonetic: '/ˌɪn.təˈrʌpt/',
    english: 'To stop someone while they are speaking or doing something.',
    example: 'Sorry to interrupt, but you dropped your keys.',
    chinese: '打断；打扰',
  },
  routine: {
    pos: 'noun',
    phonetic: '/ruːˈtiːn/',
    english: 'The usual set of things you do regularly in the same order every day or week.',
    example: 'Reading for twenty minutes before bed is part of my evening routine.',
    chinese: '日常习惯；惯例',
  },
  intrude: {
    pos: 'verb',
    phonetic: '/ɪnˈtruːd/',
    english: 'To step into a private place or situation where you might not be wanted.',
    example: 'I did not mean to intrude on your family dinner.',
    chinese: '打扰；闯入',
  },
  chimed: {
    pos: 'verb',
    phonetic: '/tʃaɪmd/',
    english: 'Made a clear, pleasant ringing sound like a small bell.',
    example: 'The shop bell chimed softly as the door swung open.',
    chinese: '发出清脆的铃声；鸣响',
  },
  fragrant: {
    pos: 'adjective',
    phonetic: '/ˈfreɪ.ɡrənt/',
    english: 'Having a pleasant, sweet, or comforting smell.',
    example: 'The room filled with the fragrant smell of fresh tea.',
    chinese: '芳香的；香气扑鼻的',
  },
  linger: {
    pos: 'verb',
    phonetic: '/ˈlɪŋ.ɡər/',
    english: 'To stay around a little longer instead of leaving or fading away right away.',
    example: 'The smell of coffee lingered in the kitchen all morning.',
    chinese: '停留；萦绕不去；流连',
  },
  'give it up': {
    pos: 'phrase',
    english: 'To stop trying to do something and walk away from it.',
    example: 'The climb was tough, but we refused to give it up.',
    chinese: '放弃；不再尝试',
  },
  'give up': {
    pos: 'phrasal verb',
    english: 'To quit doing or trying something because it feels too hard or takes too long.',
    example: 'Do not give up just because the first chapter feels tricky.',
    chinese: '放弃',
  },
  teased: {
    pos: 'verb',
    phonetic: '/tiːzd/',
    english: 'Made a light, playful joke about someone in a friendly way.',
    example: 'My friends teased me for always arriving ten minutes early.',
    chinese: '打趣；开玩笑地逗',
  },
  'to be honest': {
    pos: 'phrase',
    english: 'Used when you want to share your real, direct feelings openly.',
    example: 'To be honest, I prefer reading on a quiet Sunday morning.',
    chinese: '老实说；说实话',
  },
  admitted: {
    pos: 'verb',
    phonetic: '/ədˈmɪt.ɪd/',
    english: 'Agreed or confessed that something is true, often something a bit awkward.',
    example: 'He admitted that he had forgotten the name of the street.',
    chinese: '承认；坦白',
  },
  'stop by': {
    pos: 'phrasal verb',
    english: 'To visit a place briefly on your way somewhere else.',
    example: 'Feel free to stop by my desk whenever you have a question.',
    chinese: '顺道拜访；顺路去',
  },
  'take for granted': {
    pos: 'phrase',
    english: 'To stop noticing how good or valuable something is because you expect it to always be there.',
    example: 'We often take warm sunny days for granted until winter arrives.',
    chinese: '习以为常；把……视为理所当然',
  },
  'run out of': {
    pos: 'phrasal verb',
    english: 'To use all of something so there is none left.',
    example: 'We ran out of milk, so I drank my coffee black.',
    chinese: '用完；耗尽',
  },
  batch: {
    pos: 'noun',
    phonetic: '/bætʃ/',
    english: 'A group of things baked, cooked, or made together at the same time.',
    example: 'She baked a fresh batch of cookies for the guests.',
    chinese: '一批；一炉',
  },
  brioche: {
    pos: 'noun',
    phonetic: '/briˈɒʃ/',
    english: 'A soft, slightly sweet French bread made with plenty of butter and eggs.',
    example: 'Warm brioche tastes wonderful with a little jam.',
    chinese: '布里欧修面包（法式黄油软面包）',
  },
  hesitated: {
    pos: 'verb',
    phonetic: '/ˈhez.ɪ.teɪ.tɪd/',
    english: 'Paused for a moment before doing or saying something because you felt unsure.',
    example: 'She hesitated for a second before knocking on the door.',
    chinese: '犹豫；停顿',
  },
  'catch sight of': {
    pos: 'phrase',
    english: 'To suddenly notice or see someone or something for a brief moment.',
    example: 'I caught sight of an old friend walking across the street.',
    chinese: '突然看见；瞥见',
  },
  tension: {
    pos: 'noun',
    phonetic: '/ˈten.ʃən/',
    english: 'A tight, stressed feeling in your body or mind when you are worried or under pressure.',
    example: 'A short walk after work helps release the tension in my shoulders.',
    chinese: '紧张感；压力',
  },
  'melt away': {
    pos: 'phrasal verb',
    english: 'To slowly disappear until nothing is left, like ice turning into water.',
    example: 'All her worries melted away once the music started.',
    chinese: '慢慢消散；融化消失',
  },
  'stumbled upon': {
    pos: 'phrasal verb',
    english: 'Found something interesting completely by chance, without looking for it.',
    example: 'I stumbled upon a tiny bookstore tucked behind the station.',
    chinese: '偶然发现；无意中碰到',
  },
  'turned out': {
    pos: 'phrasal verb',
    english: 'Ended up being a certain way in the end, often differently than expected.',
    example: 'The rainy afternoon turned out to be the best part of our trip.',
    chinese: '结果是；原来是',
  },
  curiosity: {
    pos: 'noun',
    phonetic: '/ˌkjʊə.riˈɒs.ə.ti/',
    english: 'A strong, playful desire to learn or find out more about something.',
    example: 'Curiosity pushed him to open the dusty red box.',
    chinese: '好奇心',
  },
  breadcrumbs: {
    pos: 'noun',
    phonetic: '/ˈbred.krʌmz/',
    english: 'Tiny pieces of bread; also used to mean small clues that help you find your way.',
    example: 'Her notes served as breadcrumbs guiding her back to the right idea.',
    chinese: '面包屑；指引方向的线索',
  },

  // Sample Book 2: The Art of Leaping Ahead
  stumble: {
    pos: 'verb',
    phonetic: '/ˈstʌm.bəl/',
    english: 'To trip slightly while walking, or to get stuck briefly while reading or speaking.',
    example: 'Do not worry if you stumble over a long word while reading aloud.',
    chinese: '绊一下；磕绊；卡壳',
  },
  momentum: {
    pos: 'noun',
    phonetic: '/məˈmen.təm/',
    english: 'The forward energy and smooth speed you build up once you get going.',
    example: 'Once you finish chapter one, the story builds real momentum.',
    chinese: '势头；推进力；顺畅的节奏',
  },
  chore: {
    pos: 'noun',
    phonetic: '/tʃɔːr/',
    english: 'A boring everyday task that feels like work rather than fun.',
    example: 'Washing dishes felt like a chore until I started listening to podcasts.',
    chinese: '枯燥的差事；杂务',
  },
  isolated: {
    pos: 'adjective',
    phonetic: '/ˈaɪ.sə.leɪ.tɪd/',
    english: 'Separated on its own, cut off from everything around it.',
    example: 'Memorizing isolated words is much harder than remembering them in a story.',
    chinese: '孤立的；单独分离的',
  },
  encounter: {
    pos: 'verb',
    phonetic: '/ɪnˈkaʊn.tər/',
    english: 'To meet or come across something, often unexpectedly.',
    example: 'You will encounter the same common words again and again in novels.',
    chinese: '遇到；邂逅',
  },
  vivid: {
    pos: 'adjective',
    phonetic: '/ˈvɪv.ɪd/',
    english: 'So clear, bright, and detailed that you can almost see it right in front of you.',
    example: 'She painted a vivid picture of life by the sea.',
    chinese: '生动的；栩栩如生的',
  },
  friction: {
    pos: 'noun',
    phonetic: '/ˈfrɪk.ʃən/',
    english: 'Anything that slows you down or makes a smooth process feel bumpy or annoying.',
    example: 'Good tools remove friction so you can focus on enjoying the book.',
    chinese: '阻力；摩擦；阻碍感',
  },
  'pick up': {
    pos: 'phrasal verb',
    english: 'To learn a new skill, word, or habit naturally through practice rather than heavy studying.',
    example: 'Kids pick up new expressions quickly just by listening.',
    chinese: '自然学会；习得',
  },
  'sink in': {
    pos: 'phrasal verb',
    english: 'To slowly become deeply understood and remembered in your mind.',
    example: 'Give the chapter a day to sink in, then reread the tricky parts.',
    chinese: '慢慢领会；深入脑海；沉淀下来',
  },
  'make sense of': {
    pos: 'phrase',
    english: 'To understand something that seemed confusing or unclear at first.',
    example: 'After reading it twice, I could finally make sense of the joke.',
    chinese: '理解；弄明白',
  },
  remarkable: {
    pos: 'adjective',
    phonetic: '/rɪˈmɑː.kə.bəl/',
    english: 'Unusual or impressive in a way that makes people stop and notice.',
    example: 'It is remarkable how much easier a book feels on the second read.',
    chinese: '非凡的；引人注目的；了不起的',
  },

  // Sample Book 3: Sherlock Holmes
  seldom: {
    pos: 'adverb',
    phonetic: '/ˈsel.dəm/',
    english: 'Not very often; almost never.',
    example: 'It seldom snows in this coastal town.',
    chinese: '很少；不常',
  },
  eclipses: {
    pos: 'verb',
    phonetic: '/ɪˈklɪp.sɪz/',
    english: 'Shines so brightly or seems so important that everyone else looks small by comparison.',
    example: 'Her performance eclipsed every other act in the show.',
    chinese: '使相形见绌；盖过……的光芒',
  },
  predominates: {
    pos: 'verb',
    phonetic: '/prɪˈdɒm.ɪ.neɪts/',
    english: 'Stands above the rest as the strongest, main, or most noticeable one.',
    example: 'Warm orange tones predominate in the painting.',
    chinese: '占主导地位；居首位',
  },
  akin: {
    pos: 'adjective',
    phonetic: '/əˈkɪn/',
    english: 'Very similar in nature or closely related to something else.',
    example: 'What he felt was closer to respect than anything akin to fear.',
    chinese: '类似的；近似的',
  },
  abhorrent: {
    pos: 'adjective',
    phonetic: '/əbˈhɒr.ənt/',
    english: 'Deeply disliked or completely against what someone values or enjoys.',
    example: 'Careless guesswork was abhorrent to the detective.',
    chinese: '令人厌恶的；格格不入的',
  },
  precise: {
    pos: 'adjective',
    phonetic: '/prɪˈsaɪs/',
    english: 'Exact, careful, and completely clear down to the small details.',
    example: 'She gave us precise directions to the hidden cafe.',
    chinese: '精确的；严谨的',
  },
  gibe: {
    pos: 'noun',
    phonetic: '/dʒaɪb/',
    english: 'A sharp, teasing remark meant to mock someone or something.',
    example: 'He brushed off his rival’s gibe with a calm smile.',
    chinese: '嘲讽；讽刺的话',
  },
  sneer: {
    pos: 'noun',
    phonetic: '/snɪər/',
    english: 'A cold, mocking smile or tone that shows you look down on something.',
    example: 'There was a faint sneer in his voice when he spoke of luck.',
    chinese: '冷笑；讥笑',
  },
  motives: {
    pos: 'noun',
    phonetic: '/ˈməʊ.tɪvz/',
    english: 'The hidden reasons behind why someone chooses to do something.',
    example: 'A good detective always looks closely at a person’s motives.',
    chinese: '动机；意图',
  },
  intrusions: {
    pos: 'noun',
    phonetic: '/ɪnˈtruː.ʒənz/',
    english: 'Unwelcome interruptions that disturb a quiet or carefully organized space.',
    example: 'He silenced his phone to avoid intrusions while reading.',
    chinese: '打扰；闯入；干扰',
  },
  delicate: {
    pos: 'adjective',
    phonetic: '/ˈdel.ɪ.kət/',
    english: 'Fine, sensitive, or easily disturbed if not handled with care.',
    example: 'The watch had a delicate inner mechanism.',
    chinese: '精巧的；细腻的；敏感的',
  },
  temperament: {
    pos: 'noun',
    phonetic: '/ˈtem.pər.ə.mənt/',
    english: 'A person’s natural personality and usual way of feeling and reacting.',
    example: 'She has a calm, steady temperament even under pressure.',
    chinese: '性情；气质',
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
 * Try simple English stem variants against curated dictionary (e.g. "lingered" -> "linger").
 */
function matchCurated(rawText) {
  const key = normalizeLookupKey(rawText);
  if (!key) return null;
  if (CURATED_DICTIONARY[key]) {
    return { word: rawText.trim(), ...CURATED_DICTIONARY[key], source: 'YueDu Plain-English Glossary' };
  }

  // Try basic inflection stems for single words
  if (!key.includes(' ')) {
    const candidates = [];
    if (key.endsWith('ies')) candidates.push(key.slice(0, -3) + 'y');
    if (key.endsWith('ing')) {
      candidates.push(key.slice(0, -3));
      candidates.push(key.slice(0, -3) + 'e');
    }
    if (key.endsWith('ed')) {
      candidates.push(key.slice(0, -2));
      candidates.push(key.slice(0, -1));
    }
    if (key.endsWith('s') && !key.endsWith('ss')) {
      candidates.push(key.slice(0, -1));
      if (key.endsWith('es')) candidates.push(key.slice(0, -2));
    }
    for (const c of candidates) {
      if (CURATED_DICTIONARY[c]) {
        return { word: rawText.trim(), ...CURATED_DICTIONARY[c], source: 'YueDu Plain-English Glossary' };
      }
    }
  }
  return null;
}

/**
 * Optional Gemini API contextual lookup for ultra-natural simple English + hidden Chinese.
 */
async function lookupWithGemini(text, sentenceContext, apiKey) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;
  const prompt = [
    `Explain the English word or phrase "${text}" as used in this sentence: "${sentenceContext || text}".`,
    `Return strict JSON with keys:`,
    `- "pos": short part of speech (e.g. "verb", "phrase", "adjective")`,
    `- "english": 1 short explanation written in very simple, everyday plain English (easy for a B1 learner, no hard dictionary words)`,
    `- "example": 1 short everyday example sentence`,
    `- "chinese": concise natural Chinese meaning`,
    `Respond with JSON only.`,
  ].join('\n');

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' },
    }),
  });
  if (!res.ok) throw new Error('Gemini lookup failed');
  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  const parsed = JSON.parse(raw);
  return {
    word: text.trim(),
    pos: parsed.pos || 'expression',
    phonetic: '',
    english: parsed.english || '',
    example: parsed.example || '',
    chinese: parsed.chinese || '',
    source: 'AI Plain-English Context',
  };
}

/**
 * Free online English dictionary + Chinese translation fallback (no API key needed).
 */
async function lookupOnlineFree(text) {
  const key = normalizeLookupKey(text);
  const isPhrase = key.includes(' ');
  let pos = isPhrase ? 'phrase' : 'word';
  let phonetic = '';
  let english = '';
  let example = '';
  let chinese = '';

  // 1. Free English Dictionary API (great for single words)
  if (!isPhrase) {
    try {
      const dictRes = await fetch(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(key)}`);
      if (dictRes.ok) {
        const entries = await dictRes.json();
        const first = entries?.[0];
        phonetic = first?.phonetic || first?.phonetics?.find((p) => p.text)?.text || '';
        const meaning = first?.meanings?.[0];
        if (meaning) {
          pos = meaning.partOfSpeech || pos;
          const def = meaning.definitions?.[0];
          english = def?.definition || '';
          example = def?.example || '';
        }
      }
    } catch {
      // Offline or blocked; fall through cleanly
    }
  }

  // 2. Free Chinese meaning fallback (stays hidden in UI until tapped!)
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
    english = isPhrase
      ? `This is a multi-word English phrase ("${text.trim()}"). Try reading it inside the sentence first, or tap below for the Chinese meaning. (Tip: Add a free Gemini API key in Settings for instant plain-English explanations of any idiom!)`
      : `Could not reach the online dictionary for "${text.trim()}". Try guessing from context or add an optional Gemini API key in Settings for AI plain-English explanations.`;
  }

  return {
    word: text.trim(),
    pos,
    phonetic,
    english,
    example,
    chinese: chinese || '暂无在线中文释义（请检查网络连接或配置 AI 查词）',
    source: isPhrase ? 'Context & Online Lookup' : 'Live English Dictionary',
  };
}

/**
 * Main lookup entry point.
 */
export async function lookupSelection(text, sentenceContext = '', geminiApiKey = '') {
  // 1. If Gemini key is configured and it's a phrase or not in curated glossary, use AI contextual lookup
  const curated = matchCurated(text);
  if (curated && !geminiApiKey) {
    return curated;
  }

  if (geminiApiKey && geminiApiKey.trim()) {
    try {
      return await lookupWithGemini(text, sentenceContext, geminiApiKey.trim());
    } catch {
      if (curated) return curated;
    }
  }

  if (curated) return curated;
  return lookupOnlineFree(text);
}
