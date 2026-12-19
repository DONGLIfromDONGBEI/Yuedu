# 跃读 (YueDu)

**跃读** (*跃* = leap, *读* = read) is an active-recall English book-reading web app for Chinese-speaking learners. Instead of ripping vocabulary out of books into disconnected flashcards, 跃读 lets you turn any book into a living fill-in-the-blank reading experience — with English-first explanations and sentence-by-sentence review.

## Core Loop
1. **Read** pre-loaded English sample chapters or upload your own **EPUB / TXT** books (no login required; all progress saved locally in the browser).
2. **Select / Long-press** any word or phrase for two instant actions:
   - **Look up** — plain, everyday English explanation first, with hidden tap-to-reveal Chinese meaning.
   - **Cloze (Blank out)** — immediately turns the word or phrase into an inline gray blank right inside the book.
3. **Recall in Context** — tap any blank to open the bottom answer drawer:
   - Switch between **Type mode** (letter-by-letter / word-by-word) and **Tile Scramble mode** (Duolingo-style scrambled letters or phrase words).
   - Use progressive **Hints** (1–2 partial hints still allow a green pass; full reveal marks yellow).
   - Submit via **I don't know** (yellow), **I already know** (counts as correct → green), or **Check**, then tap **Continue** to jump seamlessly to the next blank.
4. **Mastery Colors** — Gray (unattempted) → Yellow (wrong / revealed) → Light Green (1–2× correct) → Deep Green (3+× correct).
5. **Sentence Review** — drill only the sentences that contain blanks, without rereading the whole chapter.

## Project Docs
- [PRD.md](./PRD.md) — Detailed v1 product specification and UX rules.

## Local Preview
Run the built-in local server from this folder (works out of the box on macOS with zero installs):
```bash
/usr/bin/ruby serve.rb
```
Then open `http://127.0.0.1:8080` in your browser.

## Roadmap
- [x] Product discovery & v1 specification
- [x] Interactive web prototype (zero-build ES modules + IndexedDB + native EPUB/TXT parser)
- [x] Local testing, visual polish & mobile Safari / PWA support
- [x] Deploy live link on GitHub Pages
- [x] Supabase Cloud Sync (optional Email + Password sign-in, two-way Mac ↔ iPhone merge)
