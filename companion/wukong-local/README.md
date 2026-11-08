# NASH Wukong Local Companion (health-only)

This is the first executable Windows-host prototype for the NASH Wukong integration. It uses Node.js 20+ and only built-in modules.

## Run

From the repository root:

```powershell
node companion/wukong-local/server.mjs
```

Then open:

```
http://127.0.0.1:43127/health
```

Optional port override:

```powershell
$env:NASH_WUKONG_PORT = "43128"
node companion/wukong-local/server.mjs
```

## Security and scope

- The server binds only to IPv4 loopback (127.0.0.1); it is not exposed to the LAN or internet.
- Only GET /health is implemented. Other paths and methods return 404.
- It does not capture the screen, inspect processes, launch the game, send keyboard/gamepad input, or connect to a cloud gaming session.
- The response deliberately reports ready=false and all gameplay capabilities=false.
- Do not expose this service through port forwarding, tunnels, or a public reverse proxy.

This prototype proves only that a local companion process can start and report its limited status. It does not prove Wukong compatibility or playable integration.
