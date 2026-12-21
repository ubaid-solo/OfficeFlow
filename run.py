#!/usr/bin/env python3
"""Start OfficeFlow on localhost using only Python's standard library."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
import threading
import webbrowser

HOST = "127.0.0.1"
PORT = 8765
ROOT = Path(__file__).resolve().parent

class QuietHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)
    def log_message(self, fmt, *args):
        # Keep the launcher window tidy while still showing errors.
        if args and str(args[1]).startswith("4"):
            super().log_message(fmt, *args)

if __name__ == "__main__":
    try:
        server = ThreadingHTTPServer((HOST, PORT), QuietHandler)
    except OSError as exc:
        print(f"Could not start OfficeFlow at http://{HOST}:{PORT}: {exc}")
        print("The port may already be in use. Close the other app and try again.")
        input("Press Enter to close...")
        raise SystemExit(1)
    url = f"http://{HOST}:{PORT}/"
    print("OfficeFlow is running locally.")
    print(f"Open this address in your browser: {url}")
    print("Keep this window open while you use OfficeFlow.")
    print("Press Ctrl+C in this window to stop the local server.")
    threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nOfficeFlow server stopped.")
    finally:
        server.server_close()
