#!/usr/bin/env python3
"""
Gera os assets sintéticos de teste do montador (NÃO são geração do Nash):
  - N clipes de vídeo de 2 s, 832x480 (mesmo formato dos clipes Wan 2.1),
    cada um com uma cor/padrão testsrc2 distinto + rótulo queimado no quadro.
  - Uma trilha de batida hip-hop sintética (kick 120 BPM + hats + baixo),
    16 s, WAV 44.1 kHz, gerada por síntese pura (stdlib).

Uso: python3 gen_test_assets.py [--clips N] [--dir DIR]
"""

import argparse
import math
import os
import struct
import subprocess
import sys
import wave

HUES = [0, 45, 90, 140, 200, 260, 310, 20]  # matizes distintos por clipe


def gen_clip(idx: int, outdir: str):
    hue = HUES[idx % len(HUES)]
    out = os.path.join(outdir, f"clip{idx + 1}.mp4")
    # testsrc2 colorido + rótulo; 832x480 paisagem como o Wan 2.1; sem áudio
    cmd = [
        "ffmpeg", "-y", "-f", "lavfi",
        "-i", f"testsrc2=size=832x480:rate=30:duration=2",
        "-vf",
        f"hue=h={hue},drawtext=fontfile=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        f":text='CLIP {idx + 1} SINTETICO':fontsize=44:fontcolor=white"
        f":x=(w-text_w)/2:y=(h-text_h)/2:box=1:boxcolor=black@0.6:boxborderw=16",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", "30", out,
    ]
    subprocess.run(cmd, check=True, capture_output=True)
    return out


def gen_beat(out: str, bpm: float = 120.0, seconds: float = 16.0):
    """Kick em cada batida, hat nos contratempos, baixo senoidal. WAV mono."""
    sr = 44100
    n = int(sr * seconds)
    beat = 60.0 / bpm
    samples = [0.0] * n
    for i in range(n):
        t = i / sr
        s = 0.0
        # kick: seno 55 Hz com decaimento, no início de cada batida
        tb = t % beat
        if tb < 0.18:
            s += 0.9 * math.sin(2 * math.pi * 55 * tb) * math.exp(-tb * 28)
        # hat: ruído curto nos contratempos (determinístico)
        th = (t + beat / 2) % beat
        if th < 0.05:
            pseudo = math.sin(i * 12.9898) * 43758.5453
            s += 0.18 * (pseudo - math.floor(pseudo) - 0.5) * 2 * math.exp(-th * 90)
        # baixo: nota senoidal 110 Hz sustentada por batida
        s += 0.22 * math.sin(2 * math.pi * 110 * t) * math.exp(-tb * 3)
        samples[i] = max(-1.0, min(1.0, s))
    with wave.open(out, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        frames = b"".join(struct.pack("<h", int(v * 32767)) for v in samples)
        w.writeframes(frames)
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--clips", type=int, default=8)
    ap.add_argument("--dir", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "test_assets"))
    args = ap.parse_args()
    os.makedirs(args.dir, exist_ok=True)
    made = [gen_clip(i, args.dir) for i in range(args.clips)]
    beat = gen_beat(os.path.join(args.dir, "beat-120bpm.wav"))
    print(f"{len(made)} clipes sintéticos + trilha em {args.dir}")
    for m in made + [beat]:
        print(f"  {m} ({os.path.getsize(m)} bytes)")


if __name__ == "__main__":
    main()
