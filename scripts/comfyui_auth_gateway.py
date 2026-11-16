#!/usr/bin/env python3
"""Minimal bearer-authenticated HTTP gateway for a local ComfyUI API."""
import hmac
import json
import os
import re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

UPSTREAM = os.environ.get("COMFYUI_LOCAL_URL", "http://127.0.0.1:8188").rstrip("/")
TOKEN = os.environ.get("NASH_COMFY_GATEWAY_TOKEN", "")
MAX_REQUEST = 50_000
MAX_UPLOAD = 20_000_000
MAX_RESPONSE = 60_000_000
PROMPT_ID = re.compile(r"^[a-f0-9-]{16,80}$", re.I)
SAFE_NAME = re.compile(r"^[A-Za-z0-9._-]{1,240}$")
SAFE_PART = re.compile(r"^[A-Za-z0-9._-]{1,80}$")


class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


UPSTREAM_OPENER = build_opener(RejectRedirects)


class Handler(BaseHTTPRequestHandler):
    server_version = "NASH-Comfy-Gateway/1.0"

    def log_message(self, fmt, *args):
        # Never log authorization headers or request bodies.
        print("NASH-GATEWAY", self.client_address[0], fmt % args)

    def _send(self, status, body, content_type="application/json"):
        if isinstance(body, str):
            body = body.encode("utf-8")
        self.send_response(status)
        self.send_header("content-type", content_type)
        self.send_header("content-length", str(len(body)))
        self.send_header("cache-control", "no-store")
        self.send_header("x-content-type-options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self):
        supplied = self.headers.get("Authorization", "")
        expected = "Bearer " + TOKEN
        return bool(TOKEN) and hmac.compare_digest(supplied, expected)

    def _upstream(self, method, path, body=None, headers=None):
        request_headers = dict(headers or {})
        if body and not request_headers:
            request_headers["content-type"] = "application/json"
        request = Request(UPSTREAM + path, data=body, method=method, headers=request_headers)
        try:
            with UPSTREAM_OPENER.open(request, timeout=90) as response:
                payload = response.read(MAX_RESPONSE + 1)
                if len(payload) > MAX_RESPONSE:
                    return 502, b'{"error":"ComfyUI response exceeds 60 MB"}', "application/json"
                return response.status, payload, response.headers.get("Content-Type", "application/octet-stream")
        except HTTPError as error:
            if 300 <= error.code < 400:
                return 502, b'{"error":"ComfyUI upstream redirect blocked"}', "application/json"
            payload = error.read(1_000_000)
            return error.code, payload, error.headers.get("Content-Type", "application/json")
        except (URLError, TimeoutError, OSError):
            return 502, b'{"error":"Local ComfyUI server is unavailable"}', "application/json"

    def do_GET(self):
        if not self._authorized():
            return self._send(401, '{"error":"Unauthorized"}')
        parsed = urlsplit(self.path)
        if parsed.path == "/system_stats":
            route = "/system_stats"
        elif parsed.path.startswith("/history/"):
            prompt_id = parsed.path.rsplit("/", 1)[-1]
            if not PROMPT_ID.fullmatch(prompt_id):
                return self._send(400, '{"error":"Invalid prompt id"}')
            route = "/history/" + prompt_id
        elif parsed.path == "/view":
            query = parse_qs(parsed.query, keep_blank_values=True)
            filename = query.get("filename", [""])[0]
            subfolder = query.get("subfolder", [""])[0]
            kind = query.get("type", ["output"])[0]
            if not SAFE_NAME.fullmatch(filename) or filename in (".", ".."):
                return self._send(400, '{"error":"Invalid filename"}')
            if kind not in ("output", "temp"):
                return self._send(400, '{"error":"Invalid output type"}')
            if subfolder and not all(SAFE_PART.fullmatch(p) and p not in (".", "..") for p in subfolder.split("/")):
                return self._send(400, '{"error":"Invalid subfolder"}')
            route = "/view?" + urlencode({"filename": filename, "subfolder": subfolder, "type": kind})
        else:
            return self._send(404, '{"error":"Route not allowed"}')
        status, body, content_type = self._upstream("GET", route)
        self._send(status, body, content_type)

    def do_POST(self):
        if not self._authorized():
            return self._send(401, '{"error":"Unauthorized"}')
        route = urlsplit(self.path)
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send(400, '{"error":"Invalid content length"}')

        if route.path == "/prompt":
            if length <= 0 or length > MAX_REQUEST:
                return self._send(413, '{"error":"Request too large"}')
            body = self.rfile.read(length)
            try:
                payload = json.loads(body)
            except (ValueError, UnicodeDecodeError):
                return self._send(400, '{"error":"Invalid JSON"}')
            if not isinstance(payload, dict) or not isinstance(payload.get("prompt"), dict):
                return self._send(400, '{"error":"Expected ComfyUI prompt workflow"}')
            status, result, content_type = self._upstream("POST", "/prompt", body)
            return self._send(status, result, content_type)

        if route.path == "/upload/image":
            content_type = self.headers.get("Content-Type", "")
            if not content_type.lower().startswith("multipart/form-data;") or "boundary=" not in content_type.lower():
                return self._send(415, '{"error":"Expected multipart image upload"}')
            if length <= 0 or length > MAX_UPLOAD:
                return self._send(413, '{"error":"Image upload exceeds 20 MB limit"}')
            body = self.rfile.read(length)
            if b'name="image"' not in body or b'filename="' not in body:
                return self._send(400, '{"error":"Expected image multipart field"}')
            status, result, response_type = self._upstream(
                "POST", "/upload/image", body, {"content-type": content_type}
            )
            return self._send(status, result, response_type)

        return self._send(404, '{"error":"Route not allowed"}')


if __name__ == "__main__":
    if len(TOKEN) < 24:
        raise SystemExit("NASH_COMFY_GATEWAY_TOKEN must contain at least 24 characters")
    host = os.environ.get("GATEWAY_HOST", "127.0.0.1")
    port = int(os.environ.get("GATEWAY_PORT", "8000"))
    print(f"NASH ComfyUI gateway listening on {host}:{port}")
    ThreadingHTTPServer((host, port), Handler).serve_forever()
