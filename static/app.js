const state = {
  words: [],
  idx: 0,
  wpm: 360,
  timer: null,
  playing: false,
  source: "",
  loadingBook: false,
};

const els = {
  textInput: document.getElementById("textInput"),
  loadTextBtn: document.getElementById("loadTextBtn"),
  bookQuery: document.getElementById("bookQuery"),
  searchBookBtn: document.getElementById("searchBookBtn"),
  bookResults: document.getElementById("bookResults"),
  flashWord: document.getElementById("flashWord"),
  sourceLabel: document.getElementById("sourceLabel"),
  statusLabel: document.getElementById("statusLabel"),
  playPauseBtn: document.getElementById("playPauseBtn"),
  restartBtn: document.getElementById("restartBtn"),
  backBtn: document.getElementById("backBtn"),
  forwardBtn: document.getElementById("forwardBtn"),
  wpmSlider: document.getElementById("wpmSlider"),
  wpmValue: document.getElementById("wpmValue"),
  progressBar: document.getElementById("progressBar"),
  wordCountStat: document.getElementById("wordCountStat"),
  timeStat: document.getElementById("timeStat"),
  fullscreenBtn: document.getElementById("fullscreenBtn"),
};

function setStatus(message, isError = false) {
  els.statusLabel.textContent = message;
  els.statusLabel.style.color = isError ? "var(--danger)" : "var(--muted)";
}

function tokenize(text) {
  return text
    .replace(/\r/g, " ")
    .replace(/\n+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

function pivotWord(word) {
  if (!word) return "Ready";
  const clean = word.trim();
  const p = Math.min(Math.floor(clean.length * 0.38), clean.length - 1);
  const head = clean.slice(0, p);
  const pivot = clean[p] || "";
  const tail = clean.slice(p + 1);
  return `${escapeHtml(head)}<span class="pivot">${escapeHtml(pivot)}</span>${escapeHtml(tail)}`;
}

function escapeHtml(str) {
  return str
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function updateReadout() {
  const total = state.words.length;
  const clampedIdx = Math.min(state.idx, Math.max(total - 1, 0));
  const currentWord = total > 0 ? state.words[clampedIdx] : "Ready";

  els.flashWord.innerHTML = pivotWord(currentWord);
  els.wordCountStat.textContent = `${total === 0 ? 0 : clampedIdx + 1} / ${total} words`;
  const progress = total > 0 ? ((clampedIdx + 1) / total) * 100 : 0;
  els.progressBar.style.width = `${Math.min(100, progress)}%`;

  const remainingWords = Math.max(total - (clampedIdx + 1), 0);
  const sec = Math.round((remainingWords / Math.max(state.wpm, 1)) * 60);
  const mins = Math.floor(sec / 60);
  const secs = sec % 60;
  els.timeStat.textContent = `Estimated remaining: ${mins}m ${secs}s`;

  els.playPauseBtn.disabled = total === 0;
  els.restartBtn.disabled = total === 0;
  els.backBtn.disabled = total === 0;
  els.forwardBtn.disabled = total === 0;
}

function stopPlayback() {
  if (state.timer) {
    clearTimeout(state.timer);
    state.timer = null;
  }
  state.playing = false;
  els.playPauseBtn.textContent = "Play";
}

function tick() {
  if (!state.playing) return;
  if (state.words.length === 0) {
    stopPlayback();
    return;
  }

  if (state.idx >= state.words.length - 1) {
    state.idx = state.words.length - 1;
    updateReadout();
    stopPlayback();
    setStatus("Reached the end.");
    return;
  }

  state.idx += 1;
  updateReadout();
  state.timer = setTimeout(tick, 60000 / state.wpm);
}

function startPlayback() {
  if (state.words.length === 0) return;
  state.playing = true;
  els.playPauseBtn.textContent = "Pause";
  setStatus(`Playing at ${state.wpm} WPM`);
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(tick, 60000 / state.wpm);
}

function loadText(text, sourceLabel) {
  const words = tokenize(text);
  if (words.length < 2) {
    stopPlayback();
    state.words = [];
    state.idx = 0;
    state.source = "";
    els.sourceLabel.textContent = "No text loaded yet.";
    updateReadout();
    setStatus("Please provide more text.", true);
    return;
  }

  stopPlayback();
  state.words = words;
  state.idx = 0;
  state.source = sourceLabel;
  els.sourceLabel.textContent = sourceLabel;
  updateReadout();
  setStatus(`Loaded ${words.length.toLocaleString()} words.`);
}

async function searchBooks() {
  const query = els.bookQuery.value.trim();
  if (query.length < 2) {
    setStatus("Type at least 2 characters to search books.", true);
    return;
  }

  els.searchBookBtn.disabled = true;
  els.bookResults.innerHTML = "<p>Searching...</p>";
  setStatus(`Searching for \"${query}\"...`);

  try {
    const res = await fetch(`/api/search?query=${encodeURIComponent(query)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Search failed");

    if (!data.results || data.results.length === 0) {
      els.bookResults.innerHTML = "<p>No books found.</p>";
      setStatus("No results.");
      return;
    }

    els.bookResults.innerHTML = "";
    data.results.forEach((book) => {
      const item = document.createElement("div");
      item.className = "result-item";

      const safeTitle = escapeHtml(book.title || "Untitled");
      const safeAuthors = escapeHtml((book.authors || []).join(", ") || "Unknown author");
      const availability = book.has_plain_text ? "Text available" : "No plain text";

      item.innerHTML = `
        <h3>${safeTitle}</h3>
        <p>${safeAuthors}</p>
        <p>Downloads: ${(book.download_count || 0).toLocaleString()} | ${availability}</p>
        <button class="secondary-btn" type="button" ${book.has_plain_text ? "" : "disabled"}>Load This Book</button>
      `;

      const btn = item.querySelector("button");
      btn.addEventListener("click", () => loadBookById(book.id, book.title));
      els.bookResults.appendChild(item);
    });

    setStatus(`Found ${data.results.length} books.`);
  } catch (err) {
    els.bookResults.innerHTML = "<p>Search failed.</p>";
    setStatus(String(err.message || err), true);
  } finally {
    els.searchBookBtn.disabled = false;
  }
}

async function loadBookById(bookId, titleHint = "Book") {
  if (!bookId || state.loadingBook) return;
  state.loadingBook = true;
  setStatus(`Loading ${titleHint}...`);

  try {
    const res = await fetch(`/api/book?id=${encodeURIComponent(String(bookId))}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Book loading failed");

    els.textInput.value = data.text;
    const author = (data.authors || []).join(", ") || "Unknown";
    loadText(data.text, `${data.title} - ${author}`);
  } catch (err) {
    setStatus(String(err.message || err), true);
  } finally {
    state.loadingBook = false;
  }
}

els.loadTextBtn.addEventListener("click", () => {
  loadText(els.textInput.value, "Pasted text");
});

els.searchBookBtn.addEventListener("click", searchBooks);
els.bookQuery.addEventListener("keydown", (e) => {
  if (e.key === "Enter") searchBooks();
});

els.playPauseBtn.addEventListener("click", () => {
  if (state.playing) {
    stopPlayback();
    setStatus("Paused");
  } else {
    startPlayback();
  }
});

els.restartBtn.addEventListener("click", () => {
  stopPlayback();
  state.idx = 0;
  updateReadout();
  setStatus("Restarted");
});

els.backBtn.addEventListener("click", () => {
  stopPlayback();
  if (state.words.length === 0) return;
  state.idx = Math.max(0, state.idx - 1);
  updateReadout();
  setStatus("Moved back one word");
});

els.forwardBtn.addEventListener("click", () => {
  stopPlayback();
  if (state.words.length === 0) return;
  state.idx = Math.min(state.words.length - 1, state.idx + 1);
  updateReadout();
  setStatus("Moved forward one word");
});

els.wpmSlider.addEventListener("input", () => {
  state.wpm = Number(els.wpmSlider.value);
  els.wpmValue.textContent = `${state.wpm} WPM`;
  updateReadout();
  if (state.playing) {
    clearTimeout(state.timer);
    state.timer = setTimeout(tick, 60000 / state.wpm);
    setStatus(`Playing at ${state.wpm} WPM`);
  }
});

els.fullscreenBtn.addEventListener("click", async () => {
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
      els.fullscreenBtn.textContent = "Exit Focus";
    } else {
      await document.exitFullscreen();
      els.fullscreenBtn.textContent = "Focus Mode";
    }
  } catch {
    setStatus("Fullscreen not supported in this browser.", true);
  }
});

document.addEventListener("keydown", (e) => {
  if (["INPUT", "TEXTAREA"].includes(document.activeElement?.tagName)) return;

  if (e.code === "Space") {
    e.preventDefault();
    els.playPauseBtn.click();
  } else if (e.code === "ArrowLeft") {
    e.preventDefault();
    els.backBtn.click();
  } else if (e.code === "ArrowRight") {
    e.preventDefault();
    els.forwardBtn.click();
  }
});

updateReadout();
els.wpmValue.textContent = `${state.wpm} WPM`;
setStatus("Ready");
