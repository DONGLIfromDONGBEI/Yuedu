/**
 * 跃读 (YueDu) — Text Tokenization, Offset Mapping & Sentence Extraction
 */

const WORD_REGEX = /[A-Za-z]+(?:['’\-][A-Za-z]+)*/g;

/**
 * Tokenize a plain text segment (between clozes) into words and non-word punctuation/spaces,
 * preserving exact character offsets relative to the full paragraph.
 */
export function tokenizeSegment(text, baseOffset = 0) {
  const tokens = [];
  let lastIndex = 0;
  WORD_REGEX.lastIndex = 0;
  let match;

  while ((match = WORD_REGEX.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: 'sep',
        text: text.slice(lastIndex, match.index),
        start: baseOffset + lastIndex,
        end: baseOffset + match.index,
      });
    }
    tokens.push({
      type: 'word',
      text: match[0],
      start: baseOffset + match.index,
      end: baseOffset + match.index + match[0].length,
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    tokens.push({
      type: 'sep',
      text: text.slice(lastIndex),
      start: baseOffset + lastIndex,
      end: baseOffset + text.length,
    });
  }

  return tokens;
}

/**
 * Split a paragraph into ordered segments of plain text and existing clozes.
 */
export function buildParagraphSegments(paragraphText, paragraphClozes) {
  const sorted = [...paragraphClozes].sort((a, b) => a.start - b.start);
  const segments = [];
  let cursor = 0;

  for (const cloze of sorted) {
    if (cloze.start < cursor || cloze.end > paragraphText.length) continue;
    if (cloze.start > cursor) {
      segments.push({
        type: 'text',
        text: paragraphText.slice(cursor, cloze.start),
        start: cursor,
        end: cloze.start,
      });
    }
    segments.push({
      type: 'cloze',
      cloze,
      start: cloze.start,
      end: cloze.end,
    });
    cursor = cloze.end;
  }

  if (cursor < paragraphText.length) {
    segments.push({
      type: 'text',
      text: paragraphText.slice(cursor),
      start: cursor,
      end: paragraphText.length,
    });
  }

  return segments;
}

/**
 * Extract the surrounding sentence containing [start, end] inside paragraphText.
 * Returns { sentenceText, sentenceStart, sentenceEnd }.
 */
export function extractSentenceContext(paragraphText, start, end) {
  // Walk left to sentence boundary (. ! ? followed by space/quote or start of paragraph)
  let sStart = 0;
  for (let i = start - 1; i >= 0; i--) {
    const ch = paragraphText[i];
    if (ch === '.' || ch === '!' || ch === '?') {
      // Avoid breaking on short abbreviations like Mr. / Mrs. / Dr. / St.
      const prevChunk = paragraphText.slice(Math.max(0, i - 4), i + 1);
      if (/\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs)\.$/i.test(prevChunk)) continue;
      // Move past closing quotes and spaces
      let candidate = i + 1;
      while (candidate < start && /[\s"'”’\)]/.test(paragraphText[candidate])) {
        candidate++;
      }
      if (candidate <= start) {
        sStart = candidate;
        break;
      }
    }
  }

  // Walk right to sentence end
  let sEnd = paragraphText.length;
  for (let i = end; i < paragraphText.length; i++) {
    const ch = paragraphText[i];
    if (ch === '.' || ch === '!' || ch === '?') {
      const prevChunk = paragraphText.slice(Math.max(0, i - 4), i + 1);
      if (/\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs)\.$/i.test(prevChunk)) continue;
      let candidate = i + 1;
      while (candidate < paragraphText.length && /["'”’\)]/.test(paragraphText[candidate])) {
        candidate++;
      }
      sEnd = candidate;
      break;
    }
  }

  const sentenceText = paragraphText.slice(sStart, sEnd).trim();
  const leadingTrim = paragraphText.slice(sStart, sEnd).indexOf(sentenceText);
  const adjustedStart = sStart + Math.max(0, leadingTrim);

  return {
    sentenceText,
    sentenceStart: start - adjustedStart,
    sentenceEnd: end - adjustedStart,
    paragraphSentenceStart: adjustedStart,
    paragraphSentenceEnd: adjustedStart + sentenceText.length,
  };
}

/**
 * Parse a cloze target into answer units:
 * - Single word -> letter units (e.g., "book" -> ["b", "o", "o", "k"])
 * - Multi-word phrase -> word units (e.g., "give it up" -> ["give", "it", "up"])
 */
export function getClozeUnits(text) {
  const cleaned = text.trim().replace(/\s+/g, ' ');
  const words = cleaned.split(' ').filter(Boolean);
  if (words.length > 1) {
    return {
      isPhrase: true,
      units: words,
      normalizedAnswer: words.join(' ').toLowerCase(),
    };
  }
  const letters = Array.from(cleaned);
  return {
    isPhrase: false,
    units: letters,
    normalizedAnswer: cleaned.toLowerCase(),
  };
}

/**
 * Normalize user input for fair comparison (ignores case, extra spaces, smart apostrophes).
 */
export function normalizeAnswer(str) {
  return String(str || '')
    .trim()
    .replace(/[’‘]/g, "'")
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * Fisher-Yates shuffle that avoids returning the exact original order when length > 1.
 */
export function scrambleUnits(units) {
  const indexed = units.map((value, idx) => ({ id: `${idx}_${value}`, value, origIdx: idx }));
  if (indexed.length <= 1) return indexed;

  const allSame = indexed.every((u) => u.value.toLowerCase() === indexed[0].value.toLowerCase());
  if (allSame) return indexed;

  for (let attempt = 0; attempt < 8; attempt++) {
    const arr = [...indexed];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    const sameOrder = arr.every((item, idx) => item.value.toLowerCase() === units[idx].toLowerCase());
    if (!sameOrder) return arr;
  }
  return indexed.reverse();
}

/**
 * Check if a candidate [start, end] overlaps any existing cloze in the same paragraph.
 */
export function hasClozeOverlap(paragraphClozes, start, end) {
  return paragraphClozes.some((c) => start < c.end && end > c.start);
}

/**
 * Trim leading/trailing non-word punctuation from a raw text selection.
 */
export function trimSelectionOffsets(paragraphText, rawStart, rawEnd) {
  let start = Math.max(0, rawStart);
  let end = Math.min(paragraphText.length, rawEnd);

  while (start < end && !/[A-Za-z0-9]/.test(paragraphText[start])) start++;
  while (end > start && !/[A-Za-z0-9]/.test(paragraphText[end - 1])) end--;

  return {
    start,
    end,
    text: paragraphText.slice(start, end),
  };
}
