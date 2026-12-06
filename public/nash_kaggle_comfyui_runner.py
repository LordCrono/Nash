#!/usr/bin/env python3
"""NASH Kaggle ComfyUI runner template.

The Worker replaces the bootstrap placeholder with one short-lived,
server-generated bootstrap object before submitting this script to Kaggle.
The gateway bearer token is generated only inside the running kernel process.
Never print CONFIG: it contains the one-time registration nonce.
"""
from __future__ import annotations

import hashlib
import json
import os
import pathlib
import re
import secrets
import subprocess
import sys
import time
import threading
import urllib.request

import requests

CONFIG = json.loads(r'''__NASH_RUNNER_CONFIG_JSON__''')
ROOT = pathlib.Path("/kaggle/working")
COMFY = ROOT / "ComfyUI"
MODEL = COMFY / "models" / "checkpoints" / "DreamShaper8_LCM.safetensors"
MODEL_SIZE_BYTES = 2_133_804_992
MODEL_SHA256 = "a4f3e1526c5dc4fcbe342f5c410d83ae202c7a415fcefcbb92e0f93fcd0a87c3"


def model_is_valid() -> bool:
    if not MODEL.is_file() or MODEL.stat().st_size != MODEL_SIZE_BYTES:
        return False
    digest = hashlib.sha256()
    with MODEL.open("rb") as model_file:
        for chunk in iter(lambda: model_file.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest() == MODEL_SHA256
LOG = ROOT / "nash-comfyui.log"
TUNNEL_LOG = ROOT / "nash-cloudflared.log"
UPSTREAM = "http://127.0.0.1:8188"
GATEWAY_PORT = 8190
MAX_RUNTIME_SECONDS = 5 * 60 * 60


def run(command, **kwargs):
    subprocess.run(command, check=True, **kwargs)


def stop_process(process):
    if process is None or process.poll() is not None:
        return
    try:
        process.terminate()
    except ProcessLookupError:
        return
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        try:
            process.kill()
        except ProcessLookupError:
            pass
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            print("NASH runner: child process did not stop:", process.pid)


def wait_http(url: str, timeout: int = 240) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            response = requests.get(url, timeout=5)
            if response.ok:
                return
        except requests.RequestException:
            pass
        time.sleep(3)
    raise RuntimeError("ComfyUI did not become healthy before timeout")


def download_cloudflared() -> pathlib.Path:
    binary = ROOT / "cloudflared"
    if not binary.exists():
        url = "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64"
        urllib.request.urlretrieve(url, binary)
        binary.chmod(0o755)
    return binary


def start_gateway(token: str):
    import hmac
    from aiohttp import ClientSession, ClientTimeout, web

    async def proxy(request):
        supplied = request.headers.get("Authorization", "")
        if not hmac.compare_digest(supplied, "Bearer " + token):
            return web.Response(status=401, text="Unauthorized",
                                headers={"Cache-Control": "no-store"})
        if request.method == "GET" and request.path == "/nash-gateway/health":
            return web.json_response({"status": "online", "service": "nash-comfyui-gateway"})

        # Expose only the ComfyUI operations used by NASH. Do not turn the
        # authenticated tunnel into a general-purpose ComfyUI admin proxy.
        method = request.method
        path = request.path
        query = ""
        if method == "GET" and path == "/system_stats":
            pass
        elif method == "GET" and re.fullmatch(r"/history/[a-f0-9-]{16,80}", path, re.I):
            pass
        elif method == "GET" and path == "/view":
            filename_values = request.query.getall("filename", [])
            subfolder_values = request.query.getall("subfolder", [])
            type_values = request.query.getall("type", [])
            filename = filename_values[0] if len(filename_values) == 1 else ""
            subfolder = subfolder_values[0] if len(subfolder_values) <= 1 else "!"
            file_type = type_values[0] if len(type_values) <= 1 else "!"
            if (not re.fullmatch(r"[A-Za-z0-9._-]{1,240}", filename) or filename in {".", ".."} or
                    file_type not in {"output", "temp"} or len(subfolder) > 240 or
                    (subfolder and any(not re.fullmatch(r"[A-Za-z0-9._-]{1,80}", part) or part in {".", ".."}
                                       for part in subfolder.split("/")))):
                return web.Response(status=400, text="Invalid output reference")
            from urllib.parse import urlencode
            query = "?" + urlencode({"filename": filename, "subfolder": subfolder, "type": file_type})
        elif method == "GET" and path in {
            "/object_info/PRYXComfyUIHiggsfieldTextToVideo",
            "/object_info/PRYXComfyUIHiggsfieldVideoEdit",
        }:
            pass
        elif method == "POST" and path == "/prompt":
            if request.content_length is not None and request.content_length > 48000:
                return web.Response(status=413, text="Workflow too large")
            try:
                body = await request.read()
                if not body or len(body) > 48000:
                    return web.Response(status=413, text="Workflow too large")
                decoded = json.loads(body)
                if not isinstance(decoded, dict) or not isinstance(decoded.get("prompt"), dict) or not decoded["prompt"]:
                    return web.Response(status=400, text="Invalid workflow")
            except (ValueError, UnicodeDecodeError):
                return web.Response(status=400, text="Invalid workflow")
        elif method == "POST" and path == "/upload/image":
            if request.content_length is not None and request.content_length > 12_100_000:
                return web.Response(status=413, text="Image upload too large")
            content_type = request.headers.get("Content-Type", "")
            if not content_type.lower().startswith("multipart/form-data; boundary="):
                return web.Response(status=400, text="Multipart image upload required")
            body = await request.read()
            if not body or len(body) > 12_100_000:
                return web.Response(status=413, text="Image upload too large")
        else:
            return web.Response(status=404, text="Route not allowed")

        if method == "POST":
            headers = (
                {"Content-Type": request.headers.get("Content-Type", "")}
                if path == "/upload/image"
                else {"Content-Type": "application/json"}
            )
        else:
            headers = {}
        async with request.app["client"].request(
            method, UPSTREAM + path + query,
            headers=headers, data=body if method == "POST" else None,
            allow_redirects=False
        ) as upstream:
            if upstream.content_length is not None and upstream.content_length > 60_000_000:
                return web.Response(status=502, text="Output exceeds the 60 MB gateway limit")
            chunks = []
            total = 0
            async for chunk in upstream.content.iter_chunked(64 * 1024):
                total += len(chunk)
                if total > 60_000_000:
                    return web.Response(status=502, text="Output exceeds the 60 MB gateway limit")
                chunks.append(chunk)
            payload = b"".join(chunks)
            response_headers = {k: v for k, v in upstream.headers.items()
                                if k.lower() == "content-type"}
            response_headers["Cache-Control"] = "no-store"
            response_headers["X-Content-Type-Options"] = "nosniff"
            return web.Response(body=payload, status=upstream.status,
                                headers=response_headers)

    async def on_startup(app):
        app["client"] = ClientSession(timeout=ClientTimeout(total=180))

    async def on_cleanup(app):
        await app["client"].close()

    app = web.Application(client_max_size=12_100_000)
    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)
    app.router.add_route("*", "/{tail:.*}", proxy)
    runner = web.AppRunner(app)
    return runner


def main():
    if not CONFIG.get("registerUrl", "").startswith("https://"):
        raise RuntimeError("Invalid NASH registration URL")
    if not CONFIG.get("heartbeatUrl", "").startswith("https://"):
        raise RuntimeError("Invalid NASH heartbeat URL")
    gateway_token = secrets.token_urlsafe(48)
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", gateway_token):
        raise RuntimeError("Could not create gateway token")
    import torch
    from aiohttp import web
    comfy = None
    tunnel = None
    gateway = None
    loop = None
    gateway_thread = None
    try:
        if not torch.cuda.is_available():
            raise RuntimeError("Kaggle GPU is unavailable for this session")
        gpu_name = torch.cuda.get_device_name(0)
        if "T4" not in gpu_name.upper():
            raise RuntimeError("GPU policy violation: only the free-tier NVIDIA Tesla T4 is allowed")

        print("NASH runner: approved free-tier GPU detected:", gpu_name)
        if not COMFY.exists():
            run(["git", "clone", "--depth", "1", "https://github.com/Comfy-Org/ComfyUI.git", str(COMFY)])
        # Keep Kaggle's CUDA-enabled torch stack intact. Replacing torch after
        # validating the T4 can silently turn the runtime into a CPU-only install.
        requirements = COMFY / "requirements.txt"
        safe_requirements = ROOT / "nash-comfyui-requirements.txt"
        protected_packages = re.compile(r"^\s*(torch|torchvision|torchaudio|xformers|triton)(?:\s|[<=>!~;\[]|$)", re.I)
        install_lines = [
            line for line in requirements.read_text().splitlines()
            if not protected_packages.match(line)
        ]
        safe_requirements.write_text("\n".join(install_lines) + "\n")
        run([sys.executable, "-m", "pip", "install", "-q", "-r", str(safe_requirements)])
        # Validate CUDA in a fresh interpreter: the already-imported torch module
        # can hide an on-disk package replacement performed by pip.
        cuda_check = "import torch; assert torch.cuda.is_available(), 'CUDA unavailable after dependency install'; name=torch.cuda.get_device_name(0); assert 'T4' in name.upper(), 'unexpected GPU after dependency install'; print('NASH post-install CUDA check:', name, torch.__version__, torch.version.cuda)"
        run([sys.executable, "-c", cuda_check])

        MODEL.parent.mkdir(parents=True, exist_ok=True)
        if not model_is_valid():
            # Discard an incomplete or corrupted checkpoint before downloading.
            MODEL.unlink(missing_ok=True)
            url = ("https://huggingface.co/Lykon/dreamshaper-8-lcm/"
                   "resolve/main/DreamShaper8_LCM.safetensors")
            run(["wget", "-c", url, "-O", str(MODEL)])
            if not model_is_valid():
                raise RuntimeError("DreamShaper LCM checkpoint failed size/SHA-256 verification")

        comfy_log = LOG.open("ab")
        comfy = subprocess.Popen(
            [sys.executable, str(COMFY / "main.py"), "--listen", "127.0.0.1",
             "--port", "8188", "--lowvram", "--disable-auto-launch"],
            cwd=str(COMFY), stdout=comfy_log, stderr=subprocess.STDOUT
        )
        wait_http(UPSTREAM + "/system_stats")

        gateway = start_gateway(gateway_token)
        import asyncio
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        loop.run_until_complete(gateway.setup())
        site = web.TCPSite(gateway, "127.0.0.1", GATEWAY_PORT)
        loop.run_until_complete(site.start())
        gateway_thread = threading.Thread(
            target=loop.run_forever,
            name="nash-comfyui-gateway",
            daemon=True,
        )
        gateway_thread.start()

        cloudflared = download_cloudflared()
        tunnel_log = TUNNEL_LOG.open("ab")
        tunnel = subprocess.Popen(
            [str(cloudflared), "tunnel", "--url",
             "http://127.0.0.1:" + str(GATEWAY_PORT), "--no-autoupdate",
             "--logfile", str(TUNNEL_LOG)],
            stdout=tunnel_log, stderr=subprocess.STDOUT
        )

        endpoint = None
        deadline = time.time() + 150
        pattern = re.compile(r"https://[a-z0-9-]+\.trycloudflare\.com")
        while time.time() < deadline and tunnel.poll() is None:
            try:
                content = TUNNEL_LOG.read_text(errors="ignore")
                match = pattern.search(content)
                if match:
                    endpoint = match.group(0)
                    break
            except OSError:
                pass
            time.sleep(2)
        if not endpoint:
            raise RuntimeError("Cloudflare Quick Tunnel did not become ready")
        tunnel_health = requests.get(endpoint + "/nash-gateway/health",
                                     headers={"Authorization": "Bearer " + gateway_token}, timeout=15)
        if not tunnel_health.ok:
            raise RuntimeError("Cloudflare Quick Tunnel gateway health check failed")

        expires_at = int(time.time() * 1000) + MAX_RUNTIME_SECONDS * 1000
        registration = {
            "sessionId": CONFIG["sessionId"],
            "callbackNonce": CONFIG["callbackNonce"],
            "endpoint": endpoint,
            "gatewayToken": gateway_token,
            "kernelSlug": CONFIG["kernelSlug"],
            "expiresAt": expires_at,
            "kernelId": str(CONFIG.get("kernelId", "")),
            "version": int(CONFIG.get("version", 1)),
        }
        response = requests.post(CONFIG["registerUrl"], json=registration, timeout=20)
        if response.status_code != 200:
            raise RuntimeError("NASH rejected the runner registration")

        print("NASH runner registered; ComfyUI is ready.")
        heartbeat_interval = 45
        stop_at = time.time() + MAX_RUNTIME_SECONDS
        while time.time() < stop_at:
            if comfy.poll() is not None or tunnel.poll() is not None:
                raise RuntimeError("ComfyUI or Quick Tunnel exited unexpectedly")
            try:
                beat = requests.post(CONFIG["heartbeatUrl"], json={
                    "sessionId": CONFIG["sessionId"],
                    "gatewayToken": gateway_token,
                }, timeout=10)
                if beat.status_code not in (200, 204):
                    print("NASH heartbeat temporarily unavailable:", beat.status_code)
            except requests.RequestException:
                print("NASH heartbeat temporarily unavailable")
            time.sleep(heartbeat_interval)


    finally:
        stop_process(tunnel)
        stop_process(comfy)
        if gateway is not None and loop is not None and not loop.is_closed():
            try:
                if gateway_thread is not None and gateway_thread.is_alive():
                    cleanup = asyncio.run_coroutine_threadsafe(gateway.cleanup(), loop)
                    cleanup.result(timeout=20)
                else:
                    loop.run_until_complete(gateway.cleanup())
            except Exception as error:
                print("NASH gateway cleanup failed:", type(error).__name__)
            finally:
                if gateway_thread is not None and gateway_thread.is_alive():
                    loop.call_soon_threadsafe(loop.stop)
                    gateway_thread.join(timeout=10)
                if not loop.is_running() and not loop.is_closed():
                    loop.close()


if __name__ == "__main__":
    main()
