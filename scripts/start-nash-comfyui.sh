#!/usr/bin/env bash
# NASH · Sobe o ComfyUI + gateway no Codespace (idempotente).
#
# Roda a cada inicio do Codespace (postStartCommand do devcontainer.json) e
# pode ser rodado a qualquer momento no terminal: se ComfyUI e gateway ja
# estiverem respondendo, nao faz nada. A URL publica e o token NAO mudam
# enquanto este mesmo Codespace existir — e isso que faz dele o "computador
# persistente" do NASH (diferente do Colab/Kaggle, que mudam a cada sessao).
#
# ComfyUI sobe com --cpu (a maquina nao tem GPU). O gateway (porta 8000) e o
# unico servico exposto; o ComfyUI direto (8188) fica privado.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
NASH_HOME="${NASH_HOME:-$HOME/nash-comfyui}"
COMFY="$NASH_HOME/ComfyUI"
TOKEN_FILE="$HOME/.nash-comfyui-token"
GATEWAY_PY="$REPO_DIR/scripts/nash-comfyui-auth-gateway.py"

if [ ! -d "$COMFY" ]; then
  echo "ERRO: ComfyUI nao encontrado em $COMFY. Rode primeiro:" >&2
  echo "  bash $REPO_DIR/scripts/setup-codespace-comfyui.sh" >&2
  exit 1
fi
if [ ! -f "$TOKEN_FILE" ]; then
  echo "ERRO: token do gateway nao encontrado em $TOKEN_FILE. Rode primeiro:" >&2
  echo "  bash $REPO_DIR/scripts/setup-codespace-comfyui.sh" >&2
  exit 1
fi
TOKEN="$(cat "$TOKEN_FILE")"

# ---------------------------------------------------------------- ComfyUI
if curl -fsS --max-time 3 "http://127.0.0.1:8188/system_stats" >/dev/null 2>&1; then
  echo "ComfyUI ja esta rodando."
else
  echo "Iniciando ComfyUI em 0.0.0.0:8188 (CPU; log em $NASH_HOME/comfyui.log)..."
  nohup python3 "$COMFY/main.py" --listen 0.0.0.0 --port 8188 --enable-cors-header "*" --cpu \
    > "$NASH_HOME/comfyui.log" 2>&1 &
  pronto=0
  for _ in $(seq 1 180); do
    if curl -fsS --max-time 3 "http://127.0.0.1:8188/system_stats" >/dev/null 2>&1; then
      pronto=1
      break
    fi
    sleep 2
  done
  if [ "$pronto" != "1" ]; then
    echo "ERRO: ComfyUI nao iniciou em 6 minutos. Fim do log:" >&2
    tail -n 60 "$NASH_HOME/comfyui.log" >&2
    exit 1
  fi
  echo "OK — ComfyUI respondendo em /system_stats."
fi

# ---------------------------------------------------------------- Gateway
if curl -fsS --max-time 3 -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:8000/system_stats" >/dev/null 2>&1; then
  echo "Gateway ja esta rodando."
else
  echo "Iniciando gateway autenticado na porta 8000 (log em $NASH_HOME/nash-gateway.log)..."
  nohup env NASH_COMFY_GATEWAY_TOKEN="$TOKEN" COMFYUI_LOCAL_URL="http://127.0.0.1:8188" \
    python3 "$GATEWAY_PY" > "$NASH_HOME/nash-gateway.log" 2>&1 &
  pronto=0
  for _ in $(seq 1 60); do
    if curl -fsS --max-time 3 -H "Authorization: Bearer $TOKEN" "http://127.0.0.1:8000/system_stats" >/dev/null 2>&1; then
      pronto=1
      break
    fi
    sleep 1
  done
  if [ "$pronto" != "1" ]; then
    echo "ERRO: gateway nao respondeu. Veja $NASH_HOME/nash-gateway.log." >&2
    exit 1
  fi
  echo "OK — gateway autenticado na porta 8000."
fi

# ---------------------------------------------------------------- URL + token
if [ -n "${CODESPACE_NAME:-}" ]; then
  PUBLIC_URL="https://${CODESPACE_NAME}-8000.app.github.dev"
else
  PUBLIC_URL="http://127.0.0.1:8000"
fi
{
  echo "NASH_COMFYUI_PUBLIC_URL=$PUBLIC_URL"
  echo "NASH_COMFYUI_GATEWAY_TOKEN=$TOKEN"
} > "$NASH_HOME/NASH_INFO.txt"
chmod 600 "$NASH_HOME/NASH_INFO.txt"

echo
echo "================================================================"
echo "  NASH · COMFYUI NO CODESPACES — PRONTO"
echo "================================================================"
echo "  COMFYUI_BASE_URL = $PUBLIC_URL"
echo "  COMFYUI_API_TOKEN = $TOKEN"
echo
echo "  Cole os dois valores no preview do NASH (Configurar) com o"
echo "  motor em ComfyUI. A URL e o token NAO mudam enquanto este"
echo "  mesmo Codespace existir."
echo "  Se o preview disser que nao alcanca a URL, confira na aba"
echo "  Ports do VS Code se a porta 8000 esta como Public."
echo "  Logs: $NASH_HOME/comfyui.log | $NASH_HOME/nash-gateway.log"
echo "================================================================"
