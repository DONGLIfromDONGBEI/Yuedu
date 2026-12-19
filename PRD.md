# 跃读 (YueDu) — v1 Product Specification

## 1. Vision & Audience
- **Product Name:** 跃读 (YueDu) — "Leap Reading"
- **Target Users:** Chinese speakers reading English books who want to actively retain vocabulary and expressions *inside* the real context of the book.
- **v1 Goal:** A fast, shareable web prototype (mobile + desktop responsive) with **no login required** — testers open a link, start reading immediately, and all books, clozes, and answer records persist locally in the browser (`IndexedDB` / `localStorage`).

## 2. Visual Direction
- **Vibe:** Passionate, welcoming, and energizing — yet calm and uncluttered for sustained reading.
- **Palette:** Warm **orange & green** identity over soft, breathable paper tones:
  - Canvas: Warm cream/alabaster (`#FFFBF5`) with crisp elevated white cards (`#FFFFFF`) and generous line spacing.
  - Brand Accent: Energetic sunset/terracotta orange (`#EA580C` / `#F97316`) for primary CTAs, active selection, and warmth.
  - Mastery Colors (Cloze Highlights):
    - **Gray (Unattempted):** Soft warm gray pill (`#E7E5E4` / `#D6D3D1`)
    - **Yellow (Wrong / Needs Review):** Warm amber-yellow (`#FEF08A` bg, `#A16207` text/border)
    - **Tier-1 Light Green (1–2× correct):** Fresh soft green (`#BBF7D0` bg, `#15803D` text/border)
    - **Tier-2 Deep Green (3+× correct):** Rich botanical green (`#22C55E` / `#16A34A` bg, `#FFFFFF` text)

## 3. Content & Library
- **Pre-loaded Sample Chapters:** 2–3 engaging, well-chosen public-domain / original English sample chapters so testers experience 跃读 in under 5 seconds.
- **File Uploads:** Upload `.epub` and `.txt` files directly in the browser (parsed client-side and stored in IndexedDB so books stay available across reloads).

## 4. Core Reading & Cloze Mechanics

### 4.1 Word & Phrase Selection
- **Interaction:** Long-press / tap a word (mobile) or click/drag-select a word or multi-word phrase (desktop).
- **Floating Action Bar (2 Primary Options):**
  1. **Look up (查释义)**
  2. **Cloze (挖空)**

### 4.2 Immersion-First Lookup
- Displays a **simple, plain, everyday English explanation** first (plus part of speech / phonetic / brief usage note when available).
- **Chinese meaning is hidden** behind an interactive reveal control (`Tap to show Chinese / 点击查看中文`) to encourage English-first comprehension while keeping a stress-free fallback.
- Includes a quick **Cloze this** button inside the lookup panel so learners can blank out a word immediately after looking it up.
- **Lookup Layers for v1:**
  - Curated rich plain-English + hidden-Chinese glossary for sample chapters (works offline/instantly).
  - Live free English dictionary + Chinese fallback for uploaded books.
  - Optional AI contextual explanation (e.g., Gemini API key in Settings) for idiomatic multi-word phrases and sentence-specific nuance.

### 4.3 Immediate Cloze Masking
- Choosing **Cloze** immediately masks that word or phrase into an inline **gray** blank pill in the text.
- Tapping any blank opens the **Bottom Answer Drawer** anchored to the bottom of the screen while keeping the active blank scrolled clearly into view above it.

### 4.4 Bottom Answer Drawer (Two Input Modes)
Users can toggle effortlessly between two answering modes:
1. **Type Mode:**
   - Text input box at the bottom of the screen (type letter-by-letter for a word, or word-by-word for a phrase).
2. **Tile Scramble Mode ("Typing without typing"):**
   - **Single word:** Breaks the target word into scrambled letter tiles (e.g., `book` → `B`, `K`, `O`, `O`). Tap tiles in order to fill the slots; tap a placed tile to remove it.
   - **Multi-word phrase:** Breaks the target phrase into scrambled word tiles (e.g., `give it up` → `up`, `give`, `it`).

### 4.5 Progressive Hint Button
- Positioned on the right side of the answer input area in both modes.
- **Single word:** Each tap reveals/locks the next letter (`1st tap → B`, `2nd tap → O`, ...).
- **Multi-word phrase:** Each tap reveals/locks the next word.
- **Scoring rule:** Partial hints (e.g., 1–2 letters/words without revealing the whole answer) still allow a **green** pass upon clicking **Check**. Revealing the **entire answer** via Hint automatically marks the attempt **wrong (yellow)**.

### 4.6 Three Action Buttons + Continue Flow
Bottom action bar inside the answer drawer:
- **Left — `I don't know`:** Immediately reveals the answer in the text and marks it **wrong (yellow)**.
- **Middle — `I already know`:** Immediately reveals the answer (no typing/tapping required) and counts as a **correct answer** (`correctCount += 1`), coloring it **Tier-1 Light Green** (1–2×) or **Tier-2 Deep Green** (3+×).
- **Right — `Check`:** Evaluates the user's input:
  - **Correct:** Reveals the answer in the text, increments `correctCount`, and turns it **Tier-1 Light Green** (1–2×) or **Tier-2 Deep Green** (3+×).
  - **Wrong:** Shows the correct answer and turns the highlight **Yellow**.

**Post-Submission (`Continue`):**
- After any of the three actions, the action bar transitions to a prominent **`Continue`** button.
- Clicking **`Continue`** smoothly advances focus and scrolls directly to the **next blank** in the chapter (or finishes the chapter review if it was the last blank).

### 4.7 Session & Reread Lifecycle
- During an active reading session, answered blanks stay **visible in their status color** (yellow, light green, or deep green) so the learner can read smoothly.
- When the user returns to reread the book later (or taps **"Reread / Re-blank"** in the reader toolbar), all clozed items mask back into blanks while retaining their mastery color indicator and full attempt history.

## 5. Sentence-by-Sentence Review Mode
- Dedicated **Review** view showing *only* the sentences that contain clozed blanks (per book or across the library).
- Uses the exact same **Bottom Answer Drawer** (Type / Tile Scramble, Hint, `I don't know` / `I already know` / `Check` → `Continue`) and updates the exact same persistent mastery records.
- Includes quick status filters: **All**, **Needs Practice (Gray + Yellow)**, and **Mastered (Green)**.
