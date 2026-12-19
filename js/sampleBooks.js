/**
 * 跃读 (YueDu) — Pre-loaded Sample English Books & First-Launch Starter Clozes
 */

import { extractSentenceContext } from './textEngine.js';

export const SAMPLE_BOOKS = [
  {
    id: 'sample_midnight_bakery',
    title: 'The Midnight Bakery on Maple Street',
    author: 'YueDu Originals',
    level: 'B1–B2 · Story',
    blurb:
      'A warm contemporary short story packed with natural everyday idioms and vivid vocabulary — great for testing both word and phrase clozes.',
    theme: 'theme-orange',
    isSample: true,
    createdAt: 1700000003000,
    lastOpenedAt: 1700000003000,
    lastChapterIndex: 0,
    chapters: [
      {
        title: 'Chapter 1: The Warm Glow at 11 PM',
        paragraphs: [
          'Every Friday night, when the rest of Maple Street went dark, a narrow yellow light would flicker behind the fogged window of Hana’s bakery. Most neighbors assumed she was simply cleaning up, too stubborn to leave a single tray unwashed before Saturday morning.',
          'Daniel had walked past that window for nearly a year before he finally worked up the courage to push the door open. At first, he felt reluctant to interrupt her quiet routine, worried that he might intrude on a private moment.',
          'The moment the brass bell chimed, a fragrant wave of roasted butter and cinnamon wrapped around him. The smell seemed to linger in the cool autumn air, making the noisy city outside feel miles away.',
          'Hana looked up from a wooden table dusted with flour and offered a calm smile. “You look like someone who almost decided to give it up and go home,” she teased, sliding a fresh paper bag across the counter.',
          '“To be honest, I nearly did,” Daniel admitted with a laugh. “I kept telling myself I would stop by next week, and somehow next week turned into a whole year.”',
          '“People take small pleasures for granted until they run out of time,” Hana said gently. “Sit down. The first batch of brioche just came out of the oven, and it would be a shame to eat it alone.”',
        ],
      },
      {
        title: 'Chapter 2: The Recipe Notebook',
        paragraphs: [
          'By the third Friday, Daniel no longer hesitated at the doorway. He would catch sight of Hana arranging warm loaves on wire racks, and the tension from his long week at the office would melt away almost instantly.',
          'One rainy evening, while waiting for the kettle to boil, he stumbled upon a worn leather notebook resting beside the register. Its pages were crowded with neat handwriting, tiny sketches of wheat stalks, and notes crossed out in red ink.',
          '“That is my museum of mistakes,” Hana explained when she noticed his curiosity. “Every loaf that turned out flat or burnt is written down in there. If I only kept my successes, I would forget how I actually learned.”',
          'Daniel smiled as he traced the edge of the notebook. Back home, he had always treated mistakes like things to hide away, never realizing they could be the exact breadcrumbs leading forward.',
        ],
      },
    ],
  },
  {
    id: 'sample_reading_ahead',
    title: 'The Art of Leaping Ahead',
    author: 'YueDu Essays',
    level: 'B1–B2 · Essay',
    blurb:
      'A short, energizing essay on why real fluency grows when you stop translating every sentence and start recalling words inside living stories.',
    theme: 'theme-green',
    isSample: true,
    createdAt: 1700000002000,
    lastOpenedAt: 1700000002000,
    lastChapterIndex: 0,
    chapters: [
      {
        title: 'Why Context Beats Isolated Flashcards',
        paragraphs: [
          'When learners open their first real book in a foreign language, they often stumble over the very first page. Stopping every ten seconds to check a dictionary breaks your momentum and turns an exciting story into a slow chore.',
          'Yet the human brain is built for stories, not isolated lists. When you encounter a fresh phrase inside a vivid scene, your mind quietly links that expression to the character, the emotion, and the rhythm of the paragraph.',
          'The secret is to reduce friction without giving up active recall. Read forward with curiosity, look up a tough word in simple English so your thoughts stay inside the language, and mark the phrases you truly want to pick up.',
          'Days later, when you return to the same chapter and fill in the blanks you left behind, something remarkable happens. The meaning begins to sink in naturally, and before long you make sense of entire pages without reaching for a translation at all.',
        ],
      },
    ],
  },
  {
    id: 'sample_sherlock',
    title: 'A Scandal in Bohemia (Excerpt)',
    author: 'Arthur Conan Doyle',
    level: 'B2–C1 · Classic',
    blurb:
      'The iconic opening of Sherlock Holmes’s famous encounter with Irene Adler — crisp Victorian prose for stretching your reading range.',
    theme: 'theme-sunset',
    isSample: true,
    createdAt: 1700000001000,
    lastOpenedAt: 1700000001000,
    lastChapterIndex: 0,
    chapters: [
      {
        title: 'Part I: To Sherlock Holmes She Is Always the Woman',
        paragraphs: [
          'To Sherlock Holmes she is always the woman. I have seldom heard him mention her under any other name. In his eyes she eclipses and predominates the whole of her sex.',
          'It was not that he felt any emotion akin to love for Irene Adler. All emotions, and that one particularly, were abhorrent to his cold, precise, but admirably balanced mind.',
          'He was, I take it, the most perfect reasoning and observing machine that the world has seen, but as a lover he would have placed himself in a false position. He never spoke of the softer passions, save with a gibe and a sneer.',
          'They were admirable things for the observer — excellent for drawing the veil from men’s motives and actions. But for the trained reasoner to admit such intrusions into his own delicate and finely adjusted temperament was to introduce a distracting factor which might throw a doubt upon all his mental results.',
        ],
      },
    ],
  },
];

/**
 * Create 3 thoughtful starter clozes (2 words + 1 multi-word phrase) in Book 1
 * on first launch so testers can immediately experience active recall & Sentence Review.
 */
export function buildStarterClozes() {
  const book = SAMPLE_BOOKS[0];
  const chapterIndex = 0;
  const paras = book.chapters[chapterIndex].paragraphs;

  const targets = [
    { paragraphIndex: 1, phrase: 'reluctant' },
    { paragraphIndex: 2, phrase: 'linger' },
    { paragraphIndex: 3, phrase: 'give it up' },
  ];

  const now = Date.now();
  const clozes = [];

  targets.forEach((t, idx) => {
    const pText = paras[t.paragraphIndex];
    const start = pText.indexOf(t.phrase);
    if (start === -1) return;
    const end = start + t.phrase.length;
    const ctx = extractSentenceContext(pText, start, end);
    clozes.push({
      id: `starter_cloze_${idx + 1}`,
      bookId: book.id,
      chapterIndex,
      paragraphIndex: t.paragraphIndex,
      start,
      end,
      text: t.phrase,
      sentenceText: ctx.sentenceText,
      sentenceStart: ctx.sentenceStart,
      sentenceEnd: ctx.sentenceEnd,
      createdAt: now - (3 - idx) * 1000,
      correctCount: 0,
      wrongCount: 0,
      lastResult: null,
      history: [],
    });
  });

  return clozes;
}
