from __future__ import annotations

import asyncio
import base64
import hmac
import os
from aiohttp import ClientSession, WSMsgType, web

UPSTREAM = os.environ.get("NASH_COMFY_UPSTREAM", "http://127.0.0.1:8188").rstrip("/")
BEARER_TOKEN = os.environ.get("NASH_COMFY_TOKEN", "")
BASIC_USER = os.environ.get("NASH_COMFY_BASIC_USER", "")
BASIC_PASSWORD = os.environ.get("NASH_COMFY_BASIC_PASSWORD", "")
HOP_HEADERS = {
    "connection", "keep-alive", "proxy-authenticate", "proxy-authorization",
    "te", "trailers", "transfer-encoding", "upgrade", "host", "authorization",
    "sec-websocket-key", "sec-websocket-version", "sec-websocket-extensions", "sec-websocket-protocol",
}

if len(BEARER_TOKEN) < 32 or not BASIC_USER or len(BASIC_PASSWORD) < 16:
    raise SystemExit("Configure NASH_COMFY_TOKEN, NASH_COMFY_BASIC_USER e NASH_COMFY_BASIC_PASSWORD.")

def same_public_origin(request: web.Request) -> bool:
    origin = request.headers.get("Origin", "")
    host = request.headers.get("X-Forwarded-Host") or request.headers.get("Host", "")
    proto = request.headers.get("X-Forwarded-Proto", "https")
    expected = f"{proto}://{host}"
    return bool(origin and host and hmac.compare_digest(origin.rstrip("/"), expected.rstrip("/")))

def authorized(request: web.Request) -> bool:
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return hmac.compare_digest(header[7:], BEARER_TOKEN)
    if header.startswith("Basic "):
        try:
            decoded = base64.b64decode(header[6:], validate=True).decode("utf-8")
            username, separator, password = decoded.partition(":")
            return bool(separator) and hmac.compare_digest(username, BASIC_USER) and hmac.compare_digest(password, BASIC_PASSWORD)
        except Exception:
            return False
    return False

async def proxy(request: web.Request) -> web.StreamResponse:
    auth_header = request.headers.get("Authorization", "")
    bearer_ok = auth_header.startswith("Bearer ") and hmac.compare_digest(auth_header[7:], BEARER_TOKEN)
    if not authorized(request):
        return web.Response(
            status=401,
            text="Autenticação necessária.",
            headers={"WWW-Authenticate": 'Basic realm="NASH ComfyUI", charset="UTF-8"', "Cache-Control": "no-store"},
        )

    if not bearer_ok and (request.method not in {"GET", "HEAD", "OPTIONS"} or request.headers.get("Upgrade", "").lower() == "websocket") and not same_public_origin(request):
        return web.Response(status=403, text="Origem não autorizada.", headers={"Cache-Control": "no-store"})

    if request.path == "/nash-gateway/health":
        return web.json_response({"status": "online", "service": "nash-comfyui-gateway"}, headers={"Cache-Control": "no-store"})

    target = UPSTREAM + request.rel_url.path_qs
    headers = {key: value for key, value in request.headers.items() if key.lower() not in HOP_HEADERS}
    headers["Origin"] = UPSTREAM  # The authenticated gateway is the browser-facing origin boundary.

    if request.headers.get("Upgrade", "").lower() == "websocket":
        client_ws = web.WebSocketResponse(heartbeat=30, autoping=True)
        await client_ws.prepare(request)
        session: ClientSession = request.app["session"]
        try:
            async with session.ws_connect(target, headers=headers, heartbeat=30, autoping=True) as upstream_ws:
                async def client_to_upstream():
                    async for message in client_ws:
                        if message.type == WSMsgType.TEXT:
                            await upstream_ws.send_str(message.data)
                        elif message.type == WSMsgType.BINARY:
                            await upstream_ws.send_bytes(message.data)
                        elif message.type == WSMsgType.ERROR:
                            break
                        elif message.type in (WSMsgType.CLOSE, WSMsgType.CLOSED):
                            break

                async def upstream_to_client():
                    async for message in upstream_ws:
                        if message.type == WSMsgType.TEXT:
                            await client_ws.send_str(message.data)
                        elif message.type == WSMsgType.BINARY:
                            await client_ws.send_bytes(message.data)
                        elif message.type == WSMsgType.ERROR:
                            break
                        elif message.type in (WSMsgType.CLOSE, WSMsgType.CLOSED):
                            break

                tasks = [asyncio.create_task(client_to_upstream()), asyncio.create_task(upstream_to_client())]
                done, pending = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
                for task in pending:
                    task.cancel()
                await asyncio.gather(*done, *pending, return_exceptions=True)
        except Exception:
            await client_ws.close(code=1011, message=b"Upstream WebSocket unavailable")
        return client_ws

    body = await request.read() if request.method not in {"GET", "HEAD"} else None
    session: ClientSession = request.app["session"]
    try:
        async with session.request(
            request.method,
            target,
            headers=headers,
            data=body,
            allow_redirects=False,
        ) as upstream:
            response_body = await upstream.read()
            response_headers = {
                key: value for key, value in upstream.headers.items()
                if key.lower() not in HOP_HEADERS and key.lower() not in {"content-length", "content-encoding"}
            }
            response_headers["Cache-Control"] = "no-store"
            return web.Response(body=response_body, status=upstream.status, headers=response_headers)
    except Exception:
        return web.json_response({"error": "ComfyUI local indisponível."}, status=502, headers={"Cache-Control": "no-store"})

async def on_startup(app: web.Application):
    app["session"] = ClientSession(timeout=None)

async def on_cleanup(app: web.Application):
    await app["session"].close()

app = web.Application(client_max_size=100 * 1024 * 1024)
app.on_startup.append(on_startup)
app.on_cleanup.append(on_cleanup)
app.router.add_route("*", "/", proxy)
app.router.add_route("*", "/{tail:.*}", proxy)

if __name__ == "__main__":
    web.run_app(app, host=os.environ.get("NASH_COMFY_GATEWAY_HOST", "127.0.0.1"), port=int(os.environ.get("NASH_COMFY_GATEWAY_PORT", "8190")) )
