from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from functools import partial
import webbrowser, threading

root = Path(__file__).resolve().parent
url = "http://127.0.0.1:8765/"
server = ThreadingHTTPServer(("127.0.0.1", 8765), partial(SimpleHTTPRequestHandler, directory=str(root)))
print("OfficeFlow is running at", url)
print("Keep this window open. Press Ctrl+C to stop.")
threading.Timer(0.5, lambda: webbrowser.open(url)).start()
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
finally:
    server.server_close()
