#!/usr/bin/env python3
"""
nash-spike-assembler — montador de vídeo estilo @spikeandred DENTRO do Nash.

Recebe uma lista de clipes + um plano de montagem (JSON) e produz um MP4
vertical 9:16 com cortes na batida, transições, textos na tela e grade de cor.

Escolha da linguagem: Python (stdlib apenas) — zero dependências, JSON nativo
e orquestração de subprocesso do ffmpeg sem camada extra.

Uso:
    python3 assembler.py plano.json [-o saida.mp4] [--dry-run] [--verbose]

Formato do plano (ver plans/sample-plan.json e README.md):
    {
      "width": 720, "height": 1280, "fps": 30,
      "audio": "trilha.wav",            // opcional
      "bpm": 120,                       // ou "beats": [0.5, 1.0, ...]
      "beat_offset": 0.0,
      "grade": {"saturation": 1.35, "contrast": 1.12, "brightness": 0.03,
                "vignette": true},
      "fontfile": "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
      "clips": [
        {"file": "clip1.mp4", "start": 0.0, "duration": 1.5,
         "beats": 3,                     // alternativa: duração em batidas
         "snap_to_beat": true,           // arredonda o corte p/ a batida mais próxima
         "transition_in": "crossfade",   // "cut" | "crossfade" | "dip"
         "transition_duration": 0.3,
         "texts": [{"text": "MADE BY SPIKE", "start": 0.0, "end": 1.5,
                    "fontsize": 56, "color": "white",
                    "x": "(w-text_w)/2", "y": "h-220", "box": true}]}
      ]
    }

Regras de duração por clipe (precedência):
  1. "beats": N        -> duração = N * (60 / bpm)
  2. "duration": X     -> X segundos (com snap_to_beat, arredondado p/ batida)
  3. sem nenhum dos dois -> usa o clipe inteiro a partir de "start"
"""

import argparse
import json
import math
import os
import subprocess
import sys

DEFAULT_FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
DEFAULT_WIDTH = 720
DEFAULT_HEIGHT = 1280
DEFAULT_FPS = 30
MIN_CLIP = 0.30          # duração mínima de um corte (s)
MIN_TRANSITION = 0.05


def escape_drawtext(s: str) -> str:
    """Escapa texto para o filtro drawtext do ffmpeg."""
    return s.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'").replace("%", "\\%")


def beat_grid(plan: dict) -> list:
    """Retorna a lista de tempos de batida (s) a partir de bpm ou beats."""
    if plan.get("beats"):
        return [float(b) for b in plan["beats"]]
    bpm = plan.get("bpm")
    if not bpm:
        return []
    interval = 60.0 / float(bpm)
    offset = float(plan.get("beat_offset", 0.0))
    total = plan.get("_total_hint", 120.0)
    beats = []
    t = offset
    while t <= total:
        beats.append(round(t, 4))
        t += interval
    return beats


def nearest_beat(beats: list, t: float) -> float:
    if not beats:
        return t
    return min(beats, key=lambda b: abs(b - t))


def resolve_duration(clip: dict, beats: list, bpm: float | None) -> float:
    """Resolve a duração final de um clipe segundo as regras do plano."""
    if clip.get("beats") is not None:
        if not bpm:
            raise ValueError(
                f"clipe {clip.get('file')}: 'beats' exige 'bpm' (ou 'beats') no plano")
        return max(MIN_CLIP, float(clip["beats"]) * 60.0 / float(bpm))
    if clip.get("duration") is not None:
        dur = float(clip["duration"])
        if clip.get("snap_to_beat") and beats:
            dur = nearest_beat(beats, dur)
        return max(MIN_CLIP, dur)
    return None  # usa o clipe inteiro


def build_filtergraph(plan: dict, clips: list, beats: list):
    """Monta o filter_complex. Retorna (filter, n_video_inputs, total_dur, cuts)."""
    w = int(plan.get("width", DEFAULT_WIDTH))
    h = int(plan.get("height", DEFAULT_HEIGHT))
    fps = int(plan.get("fps", DEFAULT_FPS))
    grade = plan.get("grade", {}) or {}
    fontfile = plan.get("fontfile", DEFAULT_FONT)

    sat = float(grade.get("saturation", 1.0))
    con = float(grade.get("contrast", 1.0))
    bri = float(grade.get("brightness", 0.0))
    vignette = bool(grade.get("vignette", False))

    filters = []
    labels = []          # rótulo do stream normalizado de cada clipe
    durations = []       # duração efetiva de cada clipe
    cuts = []            # tempos de corte na timeline final

    for i, clip in enumerate(clips):
        src = clip["file"]
        if not os.path.exists(src):
            raise FileNotFoundError(f"clipe não encontrado: {src}")
        start = float(clip.get("start", 0.0))
        dur = resolve_duration(clip, beats, plan.get("bpm"))
        label = f"v{i}"
        chain = []
        if dur is not None:
            chain.append(f"trim=start={start}:duration={dur}")
        elif start:
            chain.append(f"trim=start={start}")
        chain.append("setpts=PTS-STARTPTS")
        # normalização: cobre o quadro 9:16, corta o centro, fps fixo
        chain.append(f"scale={w}:{h}:force_original_aspect_ratio=increase")
        chain.append(f"crop={w}:{h}")
        chain.append(f"fps={fps}")
        chain.append("format=yuv420p")
        chain.append("settb=AVTB")
        # grade de cor estilo spike: saturação alta, contraste, vinheta
        if sat != 1.0 or con != 1.0 or bri != 0.0:
            chain.append(f"eq=saturation={sat}:contrast={con}:brightness={bri}")
        if vignette:
            chain.append("vignette=a=PI/5")
        # textos na tela (tempo local ao clipe)
        for t in clip.get("texts", []):
            text = escape_drawtext(str(t["text"]))
            fs = int(t.get("fontsize", 56))
            color = t.get("color", "white")
            x = t.get("x", "(w-text_w)/2")
            y = t.get("y", "h-220")
            dt = (f"drawtext=fontfile={fontfile}:text='{text}':fontsize={fs}:"
                  f"fontcolor={color}:x={x}:y={y}")
            if t.get("box"):
                dt += ":box=1:boxcolor=black@0.55:boxborderw=18"
            if t.get("start") is not None or t.get("end") is not None:
                s0 = float(t.get("start", 0.0))
                s1 = float(t.get("end", 9999.0))
                dt += f":enable='between(t,{s0},{s1})'"
            chain.append(dt)
        filters.append(f"[{i}:v]" + ",".join(chain) + f"[{label}]")
        labels.append(label)
        durations.append(dur)  # pode ser None -> medido depois via ffprobe

    # mede durações desconhecidas (clipe inteiro) com ffprobe
    for i, d in enumerate(durations):
        if d is None:
            durations[i] = probe_duration(clips[i]["file"]) - float(clips[i].get("start", 0.0))

    # junta os clipes aplicando as transições de entrada de cada clipe
    cur = labels[0]
    cur_dur = durations[0]
    cuts.append(0.0)
    tmp = 0
    for i in range(1, len(labels)):
        nxt = labels[i]
        trans = clips[i].get("transition_in", "cut")
        td = float(clips[i].get("transition_duration", 0.3))
        td = max(MIN_TRANSITION, min(td, cur_dur - 0.05, durations[i] - 0.05))
        if trans == "crossfade":
            out = f"x{tmp}"
            filters.append(
                f"[{cur}][{nxt}]xfade=transition=fade:duration={td}:"
                f"offset={cur_dur - td:.4f}[{out}]")
            cur = out
            cur_dur = cur_dur + durations[i] - td
            tmp += 1
        elif trans == "dip":
            # dip-to-black: fade-out no fim do atual + fade-in no início do próximo
            f0, f1 = f"d{tmp}a", f"d{tmp}b"
            filters.append(f"[{cur}]fade=t=out:st={cur_dur - td:.4f}:d={td}:color=black[{f0}]")
            filters.append(f"[{nxt}]fade=t=in:st=0:d={td}:color=black[{f1}]")
            out = f"c{tmp}"
            filters.append(f"[{f0}][{f1}]concat=n=2:v=1:a=0[{out}]")
            cur = out
            cur_dur = cur_dur + durations[i]
            tmp += 1
        else:  # cut — corte duro, assinatura do estilo spike
            out = f"c{tmp}"
            filters.append(f"[{cur}][{nxt}]concat=n=2:v=1:a=0[{out}]")
            cur = out
            cur_dur = cur_dur + durations[i]
            tmp += 1
        cuts.append(round(cur_dur - durations[i] if trans != "crossfade"
                          else cur_dur - durations[i] + td, 4))
    return ";".join(filters), cur, round(cur_dur, 4), cuts


def probe_duration(path: str) -> float:
    out = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", path],
        capture_output=True, text=True, check=True)
    return float(out.stdout.strip())


def run(cmd: list, verbose: bool):
    if verbose:
        print(" ".join(cmd), file=sys.stderr)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stderr[-3000:], file=sys.stderr)
        raise RuntimeError(f"ffmpeg falhou (exit {r.returncode})")
    if verbose and r.stderr:
        print(r.stderr[-1500:], file=sys.stderr)
    return r


def main():
    ap = argparse.ArgumentParser(description="Montador de vídeo estilo spike — Nash")
    ap.add_argument("plan", help="plano de montagem (JSON)")
    ap.add_argument("-o", "--output", help="MP4 de saída (default: plano.output ou out.mp4)")
    ap.add_argument("--dry-run", action="store_true", help="só mostra o comando ffmpeg")
    ap.add_argument("--verbose", action="store_true")
    args = ap.parse_args()

    with open(args.plan) as f:
        plan = json.load(f)

    clips = plan["clips"]
    if not clips:
        raise ValueError("plano sem clipes")
    # base do plano para caminhos relativos
    base = os.path.dirname(os.path.abspath(args.plan))
    for c in clips:
        if not os.path.isabs(c["file"]):
            c["file"] = os.path.join(base, c["file"])
    audio = plan.get("audio")
    if audio and not os.path.isabs(audio):
        audio = os.path.join(base, audio)

    # grade de batidas: precisa de uma estimativa de duração total p/ gerar
    # a grade a partir do bpm; usa a soma das durações declaradas.
    hint = 0.0
    for c in clips:
        if c.get("duration"):
            hint += float(c["duration"])
        elif c.get("beats") and plan.get("bpm"):
            hint += float(c["beats"]) * 60.0 / float(plan["bpm"])
        else:
            hint += 2.0
    plan["_total_hint"] = hint + 5
    beats = beat_grid(plan)
    bpm = plan.get("bpm")
    if beats and args.verbose:
        print(f"grade de batidas ({len(beats)} batidas, bpm={bpm}): "
              f"{[round(b, 2) for b in beats[:12]]}...", file=sys.stderr)

    fg, vout, total_dur, cuts = build_filtergraph(plan, clips, beats)
    out = args.output or plan.get("output") or "out.mp4"

    cmd = ["ffmpeg", "-y"]
    for c in clips:
        cmd += ["-i", c["file"]]
    audio_idx = None
    if audio:
        if not os.path.exists(audio):
            raise FileNotFoundError(f"áudio não encontrado: {audio}")
        audio_idx = len(clips)
        cmd += ["-i", audio]
    cmd += ["-filter_complex", fg,
            "-map", f"[{vout}]",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
            "-pix_fmt", "yuv420p", "-movflags", "+faststart"]
    if audio_idx is not None:
        cmd += ["-map", f"{audio_idx}:a", "-c:a", "aac", "-b:a", "160k",
                "-t", f"{total_dur:.4f}",
                "-af", f"afade=t=out:st={max(0, total_dur - 1.0):.4f}:d=1.0"]
    cmd += [out]

    if args.dry_run:
        print(" ".join(cmd))
        print(f"# duração total estimada: {total_dur:.2f}s | cortes em: {cuts}")
        return

    run(cmd, args.verbose)
    size = os.path.getsize(out)
    print(json.dumps({"output": out, "bytes": size, "duration_s": total_dur,
                      "cuts_s": cuts, "clips": len(clips),
                      "transitions": [c.get("transition_in", "cut") for c in clips[1:]],
                      "resolution": f"{plan.get('width', DEFAULT_WIDTH)}x"
                                    f"{plan.get('height', DEFAULT_HEIGHT)}",
                      "fps": plan.get("fps", DEFAULT_FPS),
                      "audio": bool(audio)}, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
