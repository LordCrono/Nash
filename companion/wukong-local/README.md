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


## Cliente de pareamento (protótipo)

O módulo `signaling-client.mjs` implementa `pairWithNash({ workerOrigin, sessionId, pairingCode })`. Ele exige uma origem HTTPS, valida UUID e código antes de fazer rede, gera um token de 256 bits com `crypto.randomBytes` e chama o endpoint de pareamento do Worker. O token retornado deve permanecer apenas em memória do processo; não o registre em logs nem o grave em arquivos sem um desenho de armazenamento protegido.

O módulo ainda não está ligado ao servidor HTTP local nem implementa polling, WebRTC, vídeo ou entrada de jogo. Teste isolado previsto: `node --test tests/wukong-companion-signaling.test.js`.

**CI do checkpoint atual:** GitHub Actions criou os jobs, mas a API retorna `steps: null` e o download dos logs falha com `BlobNotFound` (404). Não há evidência de que o runner tenha iniciado; portanto, os testes permanecem não verificados.


## Pareamento local com o Worker

Além do health-check, o Companion agora possui:
- `POST /pair`: recebe apenas `sessionId` e `pairingCode`, exige o Origin exato de `NASH_ALLOWED_ORIGIN` e encaminha o pareamento ao Worker por HTTPS.
- `GET /session`: informa apenas se existe sessão pareada, o UUID e a expiração.
- O token secreto do Companion é gerado localmente e mantido somente em memória do processo; nunca é devolvido ao navegador, gravado em arquivo ou incluído na URL.
- O Companion aceita apenas uma sessão por processo. Reiniciar o processo elimina o token em memória; a sala remota expira em até 30 minutos.

Configure as duas origens sem caminho ou barra final:

```powershell
$env:NASH_ALLOWED_ORIGIN = "https://ORIGEM-EXATA-DO-NASH"
$env:NASH_WORKER_ORIGIN = "https://ORIGEM-HTTPS-DO-WORKER"
node companion/wukong-local/server.mjs
```

O endpoint local de pareamento exige POST JSON com Origin autorizado. Isso ainda é um teste de pareamento no mesmo dispositivo. O fluxo ainda não tem polling, WebRTC, vídeo ou entrada de jogo e não permite parear o celular com um PC separado.


## Relay de sinalização

Após o pareamento, o Companion também expõe, apenas para a origem NASH autorizada:
- `GET /messages`: consulta a fila da sala usando o token do papel Companion.
- `POST /signal`: envia uma mensagem JSON validada pelo Worker para o navegador.

O painel executa um teste de ida e volta com candidatos ICE fictícios de documentação. O teste verifica o fluxo navegador → Worker → Companion e Companion → Worker → navegador. Não cria conexão ICE real, não troca SDP, não abre WebRTC e não transmite vídeo. Os tokens permanecem em memória e não são retornados nos endpoints locais.
