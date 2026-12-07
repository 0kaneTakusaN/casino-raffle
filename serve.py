"""ローカル確認用のサーバー（キャッシュ無効）。

使い方:  python serve.py   →  http://localhost:8000/
"""
import http.server
import os

PORT = 8000


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    print(f"http://localhost:{PORT}/  （止めるときは Ctrl+C）")
    http.server.ThreadingHTTPServer(("", PORT), NoCacheHandler).serve_forever()
