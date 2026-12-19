/**
 * 跃读 (YueDu) — Zero-Dependency Client-Side EPUB & TXT Parser
 * Uses native browser DecompressionStream('deflate-raw') + DOMParser.
 */

import { generateId } from './storage.js';

const THEMES = ['theme-orange', 'theme-green', 'theme-sunset', 'theme-amber'];

/**
 * Parse an uploaded File (.epub or .txt) into a YueDu Book object.
 */
export async function parseUploadedBook(file) {
  const name = file.name || 'Untitled Book';
  const lower = name.toLowerCase();

  if (lower.endsWith('.txt')) {
    const rawText = await file.text();
    return buildBookFromTxt(rawText, name);
  }

  if (lower.endsWith('.epub')) {
    const buffer = await file.arrayBuffer();
    return buildBookFromEpub(buffer, name);
  }

  throw new Error('Please upload an .epub or .txt file.');
}

/* ---------- TXT Parser ---------- */

function buildBookFromTxt(rawText, filename) {
  const cleanTitle = filename.replace(/\.txt$/i, '').replace(/[_-]+/g, ' ').trim() || 'Uploaded Text';
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  const blocks = normalized
    .split(/\n\s*\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0);

  if (blocks.length === 0) {
    throw new Error('This TXT file appears to be empty.');
  }

  // Detect natural chapter headings (e.g. "Chapter 1", "CHAPTER I", "Part 1")
  const chapterHeadingRe = /^(?:chapter|part|section)\s+(?:[0-9]+|[ivxlcdm]+)\b/i;
  const chapters = [];
  let current = { title: 'Chapter 1', paragraphs: [] };

  for (const block of blocks) {
    if (block.length < 90 && chapterHeadingRe.test(block)) {
      if (current.paragraphs.length > 0) {
        chapters.push(current);
      }
      current = { title: block, paragraphs: [] };
    } else {
      current.paragraphs.push(block);
    }
  }
  if (current.paragraphs.length > 0) {
    chapters.push(current);
  }

  // If no explicit chapter markers and very long, chunk into readable 22-paragraph parts
  const finalChapters =
    chapters.length === 1 && chapters[0].paragraphs.length > 35
      ? chunkParagraphs(chapters[0].paragraphs, 22)
      : chapters;

  return {
    id: generateId('book'),
    title: cleanTitle,
    author: 'Imported TXT',
    level: 'Custom Book',
    blurb: `${finalChapters.length} ${finalChapters.length === 1 ? 'section' : 'chapters'} · ${blocks.length} paragraphs imported from your device.`,
    theme: THEMES[Math.floor(Math.random() * THEMES.length)],
    isSample: false,
    createdAt: Date.now(),
    lastOpenedAt: Date.now(),
    lastChapterIndex: 0,
    chapters: finalChapters,
  };
}

function chunkParagraphs(paragraphs, size) {
  const out = [];
  for (let i = 0; i < paragraphs.length; i += size) {
    out.push({
      title: `Part ${out.length + 1}`,
      paragraphs: paragraphs.slice(i, i + size),
    });
  }
  return out;
}

/* ---------- Pure-JS ZIP Reader (Central Directory + DecompressionStream) ---------- */

async function unzipEpub(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(arrayBuffer);

  // Locate End of Central Directory (EOCD) signature 0x06054b50
  let eocdOffset = -1;
  const searchStart = Math.max(0, bytes.length - 65557);
  for (let i = bytes.length - 22; i >= searchStart; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Could not read EPUB archive (invalid ZIP structure).');
  }

  const cdEntries = view.getUint16(eocdOffset + 10, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map();

  let ptr = cdOffset;
  for (let i = 0; i < cdEntries; i++) {
    if (view.getUint32(ptr, true) !== 0x02014b50) break;
    const method = view.getUint16(ptr + 10, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const nameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);
    const fileName = decoder.decode(bytes.subarray(ptr + 46, ptr + 46 + nameLen));

    entries.set(fileName, { method, compressedSize, localHeaderOffset });
    ptr += 46 + nameLen + extraLen + commentLen;
  }

  async function readEntryText(entryPath) {
    const entry = entries.get(entryPath);
    if (!entry) return null;
    const lh = entry.localHeaderOffset;
    if (view.getUint32(lh, true) !== 0x04034b50) return null;
    const localNameLen = view.getUint16(lh + 26, true);
    const localExtraLen = view.getUint16(lh + 28, true);
    const dataStart = lh + 30 + localNameLen + localExtraLen;
    const slice = bytes.subarray(dataStart, dataStart + entry.compressedSize);

    if (entry.method === 0) {
      return decoder.decode(slice);
    }
    if (entry.method === 8) {
      if (typeof DecompressionStream === 'undefined') {
        throw new Error('Your browser does not support native EPUB decompression.');
      }
      const stream = new Blob([slice]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      const decompressed = await new Response(stream).arrayBuffer();
      return decoder.decode(decompressed);
    }
    return null;
  }

  return { entries, readEntryText };
}

function resolveRelativePath(baseDir, href) {
  const cleanHref = decodeURIComponent(href.split('#')[0]);
  if (!baseDir) return cleanHref;
  const parts = (baseDir + '/' + cleanHref).split('/');
  const stack = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') stack.pop();
    else stack.push(part);
  }
  return stack.join('/');
}

async function buildBookFromEpub(arrayBuffer, filename) {
  const { entries, readEntryText } = await unzipEpub(arrayBuffer);
  const parser = new DOMParser();

  // 1. Read META-INF/container.xml to find the OPF rootfile
  const containerXml = await readEntryText('META-INF/container.xml');
  let opfPath = null;
  if (containerXml) {
    const doc = parser.parseFromString(containerXml, 'application/xml');
    const rootfile = doc.querySelector('rootfile');
    opfPath = rootfile?.getAttribute('full-path') || null;
  }
  if (!opfPath) {
    for (const key of entries.keys()) {
      if (key.toLowerCase().endsWith('.opf')) {
        opfPath = key;
        break;
      }
    }
  }
  if (!opfPath) {
    throw new Error('Could not locate content manifest inside this EPUB.');
  }

  const opfText = await readEntryText(opfPath);
  const opfDoc = parser.parseFromString(opfText, 'application/xml');
  const opfDir = opfPath.includes('/') ? opfPath.slice(0, opfPath.lastIndexOf('/')) : '';

  const titleEl = opfDoc.querySelector('metadata title, dc\\:title, title');
  const authorEl = opfDoc.querySelector('metadata creator, dc\\:creator, creator');
  const title =
    titleEl?.textContent?.trim() ||
    filename.replace(/\.epub$/i, '').replace(/[_-]+/g, ' ').trim();
  const author = authorEl?.textContent?.trim() || 'EPUB Author';

  // 2. Map manifest items and read spine order
  const manifest = new Map();
  opfDoc.querySelectorAll('manifest item').forEach((item) => {
    const id = item.getAttribute('id');
    const href = item.getAttribute('href');
    if (id && href) {
      manifest.set(id, {
        href: resolveRelativePath(opfDir, href),
        mediaType: item.getAttribute('media-type') || '',
      });
    }
  });

  const spineIds = Array.from(opfDoc.querySelectorAll('spine itemref'))
    .map((ref) => ref.getAttribute('idref'))
    .filter(Boolean);

  const chapters = [];

  for (const idref of spineIds) {
    const item = manifest.get(idref);
    if (!item) continue;
    const html = await readEntryText(item.href);
    if (!html) continue;

    const doc = parser.parseFromString(html, 'text/html');
    const body = doc.body;
    if (!body) continue;

    // Remove scripts/styles/nav noise
    body.querySelectorAll('script, style, nav').forEach((el) => el.remove());

    const headingEl = body.querySelector('h1, h2, h3');
    const rawHeading = headingEl?.textContent?.replace(/\s+/g, ' ').trim() || '';

    const paraEls = Array.from(body.querySelectorAll('p, blockquote, li'));
    let paragraphs = paraEls
      .map((el) => el.textContent.replace(/\s+/g, ' ').trim())
      .filter((t) => t.length > 0);

    if (paragraphs.length === 0) {
      const fallbackText = body.textContent.replace(/\r/g, '').trim();
      paragraphs = fallbackText
        .split(/\n{2,}/)
        .map((t) => t.replace(/\s+/g, ' ').trim())
        .filter((t) => t.length > 20);
    }

    // Skip empty cover/title-only pages with fewer than 20 words total
    const wordCount = paragraphs.join(' ').split(/\s+/).filter(Boolean).length;
    if (wordCount < 18) continue;

    chapters.push({
      title: rawHeading && rawHeading.length < 90 ? rawHeading : `Chapter ${chapters.length + 1}`,
      paragraphs,
    });
  }

  if (chapters.length === 0) {
    throw new Error('No readable text chapters were found in this EPUB.');
  }

  return {
    id: generateId('book'),
    title,
    author,
    level: 'Imported EPUB',
    blurb: `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} unpacked directly in your browser.`,
    theme: THEMES[Math.floor(Math.random() * THEMES.length)],
    isSample: false,
    createdAt: Date.now(),
    lastOpenedAt: Date.now(),
    lastChapterIndex: 0,
    chapters,
  };
}
