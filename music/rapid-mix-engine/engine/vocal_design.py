#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — vocal_design (VOCAL CHAOS parametrizado).

Reutiliza os builders PROVADOS de vocal-chaos/work/build_stems.py
(convolução numpy, delay throws, stutter, rubberband via FFmpeg) sem
copiar o código: importa as funções e parametriza os momentos.

Dois perfis de design:
  - "full": os 10 momentos da DissHavoc (tempos provados, do build_stems.py).
  - "rapid": 3 momentos de maior impacto (M1 throw, M6 cadeia, M10 cauda).
  - "none": sem design (só lead).

derive_moments(): deriva momentos candidatos da análise (VAD + estrutura)
de QUALQUER música — usado quando não há momentos provados. Na validação,
os derivados são comparados com os provados (a derivação precisa achar as
mesmas regiões: intro, pausa, interlúdio, clímax, cauda).

REGRA ABSOLUTA (dono, 2026-12-10 21:55 -03): conteúdo explícito NUNCA é
censurado — nenhum palavrão ou letra é cortado, mutado ou apagado. O design
só ADICIONA camadas/efeitos; o lead permanece bit-idêntico fora da janela
M9 (abertura de filtro, palavras audíveis).
"""
import json
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
STUDIO = os.path.dirname(os.path.dirname(HERE))
CHAOS_WORK = os.path.join(STUDIO, "projects", "disshavoc", "vocal-chaos", "work")
sys.path.insert(0, CHAOS_WORK)

import build_stems as bs  # noqa: E402 — builders provados (não copiados)

SR = 44100

# Momentos PROVADOS da DissHavoc (do build_stems.py main() — tempos exatos).
# Cada momento: {id, type, t0, t1, params}. Tipos: throw, verb, revverb,
# phone, high, low, crush, stutter, shimmer, lead_filter.
FULL_MOMENTS = [
    {"id": "M1", "type": "throw", "t0": 9.00,
     "desc": "intro — delay throw ping-pong (colcheia, 4 taps)",
     "seg": (8.40, 9.00), "spacing": "E8",
     "gains": [0.50, 0.32, 0.20, 0.12], "pans": [-0.6, 0.6, -0.6, 0.6]},
    {"id": "M2", "type": "verb+revverb", "t0": 15.85,
     "desc": "pausa 2,0 s — reverb longo + reverse reverb p/ frase seguinte",
     "seg": (15.05, 15.85), "swell_seg": (17.85, 18.65), "swell_at": 17.85},
    {"id": "M3", "type": "phone", "t0": 59.40,
     "desc": "bridge — voz telefone (300-3400 Hz) + chorus num double",
     "seg": (59.40, 66.00), "source": "v2", "gain": 0.60, "pan": -0.3},
    {"id": "M4", "type": "high", "t0": 81.75,
     "desc": "verso 2 — double agudo +5 semitons, panned L",
     "seg": (81.75, 90.30), "source": "v1", "gain": 0.70, "pan": -0.7},
    {"id": "M5", "type": "verb+crush", "t0": 96.75,
     "desc": "interlúdio — wash de reverb + double lo-fi 8-bit",
     "seg": (96.75, 110.25), "source": "v3", "gain": 0.50, "pan": 0.3},
    {"id": "M6", "type": "throw", "t0": 117.80,
     "desc": "clímax — delay throws em cadeia (semicolcheia)",
     "seg": (117.20, 117.80), "spacing": "S16",
     "gains": [0.45, 0.30, 0.18, 0.10], "pans": [-0.6, 0.6, -0.6, 0.6]},
    {"id": "M6b", "type": "throw", "t0": 122.10,
     "desc": "clímax — delay throws, 5 taps, feedback crescente",
     "seg": (121.50, 122.10), "spacing": "S16",
     "gains": [0.55, 0.38, 0.25, 0.15, 0.08],
     "pans": [-0.6, 0.6, -0.6, 0.6, -0.6]},
    {"id": "M7", "type": "stutter", "t0": 142.55,
     "desc": "clímax — stutter, última sílaba 4x a cada semicolcheia",
     "seg": (142.30, 142.55), "gains": [1.0, 0.7, 0.45, 0.25]},
    {"id": "M8", "type": "low", "t0": 143.05,
     "desc": "clímax — double grave -5 semitons (formante deslocado), panned R",
     "seg": (143.05, 146.60), "source": "v1", "gain": 0.70, "pan": 0.7},
    {"id": "M9", "type": "lead_filter", "t0": 194.15,
     "desc": "final — voz volta filtrada (low-pass abrindo p/ natural)",
     "seg": (194.15, 195.20), "ramp_end": 194.95},
    {"id": "M10", "type": "throw+verb+revverb+shimmer", "t0": 202.00,
     "desc": "cauda a cappella — reverse reverb + shimmer +2st + eco longo",
     "seg": (201.20, 202.00), "verb_seg": (201.00, 202.00),
     "swell_seg": (195.20, 196.00), "swell_at": 195.20,
     "shimmer_seg": (200.50, 202.00)},
]
RAPID_MOMENTS = [m for m in FULL_MOMENTS if m["id"] in ("M1", "M6", "M10")]

# ---------------------------------------------------------------------------
# Momentos V4 — padrão oficial DissHavoc v4 (RELATORIO-v4.md §5).
# NÃO são os momentos do vocal-chaos (M1-M10): a v4 tem a sua própria camada
# de FX — reverb de base contínuo + 8 delay throws + 3 reverb throws +
# automações de volume — sem doubles, stutter, phone ou lead_filter.
# RÓTULOS: os throws D1-D8/R1-R3 são os da v4 §5.2 (tempos exatos).
# ---------------------------------------------------------------------------
V4_BASE_REVERB_DB = -16.0
V4_DELAY_THROWS = [
    {"id": "D1", "type": "throw_v4", "t0": 3.60, "pan": -0.18,
     "desc": "delay throw v4 — fim de frase 3,60 s, pan E 0,18"},
    {"id": "D2", "type": "throw_v4", "t0": 9.15, "pan": -0.18,
     "desc": "delay throw v4 — fim de frase 9,15 s, pan E 0,18"},
    {"id": "D3", "type": "throw_v4", "t0": 13.55, "pan": 0.18,
     "desc": "delay throw v4 — fim de frase 13,55 s, pan D 0,18"},
    {"id": "D4", "type": "throw_v4", "t0": 17.10, "pan": -0.18,
     "desc": "delay throw v4 — fim de frase 17,10 s, pan E 0,18"},
    {"id": "D5", "type": "throw_v4", "t0": 20.55, "pan": 0.18,
     "desc": "delay throw v4 — fim de frase 20,55 s, pan D 0,18"},
    {"id": "D6", "type": "throw_v4", "t0": 24.85, "pan": 0.18,
     "desc": "delay throw v4 — fim de frase 24,85 s, pan D 0,18"},
    {"id": "D7", "type": "throw_v4", "t0": 117.90, "pan": -0.18,
     "desc": "delay throw v4 — fim de frase 117,90 s, pan E 0,18"},
    {"id": "D8", "type": "throw_v4", "t0": 122.25, "pan": 0.18,
     "desc": "delay throw v4 — fim de frase 122,25 s, pan D 0,18"},
]
V4_REVERB_THROWS = [
    {"id": "R1", "type": "verb_throw_v4", "t0": 35.20,
     "desc": "reverb throw v4 — fim da intro -> verso cheio, -14 dB"},
    {"id": "R2", "type": "verb_throw_v4", "t0": 114.50,
     "desc": "reverb throw v4 — entrada do verso B (c.67), -14 dB"},
    {"id": "R3", "type": "verb_throw_v4", "t0": 132.60,
     "desc": "reverb throw v4 — fim de frase no verso B, -14 dB"},
]
V4_VOLUME_AUTOMATIONS = [
    {"id": "ponte", "t0": 97.39, "t1": 111.30, "db": 0.5,
     "desc": "automação de volume v4 — ponte +0,5 dB (rampas 0,3 s)"},
    {"id": "reentrada", "t0": 111.30, "t1": 113.30, "db": 1.0,
     "desc": "automação de volume v4 — reentrada +1,0 dB (rampas 0,3 s)"},
]
V4_MOMENTS = (
    [{"id": "BASE-REV", "type": "base_reverb", "t0": 0.0,
      "desc": "reverb de base v4 — send contínuo -16 dB em toda a voz"}]
    + V4_DELAY_THROWS + V4_REVERB_THROWS + V4_VOLUME_AUTOMATIONS
)
# Parâmetros do throw v4 (RELATORIO-v4.md §5.2): colcheia pontuada @138 BPM,
# feedback 0,32, 4 ecos, lowpass progressivo, 1º eco a -7 dB, fade-out 0,3 s.
V4_THROW = {"feedback": 0.32, "echoes": 4, "first_echo_db": -7.0,
            "fade_out_s": 0.3, "source_s": 0.35, "lowpass_alpha": 0.5}
V4_VERB_THROW = {"level_db": -14.0, "fade_out_s": 0.2, "source_s": 0.40}


def make_v4_ir(dur=1.2, rt60=0.8, sr=SR, seed=7):
    """IR da v3/v4 (RELATORIO-v4.md §5.1, mix_v4.py reverb_ir): sintética
    estéreo, RT60 0,8 s, energia unitária normalizada, 3 early reflections,
    janela de Hann^0,5. NÃO é bs.make_ir() — o builder do vocal-chaos não
    tem early reflections, não normaliza a energia e não aplica janela
    (IR diferente, medida diferente). A IR v4 é reproduzida aqui a partir
    da referência provada (mix_v4.py), não reinventada."""
    from scipy.signal import fftconvolve  # noqa: F401  (só p/ deixar claro o par)
    rng = np.random.default_rng(seed)
    t = np.arange(int(dur * sr)) / sr
    ir = rng.standard_normal((int(dur * sr), 2)) * np.exp(-t * 6.91 / rt60)[:, None]
    ir *= (np.hanning(len(ir)) ** 0.5)[:, None]
    for dly, g in [(0.012, 0.5), (0.031, 0.35), (0.057, 0.22)]:
        k = int(dly * sr)
        ir[k:] += g * ir[:-k] if k < len(ir) else 0
    e = np.sqrt(np.sum(ir ** 2, axis=0))
    return ir / e


def _v4_delay_throw(vocal_bus, t_end, pan, ir_sr=SR):
    """Delay throw v4 (mix_v4.py delay_throw, portado): fonte = últimos 0,35 s
    antes do fim da frase; 4 ecos a cada colcheia pontuada @138 BPM (0,326 s);
    lowpass one-pole (alpha 0,5) progressivo a cada eco; ganho
    feedback^(k-1) * 10^(-7/20); fade-out cosseno 0,3 s; pan por lei de
    balanço (E: direita *= 1+pan; D: esquerda *= 1-pan)."""
    from scipy.signal import lfilter
    D = 60.0 / 138.0 * 0.75
    fb, echoes = V4_THROW["feedback"], V4_THROW["echoes"]
    s0 = int((t_end - V4_THROW["source_s"]) * ir_sr)
    s1 = int(t_end * ir_sr)
    sl = vocal_bus[s0:s1].copy()
    out_len = int((echoes * D + V4_THROW["source_s"]) * ir_sr)
    out = np.zeros((out_len, 2))
    cur = sl.copy()
    for k in range(1, echoes + 1):
        for ch in range(2):
            cur[:, ch] = lfilter([V4_THROW["lowpass_alpha"]],
                                 [1, -V4_THROW["lowpass_alpha"]], cur[:, ch])
        gain = (fb ** (k - 1)) * 10 ** (V4_THROW["first_echo_db"] / 20.0)
        start = int(k * D * ir_sr)
        out[start:start + len(cur)] += cur * gain
    f = int(V4_THROW["fade_out_s"] * ir_sr)
    ramp = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f))
    out[-f:] *= ramp[:, None]
    if pan < 0:
        out[:, 1] *= (1 + pan)
    elif pan > 0:
        out[:, 0] *= (1 - pan)
    return out


def _v4_reverb_throw(vocal_bus, t_end, ir, sr=SR):
    """Reverb throw v4 (mix_v4.py, portado): fonte = últimos 0,40 s antes do
    fim da frase, convoluída com a IR da base, nível -14 dB, fade-out 0,2 s."""
    from scipy.signal import fftconvolve
    s0 = int((t_end - V4_VERB_THROW["source_s"]) * sr)
    s1 = int(t_end * sr)
    sl = vocal_bus[s0:s1].copy()
    tail = np.zeros((len(sl) + len(ir) - 1, 2))
    for ch in range(2):
        tail[:, ch] = fftconvolve(sl[:, ch], ir[:, ch], mode="full")
    tail *= 10 ** (V4_VERB_THROW["level_db"] / 20.0)
    f = int(V4_VERB_THROW["fade_out_s"] * sr)
    ramp = 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, f))
    tail[-f:] *= ramp[:, None]
    return tail


def build_v4_design(vocal_st, bpm=138.0, sr=SR):
    """Constrói a camada de FX do padrão v4 sobre o vocal estéreo (já afinado
    via Mid, quando o perfil pede). Segue mix_v4.py passo a passo:
      1. vocal_bus = vocal * +1,5 dB (D5) + automações (ponte +0,5 dB,
         reentrada +1,0 dB, rampas 0,3 s). SEM DROP — o palavrão em
         110,43-111,30 s fica intacto (auditoria de correlação no retorno).
      2. fx_bus = reverb de base contínuo (-16 dB, IR v4) + 8 delay throws
         + 3 reverb throws.
    Reutiliza bs.place / bs.fade / bs.t2s onde a montagem é a mesma do
    vocal-chaos; o modelo de throw e a IR são os da v4 (diferentes dos
    builders do vocal-chaos — ver make_v4_ir / _v4_delay_throw).
    Devolve (vocal_bus, fx_bus, timings, audit)."""
    import time
    from scipy.signal import fftconvolve
    timings = {}
    audit = {"throws": {}, "base_reverb_db": V4_BASE_REVERB_DB}
    n = len(vocal_st)
    t0 = time.perf_counter()
    vocal_bus = vocal_st * 10 ** (1.5 / 20.0)
    auto = np.ones(n)
    for a in V4_VOLUME_AUTOMATIONS:
        g = 10 ** (a["db"] / 20.0)
        ia, ib = int(a["t0"] * sr), int(a["t1"] * sr)
        r = int(0.3 * sr)
        auto[ia:ib] *= g
        auto[ia - r:ia] *= np.linspace(1.0, g, r) if ia >= r else np.linspace(1.0, g, ia)
        auto[ib:ib + r] *= np.linspace(g, 1.0, r)
    vocal_bus *= auto[:, None]
    timings["automations"] = round(time.perf_counter() - t0, 2)

    t0 = time.perf_counter()
    ir = make_v4_ir(sr=sr)
    fx_bus = np.zeros_like(vocal_bus)
    wet = np.zeros_like(vocal_bus)
    for ch in range(2):
        wet[:, ch] = fftconvolve(vocal_bus[:, ch], ir[:, ch], mode="full")[:n]
    fx_bus += wet * 10 ** (V4_BASE_REVERB_DB / 20.0)
    timings["base_reverb"] = round(time.perf_counter() - t0, 2)

    t0 = time.perf_counter()
    for m in V4_DELAY_THROWS:
        th = _v4_delay_throw(vocal_bus, m["t0"], m["pan"], sr)
        a = int(m["t0"] * sr)
        fx_bus[a:a + len(th)] += th
        seg = fx_bus[a:a + int(1.4 * sr)]
        dry = vocal_bus[int((m["t0"] - 0.35) * sr):a]
        audit["throws"][m["id"]] = {
            "type": "delay", "t_end": m["t0"], "pan": m["pan"],
            "fx_peak": round(float(np.abs(seg).max()), 4),
            "dry_peak": round(float(np.abs(dry).max()), 4),
            "rel_db": round(float(20 * np.log10(np.abs(seg).max() / np.abs(dry).max())), 1),
        }
    timings["delay_throws"] = round(time.perf_counter() - t0, 2)

    t0 = time.perf_counter()
    for m in V4_REVERB_THROWS:
        tail = _v4_reverb_throw(vocal_bus, m["t0"], ir, sr)
        a = int(m["t0"] * sr)
        fx_bus[a:a + len(tail)] += tail
        seg = fx_bus[a:a + int(1.6 * sr)]
        dry = vocal_bus[int((m["t0"] - 0.40) * sr):a]
        audit["throws"][m["id"]] = {
            "type": "reverb", "t_end": m["t0"], "level_db": -14,
            "fx_peak": round(float(np.abs(seg).max()), 4),
            "dry_peak": round(float(np.abs(dry).max()), 4),
            "rel_db": round(float(20 * np.log10(np.abs(seg).max() / np.abs(dry).max())), 1),
        }
    timings["reverb_throws"] = round(time.perf_counter() - t0, 2)

    # Auditoria do palavrão restaurado (v4 §9): vocal_bus 110,43-111,30 s vs.
    # vocal de entrada (+1,5 dB D5, +0,5 dB ponte) — correlação esperada ~+1,0.
    a, b = int(110.43 * sr), int(111.30 * sr)
    seg_bus = vocal_bus[a:b].mean(axis=1)
    seg_raw = vocal_st[a:b].mean(axis=1) * 10 ** (1.5 / 20.0) * 10 ** (0.5 / 20.0)
    c = float(np.dot(seg_bus - seg_bus.mean(), seg_raw - seg_raw.mean()) /
              (np.linalg.norm(seg_bus - seg_bus.mean()) *
               np.linalg.norm(seg_raw - seg_raw.mean()) + 1e-30))
    audit["palavrao_corr"] = round(c, 4)
    audit["palavrao_rms_db"] = round(
        float(20 * np.log10(np.sqrt(np.mean(seg_bus ** 2)) + 1e-20)), 2)
    audit["fx_bus_peak"] = round(float(np.abs(fx_bus).max()), 4)
    audit["fx_bus_rms_db"] = round(
        float(20 * np.log10(np.sqrt(np.mean(fx_bus ** 2)) + 1e-20)), 2)
    audit["vocal_bus_peak"] = round(float(np.abs(vocal_bus).max()), 4)
    return vocal_bus, fx_bus, timings, audit


def derive_moments(vocal_analysis, dur_s):
    """Deriva momentos candidatos da análise (VAD + estrutura) de qualquer
    música. Devolve lista de {id, type, t0, desc, confidence, source}.
    Heurística — validar por escuta antes de usar como design final."""
    vad = vocal_analysis.get("vad", [])
    struct = vocal_analysis.get("structure", {}).get("segments", [])
    voice = [r for r in vad if r["type"] == "voice"]
    sil = [r for r in vad if r["type"] == "silence"]
    out = []

    def add(mid, mtype, t0, desc, conf):
        out.append({"id": mid, "type": mtype, "t0": round(float(t0), 2),
                    "desc": desc, "confidence": conf, "source": "derived"})

    if voice:
        add("D1", "throw", voice[0]["end"],
            "fim da 1ª frase (intro) — delay throw", 0.8)
    if sil:
        longest = max(sil, key=lambda r: r["end"] - r["start"])
        if longest["end"] - longest["start"] >= 0.8:
            add("D2", "verb+revverb", longest["start"],
                f"pausa de {longest['end'] - longest['start']:.1f} s — reverb + reverse", 0.7)
    breakdowns = [s for s in struct if s["label"] == "breakdown"]
    if breakdowns:
        b = max(breakdowns, key=lambda s: s["end"] - s["start"])
        add("D5", "verb+crush", b["start"],
            "trecho quieto (breakdown/interlúdio) — wash + lo-fi", 0.6)
    fulls = [s for s in struct if s["label"] == "cheio"]
    if fulls:
        c = max(fulls, key=lambda s: s.get("level_db", -99))
        add("D6", "throw", c["start"] + (c["end"] - c["start"]) * 0.5,
            "meio do trecho cheio (clímax) — delay throws", 0.6)
    if voice:
        add("D9", "lead_filter", voice[-1]["start"],
            "última frase — voz volta filtrada", 0.7)
        add("D10", "throw+verb+revverb+shimmer", voice[-1]["end"],
            "cauda final — eco longo + shimmer", 0.8)
    return out


def build_design(vocal_mono, vocal_stereo, v1_path, v2_path, v3_path,
                 moments, bpm, work_dir, sr=SR, dur_s=None):
    """Constrói os stems de design a partir dos momentos. Devolve
    (stems_dict, timings) — stems_dict: {nome: array estéreo full-length};
    timings: {momento: segundos} (tempo real medido por momento)."""
    import time
    from scipy.signal import butter, sosfiltfilt

    dur_s = dur_s or (len(vocal_mono) / sr)
    n = int(dur_s * sr)
    bs.N = n
    bs.DUR = dur_s
    q = 60.0 / bpm
    e8, s16 = q / 2, q / 4
    spacing_map = {"E8": e8, "S16": s16}
    ir_long = bs.make_ir(2.5, seed=7)
    ir_mid = bs.make_ir(1.6, seed=11)
    stems = {}
    timings = {}

    def timed(mid, fn):
        t0 = time.perf_counter()
        r = fn()
        timings[mid] = round(time.perf_counter() - t0, 2)
        return r

    def seg_mono(a, b):
        return bs.fade(vocal_mono[bs.t2s(a):bs.t2s(b)], 0.02, 0.05)

    for m in moments:
        mid = m["id"]
        if m["type"] == "throw":
            def _do(m=m):
                buf = np.zeros((n, 2))
                seg = seg_mono(*m["seg"])
                sp = spacing_map[m["spacing"]]
                return bs.place(buf, bs.delay_throw(seg, sp, m["gains"], m["pans"]), m["t0"])
            stems[f"throw_{mid}"] = timed(mid, _do)
        elif m["type"] == "verb":
            def _do(m=m):
                buf = np.zeros((n, 2))
                seg = seg_mono(*m["seg"])
                return bs.place(buf, bs.conv_reverb(seg, ir_long) * 0.8, m["t0"])
            stems[f"verb_{mid}"] = timed(mid, _do)
        elif m["type"] == "verb+revverb":
            def _do(m=m):
                buf = np.zeros((n, 2))
                seg = seg_mono(*m["seg"])
                buf = bs.place(buf, bs.conv_reverb(seg, ir_long) * 0.8, m["t0"])
                sseg = seg_mono(*m["swell_seg"])
                rr = bs.conv_revverb(sseg, ir_long)
                i_seg = len(rr) - len(sseg)
                swell = rr[i_seg - bs.t2s(1.2): i_seg]
                buf = bs.place(buf, swell * 0.9, m["swell_at"] - 1.2)
                return buf
            stems[f"verb_{mid}"] = timed(mid, _do)
        elif m["type"] == "verb+crush":
            def _do(m=m):
                buf = np.zeros((n, 2))
                seg = seg_mono(*m["seg"])
                buf = bs.place(buf, bs.conv_reverb(seg, ir_mid) * 0.35, m["t0"])
                src = {"v1": v1_path, "v2": v2_path, "v3": v3_path}[m["source"]]
                cr = bs.ffmpeg_seg(src, m["seg"][0], m["seg"][1] - m["seg"][0],
                                   "acrusher=level_in=1:level_out=1:bits=8:mix=0.8:mode=log,lowpass=f=6000",
                                   os.path.join(work_dir, "_crush.wav"))
                cr = bs.fade(cr, 0.05, 0.05)
                buf = bs.place(buf, bs.pan_stereo(cr * m["gain"], m["pan"]), m["t0"])
                return buf
            stems[f"wash_{mid}"] = timed(mid, _do)
        elif m["type"] == "phone":
            def _do(m=m):
                src = {"v1": v1_path, "v2": v2_path, "v3": v3_path}[m["source"]]
                ph = bs.ffmpeg_seg(src, m["seg"][0], m["seg"][1] - m["seg"][0],
                                   "highpass=f=300,lowpass=f=3400,chorus=0.7:0.9:55:0.4:0.25:2",
                                   os.path.join(work_dir, "_phone.wav"))
                ph = bs.fade(ph, 0.05, 0.05)
                buf = np.zeros((n, 2))
                return bs.place(buf, bs.pan_stereo(ph * m["gain"], m["pan"]), m["t0"])
            stems[f"phone_{mid}"] = timed(mid, _do)
        elif m["type"] in ("high", "low"):
            def _do(m=m):
                src = {"v1": v1_path, "v2": v2_path, "v3": v3_path}[m["source"]]
                if m["type"] == "high":
                    af = "rubberband=pitch=1.3348:formant=preserved"
                else:
                    af = "rubberband=pitch=0.7492:formant=shifted"
                y = bs.ffmpeg_seg(src, m["seg"][0], m["seg"][1] - m["seg"][0], af,
                                  os.path.join(work_dir, f"_{m['type']}.wav"))
                y = bs.fade(y, 0.05, 0.05)
                buf = np.zeros((n, 2))
                return bs.place(buf, bs.pan_stereo(y * m["gain"], m["pan"]), m["t0"])
            stems[f"{m['type']}_{mid}"] = timed(mid, _do)
        elif m["type"] == "stutter":
            def _do(m=m):
                syl = bs.fade(vocal_mono[bs.t2s(m["seg"][0]):bs.t2s(m["seg"][1])], 0.01, 0.01)
                buf = np.zeros((n, 2))
                for k, g in enumerate(m["gains"]):
                    buf = bs.place(buf, bs.pan_stereo(syl * g, 0.0), m["t0"] + k * s16)
                return buf
            stems[f"stutter_{mid}"] = timed(mid, _do)
        elif m["type"] == "throw+verb+revverb+shimmer":
            def _do(m=m):
                buf = np.zeros((n, 2))
                seg = seg_mono(*m["seg"])
                buf = bs.place(buf, bs.delay_throw(seg, e8, [0.50, 0.40, 0.30, 0.22, 0.15, 0.10],
                                                   [-0.6, 0.6, -0.6, 0.6, -0.6, 0.6]), m["t0"])
                vseg = bs.fade(vocal_mono[bs.t2s(m["verb_seg"][0]):bs.t2s(m["verb_seg"][1])], 0.02, 0.02)
                buf = bs.place(buf, bs.conv_reverb(vseg, ir_long) * 0.9, m["t0"])
                sseg = bs.fade(vocal_mono[bs.t2s(m["swell_seg"][0]):bs.t2s(m["swell_seg"][1])], 0.02, 0.02)
                rr = bs.conv_revverb(sseg, ir_long)
                i_seg = len(rr) - len(sseg)
                swell = rr[i_seg - bs.t2s(1.2): i_seg]
                buf = bs.place(buf, swell * 0.9, m["swell_at"] - 1.2)
                sh = bs.ffmpeg_seg(v1_path, m["shimmer_seg"][0],
                                   m["shimmer_seg"][1] - m["shimmer_seg"][0],
                                   "rubberband=pitch=1.1225:formant=preserved",
                                   os.path.join(work_dir, "_shimmer.wav"))
                sh = bs.fade(sh, 0.02, 0.05)
                buf = bs.place(buf, bs.pan_stereo(sh * 0.65, 0.0), m["shimmer_seg"][0])
                return buf
            stems[f"tail_{mid}"] = timed(mid, _do)
        elif m["type"] == "lead_filter":
            # M9 não é stem: é edição do lead (retornada separadamente).
            timings[mid] = 0.0
            stems[f"leadfilter_{mid}"] = None
    return stems, timings


def apply_lead_filter(lead_stereo, moment, sr=SR):
    """Aplica a abertura de filtro M9 ao lead (lowpass abrindo p/ natural).
    Fora da janela, o lead permanece bit-idêntico."""
    from scipy.signal import butter, sosfiltfilt
    a, b = bs.t2s(moment["seg"][0]), bs.t2s(moment["seg"][1])
    sos = butter(4, 1200, btype="lowpass", fs=sr, output="sos")
    ramp = np.linspace(0, 1, bs.t2s(moment["ramp_end"]) - bs.t2s(moment["seg"][0]))
    out = lead_stereo.copy()
    for ch in range(2):
        seg = lead_stereo[a:b, ch]
        seg_lp = sosfiltfilt(sos, seg)
        o = seg.copy()
        o[: len(ramp)] = seg_lp[: len(ramp)] * (1 - ramp) + seg[: len(ramp)] * ramp
        o[len(ramp):] = seg[len(ramp):]
        out[a:b, ch] = o
    return out
