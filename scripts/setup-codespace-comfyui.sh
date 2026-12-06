#!/usr/bin/env bash
# NASH · Setup do ComfyUI no GitHub Codespaces (computador persistente, CPU).
#
# Roda uma vez na criacao do Codespace (postCreateCommand do devcontainer.json)
# e pode ser rodado de novo a qualquer momento: tudo aqui e idempotente —
# arquivos que ja existem e conferem (tamanho/SHA) nao sao baixados de novo.
#
# O que instala:
#   - ComfyUI (CPU, --cpu) em $NASH_HOME/ComfyUI (fora do repo; nao vai para o git)
#   - torch CPU + dependencias do ComfyUI
#   - No FaceID (ComfyUI-IPAdapter-Plus) + insightface + onnxruntime
#   - Modelos do perfil de imagem do NASH (~5,1 GB) com wget -c retomavel e
#     verificacao de tamanho; DreamShaper 8 LCM tambem com SHA-256.
#   - Token do gateway (gerado uma vez, salvo em $HOME/.nash-comfyui-token)
#
# CORRECAO IMPORTANTE (aprendida com o Colab em 2026-12-06): o repositorio
# ComfyUI_IPAdapter_plus NAO traz mais o arquivo requirements.txt (so
# pyproject.toml). NAO rode `pip install -r .../requirements.txt` nele — o
# setup instala `insightface` + `onnxruntime` direto via pip e so usa o
# requirements.txt do no se ele existir.
#
# Modelos de video (Wan 2.1, ~15,4 GB) NAO sao baixados por padrao: a CPU do
# Codespace nao consegue gerar video em tempo razoavel. Para baixa-los mesmo
# assim (nao recomendado), rode com NASH_ENABLE_VIDEO=1. Video continua nas
# sessoes com GPU (Colab / Kaggle).
#
# Sem segredos fixos neste arquivo. Nada aqui cobra nada: o Codespace usa a
# cota gratuita do GitHub (120 core-hours/mes = 60h na maquina 2-core, 15 GB
# de armazenamento/mes). Sem cartao.
set -euo pipefail

NASH_HOME="${NASH_HOME:-$HOME/nash-comfyui}"
COMFY="$NASH_HOME/ComfyUI"
TOKEN_FILE="$HOME/.nash-comfyui-token"
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Grupos de modelos (mesma estrutura do notebook NASH_Colab.ipynb).
ENABLE_VIDEO="${NASH_ENABLE_VIDEO:-0}"    # Wan 2.1 T2V 1.3B (~9,8 GB) — CPU nao gera video; padrao desligado
ENABLE_VACE="${NASH_ENABLE_VACE:-0}"      # Wan VACE 1.3B (~5,6 GB) — idem
ENABLE_FACEID="${NASH_ENABLE_FACEID:-1}"  # FaceID + CLIP-ViT-H + buffalo_l (~2,9 GB)
ENABLE_UPSCALE="${NASH_ENABLE_UPSCALE:-1}" # Real-ESRGAN x4plus (~64 MB)

echo "=== NASH · Setup do ComfyUI (Codespaces, CPU) ==="
echo "Destino: $NASH_HOME"
echo "Repo:    $REPO_DIR"

# ---------------------------------------------------------------- ferramentas
for cmd in python3 git wget curl sha256sum; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Ferramenta ausente: $cmd — tentando instalar via apt..."
    sudo apt-get update -qq && sudo apt-get install -y -qq wget curl git || {
      echo "ERRO: nao consegui instalar $cmd. Rode o setup de novo apos instala-lo." >&2
      exit 1
    }
  fi
done
python3 --version

# ---------------------------------------------------------------- disco livre
FREE_KB="$(df --output=avail -k "$HOME" | tail -1 | tr -d ' ')"
if [ "$FREE_KB" -lt 8388608 ]; then
  echo "ERRO: menos de 8 GB livres em disco ($((FREE_KB / 1048576)) GB). Libere espaco ou apague o Codespace e crie outro." >&2
  exit 1
fi
echo "Disco livre: $((FREE_KB / 1048576)) GB"

# ---------------------------------------------------------------- ComfyUI
mkdir -p "$NASH_HOME"
if [ ! -d "$COMFY/.git" ]; then
  echo "Clonando ComfyUI..."
  git clone --depth 1 https://github.com/Comfy-Org/ComfyUI.git "$COMFY"
else
  echo "ComfyUI ja existe em $COMFY"
fi

# ---------------------------------------------------------------- Python (CPU)
echo "Instalando torch CPU (sem CUDA — a maquina nao tem GPU)..."
python3 -m pip install --user -q --upgrade pip
python3 -m pip install --user -q torch torchvision torchaudio --index-url https://download.pytorch.org/whl/cpu
python3 -c "import torch; assert torch.version.cuda is None, 'torch com CUDA instalado — esperado CPU'; print('torch CPU OK:', torch.__version__)"

echo "Instalando dependencias do ComfyUI..."
python3 -m pip install --user -q -r "$COMFY/requirements.txt"
echo "OK — dependencias instaladas."

# ---------------------------------------------------------------- No FaceID
NODES="$COMFY/custom_nodes"
IPAD="$NODES/ComfyUI_IPAdapter_plus"
mkdir -p "$NODES"
if [ ! -d "$IPAD/.git" ]; then
  echo "Clonando ComfyUI-IPAdapter-Plus (nos FaceID)..."
  git clone --depth 1 https://github.com/cubiq/ComfyUI_IPAdapter_plus.git "$IPAD"
else
  echo "ComfyUI-IPAdapter-Plus ja existe."
fi
echo "Instalando insightface + onnxruntime (direto — o repo do no nao traz mais requirements.txt)..."
python3 -m pip install --user -q insightface onnxruntime
if [ -f "$IPAD/requirements.txt" ]; then
  python3 -m pip install --user -q -r "$IPAD/requirements.txt"
fi
echo "OK — FaceID instalado."
echo "Nota: PuLID NAO foi instalado de proposito — ele e voltado a SDXL; o perfil de imagem do NASH e SD 1.5 (DreamShaper 8 LCM)."

# ---------------------------------------------------------------- modelos
baixar() {
  # baixar <url> <destino> [tamanho_bytes] [sha256]
  local url="$1" destino="$2" tamanho="${3:-}" sha256="${4:-}"
  mkdir -p "$(dirname "$destino")"
  if [ -f "$destino" ] && [ -n "$tamanho" ] && [ "$(stat -c%s "$destino")" = "$tamanho" ]; then
    echo "  ja existe e confere: $destino"
    return 0
  fi
  echo "  baixando: $(basename "$destino")"
  wget -c --show-progress "$url" -O "$destino"
  local real
  real="$(stat -c%s "$destino")"
  if [ -n "$tamanho" ] && [ "$real" != "$tamanho" ]; then
    echo "ERRO: tamanho errado em $destino: esperado $tamanho, veio $real. Apague o arquivo e rode de novo." >&2
    exit 1
  fi
  if [ -n "$sha256" ]; then
    printf '%s  %s\n' "$sha256" "$destino" | sha256sum -c - || {
      echo "ERRO: SHA-256 errado em $destino. Apague o arquivo e rode de novo." >&2
      exit 1
    }
  fi
  echo "  OK: $destino"
}

echo "=== 1) Checkpoint de imagem (NASH LCM) ==="
baixar "https://huggingface.co/Lykon/dreamshaper-8-lcm/resolve/main/DreamShaper8_LCM.safetensors" \
  "$COMFY/models/checkpoints/DreamShaper8_LCM.safetensors" \
  2133804992 a4f3e1526c5dc4fcbe342f5c410d83ae202c7a415fcefcbb92e0f93fcd0a87c3

if [ "$ENABLE_FACEID" = "1" ]; then
  echo "=== 2) FaceID (identidade facial) ==="
  baixar "https://huggingface.co/h94/IP-Adapter-FaceID/resolve/main/ip-adapter-faceid_sd15.bin" \
    "$COMFY/models/ipadapter/ip-adapter-faceid_sd15.bin" 96740574
  baixar "https://huggingface.co/h94/IP-Adapter/resolve/main/models/image_encoder/model.safetensors" \
    "$COMFY/models/clip_vision/CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors" 2528373448
  BUF_DIR="$COMFY/models/insightface/buffalo_l"
  mkdir -p "$BUF_DIR"
  if [ ! -f "$BUF_DIR/det_10g.onnx" ] || [ ! -f "$BUF_DIR/w600k_r50.onnx" ]; then
    baixar "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_l.zip" \
      "$NASH_HOME/buffalo_l.zip" 288621354
    echo "  extraindo buffalo_l.zip ..."
    python3 - "$BUF_DIR" "$NASH_HOME/buffalo_l.zip" <<'PYEOF'
import os, sys, zipfile
buf_dir, zip_path = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_path) as z:
    z.extractall(buf_dir)
sub = os.path.join(buf_dir, "buffalo_l")
if os.path.isdir(sub):
    for nome in os.listdir(sub):
        os.replace(os.path.join(sub, nome), os.path.join(buf_dir, nome))
    os.rmdir(sub)
PYEOF
    echo "  OK: buffalo_l em $BUF_DIR"
  else
    echo "  buffalo_l ja existe."
  fi
fi

if [ "$ENABLE_VIDEO" = "1" ]; then
  echo "=== 3) Video Wan 2.1 T2V 1.3B (AVISO: a CPU nao gera video em tempo razoavel) ==="
  baixar "https://huggingface.co/Comfy-Org/Wan-2.1/resolve/main/split_files/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors" \
    "$COMFY/models/diffusion_models/wan2.1_t2v_1.3B_fp16.safetensors" 2838303560
  baixar "https://huggingface.co/Comfy-Org/Wan-2.1/resolve/main/split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors" \
    "$COMFY/models/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors" 6735906897
  baixar "https://huggingface.co/Comfy-Org/Wan-2.1/resolve/main/split_files/vae/wan_2.1_vae.safetensors" \
    "$COMFY/models/vae/wan_2.1_vae.safetensors" 253815318
else
  echo "=== 3) Video pulado (NASH_ENABLE_VIDEO=0 — CPU nao gera video; use Colab/Kaggle) ==="
fi

if [ "$ENABLE_VACE" = "1" ]; then
  echo "=== 4) Video primeiro/ultimo quadro (Wan VACE 1.3B) ==="
  baixar "https://huggingface.co/Comfy-Org/Wan-2.1/resolve/main/split_files/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors" \
    "$COMFY/models/diffusion_models/wan2.1_vace_1.3B_fp16.safetensors" 4309519800
  baixar "https://huggingface.co/Comfy-Org/Wan-2.1/resolve/main/split_files/clip_vision/clip_vision_h.safetensors" \
    "$COMFY/models/clip_vision/clip_vision_h.safetensors" 1264219396
else
  echo "=== 4) VACE pulado (NASH_ENABLE_VACE=0) ==="
fi

if [ "$ENABLE_UPSCALE" = "1" ]; then
  echo "=== 5) Upscale Real-ESRGAN x4plus ==="
  baixar "https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth" \
    "$COMFY/models/upscale_models/RealESRGAN_x4plus.pth" 67040989
fi

echo
echo "TODOS OS MODELOS PRONTOS."

# ---------------------------------------------------------------- token (uma vez)
if [ ! -f "$TOKEN_FILE" ]; then
  python3 -c "import secrets; print(secrets.token_urlsafe(32))" > "$TOKEN_FILE"
  chmod 600 "$TOKEN_FILE"
  echo "Token do gateway criado em $TOKEN_FILE (estavel enquanto este Codespace existir)."
else
  echo "Token do gateway ja existe (reutilizado)."
fi

# ---------------------------------------------------------------- subir tudo
bash "$REPO_DIR/scripts/start-nash-comfyui.sh"

echo
echo "=== NASH · Setup concluido ==="
