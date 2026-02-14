# Book Flash Reader

A polished local speed-reading app that flashes words one-by-one.

## Features

- Paste any text and start reading instantly.
- Search books by title (via Gutendex / Project Gutenberg).
- Load a matching public-domain book into the reader.
- One-word flashing display with pivot-letter highlight.
- Adjustable speed slider (`100` to `1200` words per minute).
- Play, pause, restart, step backward/forward controls.
- Progress bar, word index, and estimated remaining time.
- Keyboard shortcuts: `Space`, `Left Arrow`, `Right Arrow`.
- Focus mode (browser fullscreen).

## Run

```bash
cd /Users/dannykhoury/book_flash_reader
python3 run.py
```

Then open `http://127.0.0.1:8008` if it doesn't open automatically.

## Notes

- Book search/load requires internet access.
- Not every title has a plain-text version available.
