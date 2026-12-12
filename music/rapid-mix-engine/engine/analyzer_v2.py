#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — analyzer v2 (Fase B do PLANO-FASES.md).

Estende audio_analysis.analisar() (método do Audio Notebook) com:
  B1 — classificação por CONTEÚDO (vocal / instrumental / musica_completa /
       desconhecido), com grau de confiança. Nunca inventa: confiança
       abaixo do limiar -> "desconhecido" + motivo. O nome do arquivo é
       só um palpite inicial, nunca a decisão.
  B2 — VAD por aproximação (energia por quadro + YIN) + mapa de regiões
       de voz/silêncio.
  B3 — estrutura por energia/onsets (intro / cheio / breakdown / outro)
       + regiões de silêncio.
  B4 — fase e compatibilidade mono (correlação L×R, fold-down mono).
  B5 — energia por banda (9 bandas) + mascaramento vocal x beat.
  B6 — analyze_file(): um único JSON completo por arquivo.

Tudo gratuito e local: librosa + numpy + scipy + soundfile + pyloudnorm.
R$ 0. Nenhuma classificação é afirmada sem medição.
"""
import json
import math
import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
STUDIO = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, STUDIO)

from audio_analysis import analisar  # noqa: E402

import librosa  # noqa: E402
import soundfile as sf  # noqa: E402

BANDS = [(20, 60), (60, 120), (120, 250), (250, 500), (500, 1000),
         (1000, 2000), (2000, 4000), (4000, 8000), (8000, 16000)]
BAND_NAMES = ["20-60", "60-120", "120-250", "250-500", "500-1000",
              "1-2k", "2-4k", "4-8k", "8-16k"]
CONF_THRESHOLD = 0.60


def _db(x):
    return 20 * math.log10(float(x) + 1e-12)


def band_energy(y_mono, sr):
    """Energia por banda (FFT com janela Hann): % e dBFS RMS por banda."""
    n = len(y_mono)
    win = np.hanning(n)
    spec = np.abs(np.fft.rfft(y_mono * win)) ** 2
    freqs = np.fft.rfftfreq(n, 1 / sr)
    total = float(np.sum(spec)) + 1e-20
    out = {}
    for (lo, hi), name in zip(BANDS, BAND_NAMES):
        m = (freqs >= lo) & (freqs < hi)
        e = float(np.sum(spec[m]))
        out[name] = {"pct": round(e / total * 100, 2),
                     "dbfs": round(_db(math.sqrt(e / max(np.sum(m), 1)) / (n / 2) * 2) - 3.0, 1)}
    return out


def _band_pct(band_dict, name):
    return band_dict.get(name, {}).get("pct", 0.0)


def classify(base, y_mono, sr, bands):
    """Classificação por conteúdo. Devolve (kind, confidence, reasons).
    Regra: confiança < CONF_THRESHOLD -> 'desconhecido' + motivo.

    Calibração contra arquivos REAIS conhecidos (2026-12-10):
      vocal-mix DissHavoc: banda vocal (250 Hz-4 kHz) 86,0%, sub 0,0%
      beat oficial DissHavoc: banda vocal 9,7%, sub 65,3%
    Os dois discriminadores mais fortes são a banda vocal (voz concentra
    energia em 250 Hz-4 kHz) e o sub (beat domina 20-60 Hz). Synths com
    pitch e hats imitam f0/centroide/sibilância — por isso esses têm peso
    menor e a banda vocal é graduada, não binária. musica_completa só
    quando v_score >= 0,6 E i_score >= 0,6."""
    reasons = []
    f0 = base.get("pitchMedianHz")
    voiced_std = base.get("pitchStdCents")
    centroid = base.get("spectralCentroidHz") or 0
    sibil = base.get("sibilanceRatio") or 0
    sub = _band_pct(bands, "20-60")
    vocal_band = (_band_pct(bands, "250-500") + _band_pct(bands, "500-1000")
                  + _band_pct(bands, "1-2k") + _band_pct(bands, "2-4k"))
    low_band = (_band_pct(bands, "20-60") + _band_pct(bands, "60-120")
                + _band_pct(bands, "120-250"))
    # --- escore vocal (0..1): banda vocal graduada + pitch + sibilância ---
    v_score = 0.40 * max(0.0, min(1.0, (vocal_band - 15.0) / 35.0))
    if f0 and 80 <= f0 <= 400:
        v_score += 0.20
    if sibil > 0.05:
        v_score += 0.15
    if 1200 <= centroid <= 4000:
        v_score += 0.15
    if sub < 10:
        v_score += 0.10
    reasons.append(f"banda vocal 250 Hz-4 kHz {vocal_band:.1f}% · sub {sub:.1f}%")
    # --- escore instrumental: sub dominante + grave baixo + percussão ---
    i_score = 0.0
    if sub > 20:
        i_score += 0.40
    if low_band > 50:
        i_score += 0.20
    if base.get("crestFactorDb", 0) > 8:
        i_score += 0.10
    if base.get("bpm") and (base.get("bpmConfidence") or 0) > 0.5:
        i_score += 0.15
    if voiced_std is not None and voiced_std > 1000:
        i_score += 0.15
    reasons.append(f"grave baixo 20-250 Hz {low_band:.1f}% · crest "
                   f"{base.get('crestFactorDb')} dB")
    # --- decisão ---
    if v_score >= 0.6 and i_score >= 0.6:
        kind, conf = "musica_completa", round(min(v_score, i_score), 2)
    elif v_score >= i_score:
        kind, conf = "vocal", round(v_score, 2)
    else:
        kind, conf = "instrumental", round(i_score, 2)
    if conf < CONF_THRESHOLD:
        return "desconhecido", conf, reasons + [
            f"confiança máxima {conf} < limiar {CONF_THRESHOLD} — sem classificação"]
    return kind, conf, reasons


def vad_map(y_mono, sr, frame_s=0.05):
    """Mapa de regiões voz/silêncio por energia por quadro + taxa de
    cruzamento por zero (ZCR). Voz tem ZCR baixo (harmônica) e energia
    sustentada; ruído tem ZCR alto. Sem YIN aqui (o YIN já roda em
    analisar()) — VAD rápido e suficiente p/ localizar frases e pausas.
    Devolve lista de {start, end, type} com tempos em segundos."""
    hop = int(frame_s * sr)
    n = max(1, len(y_mono) // hop)
    frames = y_mono[: n * hop].reshape(n, hop)
    rms = np.sqrt(np.mean(frames ** 2, axis=1) + 1e-20)
    rms_db = 20 * np.log10(rms + 1e-12)
    # ZCR por quadro (vetorizado)
    zcr = np.mean(np.abs(np.diff(np.signbit(frames), axis=1)), axis=1)
    zcr_med = float(np.median(zcr))
    is_voice = (rms_db > -50) & ((zcr < zcr_med * 1.2) | (rms_db > -35))
    # funde gaps < 0.3 s e descarta regiões < 0.15 s
    regions = []
    i = 0
    while i < n:
        kind = bool(is_voice[i])
        j = i
        while j < n and bool(is_voice[j]) == kind:
            j += 1
        regions.append([i * frame_s, j * frame_s, kind])
        i = j
    merged = []
    for r in regions:
        if merged and merged[-1][2] == r[2] and r[0] - merged[-1][1] < 0.3:
            merged[-1][1] = r[1]
        else:
            merged.append(list(r))
    out = []
    for s, e, kind in merged:
        if e - s < 0.15:
            continue
        out.append({"start": round(s, 2), "end": round(e, 2),
                    "type": "voice" if kind else "silence"})
    return out


def structure(y_mono, sr):
    """Segmentação por energia (janelas de 2 s, filtro mediano, merge de
    trechos < 8 s): intro / cheio / breakdown / outro + regiões de
    silêncio. Rótulo ESTIMATIVA — validar por escuta."""
    win = 2 * sr
    n = max(1, len(y_mono) // win)
    frames = y_mono[: n * win].reshape(n, win)
    rms_db = 20 * np.log10(np.sqrt(np.mean(frames ** 2, axis=1)) + 1e-12)
    # filtro mediano (janela 5) p/ suavizar flutuações
    k = 5
    pad = k // 2
    rp = np.pad(rms_db, pad, mode="edge")
    sm = np.array([np.median(rp[i:i + k]) for i in range(n)])
    med = float(np.median(sm))
    q75 = float(np.percentile(sm, 75))
    q25 = float(np.percentile(sm, 25))
    # silêncio: janelas abaixo de -60 dBFS
    sil = []
    i = 0
    while i < n:
        if rms_db[i] < -60:
            j = i
            while j < n and rms_db[j] < -60:
                j += 1
            if j - i >= 1:
                sil.append({"start": float(i * 2), "end": float(j * 2)})
            i = j
        else:
            i += 1
    # segmentos por faixa de nível (mudança de patamar)
    def band(v):
        if v >= q75:
            return "cheio"
        if v <= q25:
            return "breakdown"
        return "meio"
    labels = [band(v) for v in sm]
    segs = []
    cur, start = labels[0], 0
    for i, lb in enumerate(labels[1:], 1):
        if lb != cur:
            segs.append({"label": cur, "start": float(start * 2), "end": float(i * 2)})
            cur, start = lb, i
    segs.append({"label": cur, "start": float(start * 2), "end": float(n * 2)})
    # funde segmentos curtos (< 8 s) no vizinho anterior
    merged = []
    for s in segs:
        if merged and s["end"] - s["start"] < 8:
            merged[-1]["end"] = s["end"]
        else:
            merged.append(dict(s))
    labeled = []
    for k, s in enumerate(merged):
        if k == 0 and sm[0] < med:
            name = "intro"
        elif k == len(merged) - 1 and sm[-1] < med:
            name = "outro"
        else:
            name = s["label"]
        idx = slice(int(s["start"] / 2), max(int(s["start"] / 2) + 1, int(s["end"] / 2)))
        labeled.append({"start": s["start"], "end": s["end"], "label": name,
                        "level_db": round(float(np.mean(rms_db[idx])), 1)})
    return {"segments": labeled, "silence_regions": sil,
            "median_level_db": round(med, 1), "note": "ESTIMATIVA por energia — validar por escuta"}


def phase_mono(path):
    """Correlação L×R e perda no fold-down mono. Devolve dict com flag."""
    y, sr = sf.read(path, always_2d=True)
    if y.shape[1] < 2:
        return {"channels": 1, "correlation": 1.0, "mono_loss_db": 0.0,
                "flag": None, "note": "mono — sem fase a verificar"}
    y = y.astype(np.float64)
    l, r = y[:, 0], y[:, 1]
    corr = float(np.corrcoef(l, r)[0, 1]) if np.std(l) > 0 and np.std(r) > 0 else 1.0
    mono = (l + r) / 2
    rms_st = float(np.sqrt(np.mean(y ** 2)))
    rms_mo = float(np.sqrt(np.mean(mono ** 2)))
    loss = round(20 * math.log10(rms_st / (rms_mo + 1e-20)), 2) if rms_mo > 0 else 0.0
    flag = None
    if corr < 0.3:
        flag = "correlação < 0,3 — revisar fase antes de entregar"
    elif loss > 3.0:
        flag = "perda mono > 3 dB — cancelamento relevante"
    return {"channels": 2, "correlation": round(corr, 4),
            "mono_loss_db": loss, "flag": flag}


def masking(vocal_bands, beat_bands, threshold_pct=25.0):
    """Bandas em conflito: os dois com energia relativa alta ao mesmo tempo."""
    out = []
    for name in BAND_NAMES:
        v = _band_pct(vocal_bands, name)
        b = _band_pct(beat_bands, name)
        if v > threshold_pct and b > threshold_pct:
            out.append({"band": name, "vocal_pct": v, "beat_pct": b,
                        "action": "EQ corretiva NA VOZ nesta banda"})
    return out


def analyze_file(path):
    """Análise completa de um arquivo: base (Audio Notebook) + B1..B5."""
    base = analisar(path)
    y_st, sr = sf.read(path, always_2d=True)
    y_st = y_st.astype(np.float64)
    y_mono = np.mean(y_st, axis=1) if y_st.shape[1] > 1 else y_st[:, 0]
    # downsample p/ 22050 p/ VAD/estrutura (velocidade)
    if sr > 22050:
        step = sr // 22050
        y_ds = y_mono[::step]
        sr_ds = sr // step
    else:
        y_ds, sr_ds = y_mono, sr
    bands = band_energy(y_mono, sr)
    kind, conf, reasons = classify(base, y_mono, sr, bands)
    base["kind"] = kind
    base["kindSource"] = "content"
    base["kindConfidence"] = conf
    base["kindReasons"] = reasons
    base["bands"] = bands
    base["vad"] = vad_map(y_ds, sr_ds)
    base["structure"] = structure(y_ds, sr_ds)
    base["phase"] = phase_mono(path)
    return base


if __name__ == "__main__":
    for p in sys.argv[1:]:
        print(json.dumps(analyze_file(p), indent=2, ensure_ascii=False))
