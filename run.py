#!/usr/bin/env python3
from __future__ import annotations

import argparse
import json
import re
import ssl
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
INDEX_FILE = BASE_DIR / "templates" / "index.html"
USER_AGENT = "BookFlashReader/1.0 (+local-app)"


def urlopen_with_fallback(req: urllib.request.Request, timeout: int):
    try:
        return urllib.request.urlopen(req, timeout=timeout)
    except ssl.SSLCertVerificationError:
        insecure_ctx = ssl._create_unverified_context()
        return urllib.request.urlopen(req, timeout=timeout, context=insecure_ctx)
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, ssl.SSLCertVerificationError):
            insecure_ctx = ssl._create_unverified_context()
            return urllib.request.urlopen(req, timeout=timeout, context=insecure_ctx)
        raise
    except ssl.SSLError:
        insecure_ctx = ssl._create_unverified_context()
        return urllib.request.urlopen(req, timeout=timeout, context=insecure_ctx)


def fetch_json(url: str) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen_with_fallback(req, timeout=18) as resp:
        return json.loads(resp.read().decode("utf-8", errors="replace"))


def fetch_text(url: str) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urlopen_with_fallback(req, timeout=24) as resp:
        raw = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        try:
            return raw.decode(charset, errors="replace")
        except LookupError:
            return raw.decode("utf-8", errors="replace")


def choose_plain_text_url(formats: dict) -> str | None:
    preferred = [
        "text/plain; charset=utf-8",
        "text/plain; charset=us-ascii",
        "text/plain",
    ]
    for key in preferred:
        url = formats.get(key)
        if isinstance(url, str) and url.startswith("http") and not url.endswith(".zip"):
            return url
    for key, url in formats.items():
        if not isinstance(url, str):
            continue
        if key.startswith("text/plain") and url.startswith("http") and not url.endswith(".zip"):
            return url
    return None


def strip_gutenberg_boilerplate(text: str) -> str:
    start_markers = [
        r"\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG EBOOK.*?\*\*\*",
        r"\*\*\*\s*START OF PROJECT GUTENBERG EBOOK.*?\*\*\*",
    ]
    end_markers = [
        r"\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG EBOOK.*?\*\*\*",
        r"\*\*\*\s*END OF PROJECT GUTENBERG EBOOK.*?\*\*\*",
    ]

    start_idx = 0
    for marker in start_markers:
        match = re.search(marker, text, flags=re.IGNORECASE | re.DOTALL)
        if match:
            start_idx = max(start_idx, match.end())
            break

    end_idx = len(text)
    for marker in end_markers:
        match = re.search(marker, text, flags=re.IGNORECASE | re.DOTALL)
        if match:
            end_idx = min(end_idx, match.start())
            break

    cleaned = text[start_idx:end_idx]
    cleaned = re.sub(r"\r\n?", "\n", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


class AppHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/":
            return self.serve_file(INDEX_FILE, "text/html; charset=utf-8")

        if path.startswith("/static/"):
            rel = path.removeprefix("/static/")
            target = (STATIC_DIR / rel).resolve()
            if not str(target).startswith(str(STATIC_DIR.resolve())):
                return self.send_error(HTTPStatus.FORBIDDEN, "Forbidden")
            return self.serve_static(target)

        if path == "/api/search":
            return self.handle_search(parsed.query)

        if path == "/api/book":
            return self.handle_book(parsed.query)

        self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    def log_message(self, format: str, *args):
        # Keep terminal logs concise.
        print(f"[{self.log_date_time_string()}] {self.address_string()} {format % args}")

    def serve_file(self, file_path: Path, content_type: str):
        if not file_path.exists():
            return self.send_error(HTTPStatus.NOT_FOUND, "File not found")
        data = file_path.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def serve_static(self, file_path: Path):
        if not file_path.exists() or not file_path.is_file():
            return self.send_error(HTTPStatus.NOT_FOUND, "File not found")

        ext = file_path.suffix.lower()
        ctype = {
            ".css": "text/css; charset=utf-8",
            ".js": "application/javascript; charset=utf-8",
            ".json": "application/json; charset=utf-8",
            ".png": "image/png",
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".svg": "image/svg+xml",
            ".ico": "image/x-icon",
        }.get(ext, "application/octet-stream")

        return self.serve_file(file_path, ctype)

    def handle_search(self, query_string: str):
        params = urllib.parse.parse_qs(query_string)
        query = (params.get("query", [""])[0] or "").strip()
        if len(query) < 2:
            return self.send_json({"error": "Please enter at least 2 characters."}, status=400)

        encoded_q = urllib.parse.quote(query)
        url = f"https://gutendex.com/books?search={encoded_q}"

        try:
            payload = fetch_json(url)
            results = []
            for item in payload.get("results", [])[:12]:
                authors = [a.get("name", "Unknown") for a in item.get("authors", []) if isinstance(a, dict)]
                results.append(
                    {
                        "id": item.get("id"),
                        "title": item.get("title", "Untitled"),
                        "authors": authors,
                        "download_count": item.get("download_count", 0),
                        "has_plain_text": choose_plain_text_url(item.get("formats", {})) is not None,
                    }
                )
            return self.send_json({"results": results})
        except Exception as exc:
            return self.send_json({"error": f"Search failed: {exc}"}, status=502)

    def handle_book(self, query_string: str):
        params = urllib.parse.parse_qs(query_string)
        book_id = (params.get("id", [""])[0] or "").strip()
        if not book_id.isdigit():
            return self.send_json({"error": "Invalid book ID."}, status=400)

        info_url = f"https://gutendex.com/books?ids={book_id}"

        try:
            payload = fetch_json(info_url)
            results = payload.get("results", [])
            if not results:
                return self.send_json({"error": "Book not found."}, status=404)

            book = results[0]
            text_url = choose_plain_text_url(book.get("formats", {}))
            if not text_url:
                return self.send_json(
                    {"error": "No plain text format available for this title."},
                    status=422,
                )

            raw_text = fetch_text(text_url)
            cleaned_text = strip_gutenberg_boilerplate(raw_text)
            if not cleaned_text:
                return self.send_json({"error": "Fetched text is empty."}, status=422)

            return self.send_json(
                {
                    "id": book.get("id"),
                    "title": book.get("title", "Untitled"),
                    "authors": [a.get("name", "Unknown") for a in book.get("authors", []) if isinstance(a, dict)],
                    "text": cleaned_text,
                }
            )
        except Exception as exc:
            return self.send_json({"error": f"Loading book failed: {exc}"}, status=502)

    def send_json(self, payload: dict, status: int = 200):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def main():
    parser = argparse.ArgumentParser(description="Run Book Flash Reader")
    parser.add_argument("--host", default="127.0.0.1", help="Host to bind (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8008, help="Port to bind (default: 8008)")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not auto-open the app in a web browser",
    )
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), AppHandler)
    url = f"http://{args.host}:{args.port}"

    print(f"Book Flash Reader running at {url}")
    print("Press Ctrl+C to stop.")

    if not args.no_browser:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
