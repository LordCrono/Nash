# NASH Wukong Local Companion (health-only)

This is the first executable Windows-host prototype for the NASH Wukong integration. It uses Node.js 20+ and only built-in modules.

## Run on the same PC as the NASH browser

Set the exact HTTPS origin currently used to open NASH. Do not add a trailing slash:

```powershell
$env:NASH_ALLOWED_ORIGIN = "https://feat-wukong-control-panel-nash.craftg131.workers.dev"
node companion/wukong-local/server.mjs
```

Then open this URL on that same PC to verify the local process:

```
http://127.0.0.1:43127/health
```

In NASH, open the Wukong panel and select **Verificar conexão**. The browser will contact this same-device loopback service directly.

Optional port override:

```powershell
$env:NASH_WUKONG_PORT = "43128"
node companion/wukong-local/server.mjs
```

If you use another NASH Preview origin, update `NASH_ALLOWED_ORIGIN` to that exact origin and restart the companion.

## Important device boundary

- The browser's `127.0.0.1` always means the device running that browser.
- This health-only loopback prototype can be discovered only when NASH and the companion run on the same device.
- Opening NASH on Android or iPhone will not reach a companion running on a separate PC. A separately designed, authenticated remote relay or same-device runtime is required for cross-device play.
- Do not expose this service through port forwarding, tunnels, or a public reverse proxy.

## Security and scope

- The server binds only to IPv4 loopback (127.0.0.1); it is not exposed to the LAN or internet.
- Browser requests are accepted only from the exact `NASH_ALLOWED_ORIGIN`; no wildcard origin is used.
- Private Network Access preflight is handled for the single GET /health route.
- Only GET /health is implemented. Other paths and methods are rejected.
- It does not capture the screen, inspect processes, launch the game, send keyboard/gamepad input, or connect to a cloud gaming session.
- The response deliberately reports ready=false and all gameplay capabilities=false.

This prototype proves only local process discovery. It does not prove Wukong compatibility or playable integration.
