import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from scripts import comfyui_auth_gateway as gateway


class RedirectTargetHandler(BaseHTTPRequestHandler):
    hits = 0

    def do_GET(self):
        type(self).hits += 1
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"should not be reached")

    def log_message(self, *_args):
        pass


class RedirectSourceHandler(BaseHTTPRequestHandler):
    target = ""

    def do_GET(self):
        self.send_response(302)
        self.send_header("Location", self.target)
        self.end_headers()

    def log_message(self, *_args):
        pass


class GatewayRedirectTests(unittest.TestCase):
    def test_upstream_redirect_is_blocked_without_following_target(self):
        target = ThreadingHTTPServer(("127.0.0.1", 0), RedirectTargetHandler)
        source = ThreadingHTTPServer(("127.0.0.1", 0), RedirectSourceHandler)
        target_thread = threading.Thread(target=target.serve_forever, daemon=True)
        source_thread = threading.Thread(target=source.serve_forever, daemon=True)
        target_thread.start()
        source_thread.start()
        old_upstream = gateway.UPSTREAM
        old_hits = RedirectTargetHandler.hits
        try:
            RedirectSourceHandler.target = f"http://127.0.0.1:{target.server_port}/private"
            gateway.UPSTREAM = f"http://127.0.0.1:{source.server_port}"
            handler = object.__new__(gateway.Handler)
            status, body, content_type = handler._upstream("GET", "/system_stats")
            self.assertEqual(status, 502)
            self.assertIn(b"redirect blocked", body)
            self.assertEqual(content_type, "application/json")
            self.assertEqual(RedirectTargetHandler.hits, old_hits)
        finally:
            gateway.UPSTREAM = old_upstream
            source.shutdown()
            target.shutdown()
            source.server_close()
            target.server_close()


if __name__ == "__main__":
    unittest.main()
