#!/usr/bin/env python3
"""Gateway com autenticacao Bearer na frente do ComfyUI local (NASH).

Copiado do notebook NASH_Colab.ipynb (celula 6) — mesmo padrao ja testado no
Colab. O ComfyUI nao tem senha: o Worker NASH exige COMFYUI_BASE_URL (https)
e COMFYUI_API_TOKEN (Bearer). Este gateway valida o Bearer e so encaminha
quatro rotas para o ComfyUI local:

  GET  /system_stats
  GET  /history/<prompt_id>
  GET  /view?filename=...&subfolder=...&type=output|temp
  POST /prompt

Nada mais passa. O token vem da variavel de ambiente
NASH_COMFY_GATEWAY_TOKEN (minimo 24 caracteres) e e gerado uma unica vez
pelo setup do Codespace (scripts/setup-codespace-comfyui.sh) — nunca fica
fixo neste arquivo. O ComfyUI local fica em COMFYUI_LOCAL_URL
(padrao http://127.0.0.1:8188).

Uso: NASH_COMFY_GATEWAY_TOKEN=<token> python3 nash-comfyui-auth-gateway.py
Escuta em 127.0.0.1:8000 (o Codespaces encaminha a porta; so o gateway e
exposto como publico — a porta 8188 do ComfyUI fica privada).
"""
import hmac, json, os, re
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.error import HTTPError, URLError
from urllib.parse import parse_qs, urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

UPSTREAM = os.environ.get("COMFYUI_LOCAL_URL", "http://127.0.0.1:8188").rstrip("/")
TOKEN = os.environ.get("NASH_COMFY_GATEWAY_TOKEN", "")
MAX_REQUEST = 50_000
MAX_RESPONSE = 60_000_000
PROMPT_ID = re.compile(r"^[a-f0-9-]{16,80}$", re.I)
SAFE_NAME = re.compile(r"^[A-Za-z0-9._-]{1,240}$")
SAFE_PART = re.compile(r"^[A-Za-z0-9._-]{1,80}$")

class RejectRedirects(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None

OPENER = build_opener(RejectRedirects)

class Handler(BaseHTTPRequestHandler):
    server_version = "NASH-Comfy-Gateway/1.0"
    def log_message(self, fmt, *args):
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
        return bool(TOKEN) and hmac.compare_digest(self.headers.get("Authorization", ""), "Bearer " + TOKEN)
    def _upstream(self, method, path, body=None):
        req = Request(UPSTREAM + path, data=body, method=method,
                      headers={"content-type": "application/json"} if body else {})
        try:
            with OPENER.open(req, timeout=90) as resp:
                payload = resp.read(MAX_RESPONSE + 1)
                if len(payload) > MAX_RESPONSE:
                    return 502, b'{"error":"ComfyUI response exceeds 60 MB"}', "application/json"
                return resp.status, payload, resp.headers.get("Content-Type", "application/octet-stream")
        except HTTPError as e:
            if 300 <= e.code < 400:
                return 502, b'{"error":"ComfyUI upstream redirect blocked"}', "application/json"
            return e.code, e.read(1_000_000), e.headers.get("Content-Type", "application/json")
        except (URLError, TimeoutError, OSError):
            return 502, b'{"error":"Local ComfyUI server is unavailable"}', "application/json"
    def do_GET(self):
        if not self._authorized():
            return self._send(401, '{"error":"Unauthorized"}')
        parsed = urlsplit(self.path)
        if parsed.path == "/system_stats":
            route = "/system_stats"
        elif parsed.path.startswith("/history/"):
            pid = parsed.path.rsplit("/", 1)[-1]
            if not PROMPT_ID.fullmatch(pid):
                return self._send(400, '{"error":"Invalid prompt id"}')
            route = "/history/" + pid
        elif parsed.path == "/view":
            q = parse_qs(parsed.query, keep_blank_values=True)
            filename = q.get("filename", [""])[0]
            subfolder = q.get("subfolder", [""])[0]
            kind = q.get("type", ["output"])[0]
            if not SAFE_NAME.fullmatch(filename) or filename in (".", ".."):
                return self._send(400, '{"error":"Invalid filename"}')
            if kind not in ("output", "temp"):
                return self._send(400, '{"error":"Invalid output type"}')
            if subfolder and not all(SAFE_PART.fullmatch(p) and p not in (".", "..") for p in subfolder.split("/")):
                return self._send(400, '{"error":"Invalid subfolder"}')
            route = "/view?" + urlencode({"filename": filename, "subfolder": subfolder, "type": kind})
        else:
            return self._send(404, '{"error":"Route not allowed"}')
        status, body, ctype = self._upstream("GET", route)
        self._send(status, body, ctype)
    def do_POST(self):
        if not self._authorized():
            return self._send(401, '{"error":"Unauthorized"}')
        if urlsplit(self.path).path != "/prompt":
            return self._send(404, '{"error":"Route not allowed"}')
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            return self._send(400, '{"error":"Invalid Content-Length"}')
        if length <= 0 or length > MAX_REQUEST:
            return self._send(413, '{"error":"Request too large"}')
        body = self.rfile.read(length)
        try:
            payload = json.loads(body)
        except (ValueError, UnicodeDecodeError):
            return self._send(400, '{"error":"Invalid JSON"}')
        if not isinstance(payload, dict) or not isinstance(payload.get("prompt"), dict):
            return self._send(400, '{"error":"Expected ComfyUI prompt workflow"}')
        status, result, ctype = self._upstream("POST", "/prompt", body)
        self._send(status, result, ctype)

if __name__ == "__main__":
    if len(TOKEN) < 24:
        raise SystemExit("NASH_COMFY_GATEWAY_TOKEN must contain at least 24 characters")
    print("NASH ComfyUI gateway listening on 127.0.0.1:8000")
    ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()
