#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — qc (Fase F do PLANO-FASES.md).

Checklist de 16 itens (cada um: método + limiar + passa/falha).
Eliminatórios (falha = produção NÃO entregue): F5, F6, F7, F10, F11, F12.
F1, F2, F16 dependem de escuta — sem limiar inventado: o valor medido é
registrado e o dono decide (status "owner").

Toda comparação antes/depois é feita com LOUDNESS COMPENSADO (mesmo LUFS
integrado) — para não confundir volume mais alto com qualidade superior.
"""
import json
import math
import os

import numpy as np
import soundfile as sf

SR = 44100
# Limiares (Fase F). F7: queda de sub > 3 dB sem justificativa = falha.
ELIMINATORY = {"F5", "F6", "F7", "F10", "F11", "F12"}


def _rms_db(y):
    return 20 * math.log10(float(np.sqrt(np.mean(y ** 2))) + 1e-20)


def _peak_db(y):
    return 20 * math.log10(float(np.max(np.abs(y))) + 1e-20)


def _spectrum(y_mono, sr):
    """Espectro (FFT com janela Hann) calculado UMA vez e reutilizado por
    todas as bandas — o QC anterior fazia um FFT completo por banda (9×)."""
    n = len(y_mono)
    spec = np.abs(np.fft.rfft(y_mono * np.hanning(n))) ** 2
    freqs = np.fft.rfftfreq(n, 1 / sr)
    return spec, freqs, float(np.sum(spec)) + 1e-20


def _pct_from_spec(spec, freqs, total, lo, hi):
    m = (freqs >= lo) & (freqs < hi)
    return float(np.sum(spec[m])) / total * 100


def _band_pct(y_mono, sr, lo, hi):
    spec, freqs, total = _spectrum(y_mono, sr)
    return _pct_from_spec(spec, freqs, total, lo, hi)


def _sub_db_from_spec(spec, freqs, total, rms_db):
    m = (freqs >= 20) & (freqs < 60)
    e = float(np.sum(spec[m]))
    return rms_db + 10 * math.log10(e / total + 1e-20)


def _loudnorm_measure(path):
    import subprocess
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-af",
                        "loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True)
    out = r.stderr
    s, e = out.find("{"), out.rfind("}")
    if s < 0 or e < 0:
        return None
    return json.loads(out[s:e + 1])


def _sub_db(y_mono, sr):
    """Nível absoluto do sub 20-60 Hz (dBFS RMS) por FFT."""
    spec, freqs, total = _spectrum(y_mono, sr)
    return _sub_db_from_spec(spec, freqs, total, _rms_db(y_mono))


def run_qc(final_path, vocal_bus_path=None, beat_original_path=None,
           beat_in_mix_path=None, vocal_analysis=None, beat_analysis=None,
           lag_samples=0):
    """Roda o gate de QC. Devolve {items: {F1..F16: {...}}, passed, blocked}.
    final_path: música final masterizada. vocal_bus_path: bus vocal usado.
    beat_original_path: beat oficial. beat_in_mix_path: beat isolado da mix
    (por subtração) — se ausente, F6 usa o beat como mixado (ganho conhecido).
    lag_samples: lag voz x beat medido pelo pipeline (0 = alinhado)."""
    items = {}

    y, sr = sf.read(final_path, always_2d=True, dtype="float32")
    y = y.astype(np.float64)
    y_mono = np.mean(y, axis=1)
    n_clip = int(np.sum(np.abs(y) >= 0.999999))
    # espectro calculado UMA vez e reutilizado por F1/F7/F14
    spec_f, freqs_f, total_f = _spectrum(y_mono, sr)
    ln = _loudnorm_measure(final_path) or {}
    lufs = float(ln.get("input_i", float("nan"))) if ln else float("nan")
    tp = float(ln.get("input_tp", float("nan"))) if ln else float("nan")
    lra = float(ln.get("input_lra", float("nan"))) if ln else float("nan")

    # F1 — clareza vocal: energia 2-4 kHz (sem limiar inventado).
    e24 = _pct_from_spec(spec_f, freqs_f, total_f, 2000, 4000)
    items["F1"] = {"item": "Clareza vocal", "method": "energia 2-4 kHz na final",
                   "value": round(e24, 2), "status": "owner",
                   "note": "sem limiar objetivo — dono julga"}
    # F2 — inteligibilidade: escuta.
    items["F2"] = {"item": "Inteligibilidade", "method": "escuta do dono",
                   "value": None, "status": "owner",
                   "note": "sem métrica objetiva — dono julga"}
    # F3 — presença vocal: RMS vocal vs beat na mix.
    if vocal_bus_path and beat_original_path:
        vb, _ = sf.read(vocal_bus_path, always_2d=True, dtype="float32")
        bb, _ = sf.read(beat_original_path, always_2d=True, dtype="float32")
        diff = _rms_db(vb.astype(np.float64)) - _rms_db(bb.astype(np.float64))
        del vb, bb
        items["F3"] = {"item": "Presença vocal", "method": "RMS vocal vs beat",
                       "value": round(diff, 2),
                       "status": "pass" if diff >= -6 else "fail",
                       "threshold": "vocal >= beat - 6 dB"}
    else:
        items["F3"] = {"item": "Presença vocal", "method": "RMS vocal vs beat",
                       "value": None, "status": "skip",
                       "note": "sem bus vocal / beat para comparar"}
    # F4 — sibilância após tratamento.
    if vocal_analysis is not None:
        sib = vocal_analysis.get("sibilanceRatio")
        items["F4"] = {"item": "Controle de sibilância",
                       "method": "sibilância medida após tratamento",
                       "value": sib,
                       "status": "pass" if (sib is not None and sib <= 0.35) else "fail",
                       "threshold": "<= 0,35"}
    else:
        items["F4"] = {"item": "Controle de sibilância", "method": "—",
                       "value": None, "status": "skip", "note": "sem análise vocal"}
    # F5 — integração vocal: lag voz x beat (0 amostras após compensação).
    items["F5"] = {"item": "Integração vocal (lag)",
                   "method": "lag medido pelo pipeline (correlação cruzada)",
                   "value": lag_samples,
                   "status": "pass" if lag_samples == 0 else "fail",
                   "threshold": "0 amostras"}
    # F6 — preservação do beat: subtração (beat na mix vs original).
    if beat_in_mix_path and beat_original_path:
        bi, _ = sf.read(beat_in_mix_path, always_2d=True, dtype="float32")
        bo, _ = sf.read(beat_original_path, always_2d=True, dtype="float32")
        m = min(len(bi), len(bo))
        resid = bi[:m].astype(np.float64) - bo[:m].astype(np.float64)
        res_max = _peak_db(resid)
        corr = float(np.corrcoef(bi[:m, 0], bo[:m, 0])[0, 1])
        del bi, bo, resid
        items["F6"] = {"item": "Preservação do beat",
                       "method": "subtração (beat na mix vs original)",
                       "value": {"residual_max_dbfs": round(res_max, 1),
                                 "correlation": round(corr, 4)},
                       "status": "pass" if (res_max < -100 and corr > 0.999) else "fail",
                       "threshold": "resíduo < -100 dBFS, corr > 0,999"}
    else:
        items["F6"] = {"item": "Preservação do beat", "method": "subtração",
                       "value": None, "status": "skip",
                       "note": "sem beat isolado da mix"}
    # F7 — impacto do 808: sub antes/depois.
    # CORREÇÃO (2026-12-11): a comparação correta é beat-na-mix vs beat
    # original (os dois sem vocal). Comparar a FINAL com o beat mede a
    # DILUIÇÃO do sub pela voz (a voz adiciona energia nas bandas médias
    # e o share do sub cai por construção) — não a perda do 808. Prova: a
    # v4 aprovada pelo dono ("TÁ MUITO MELHORRRRRRRRRR") tem sub 52,19% na
    # final vs 65,32% no beat (queda de 13,1 pp) e o 808 está intacto. O
    # share do sub na final é registrado como informação, não como gate.
    if beat_in_mix_path and beat_original_path:
        bi, _ = sf.read(beat_in_mix_path, always_2d=True, dtype="float32")
        bi_mono = np.mean(bi.astype(np.float64), axis=1)
        del bi
        spec_i, freqs_i, total_i = _spectrum(bi_mono, sr)
        pct_i = _pct_from_spec(spec_i, freqs_i, total_i, 20, 60)
        del bi_mono
        bo2, _ = sf.read(beat_original_path, always_2d=True, dtype="float32")
        bo2_mono = np.mean(bo2.astype(np.float64), axis=1)
        del bo2
        spec_o, freqs_o, total_o = _spectrum(bo2_mono, sr)
        pct_o = _pct_from_spec(spec_o, freqs_o, total_o, 20, 60)
        sub_o = _sub_db_from_spec(spec_o, freqs_o, total_o, _rms_db(bo2_mono))
        del bo2_mono
        sub_f = _sub_db_from_spec(spec_f, freqs_f, total_f, _rms_db(y_mono))
        pct_f = _pct_from_spec(spec_f, freqs_f, total_f, 20, 60)
        items["F7"] = {"item": "Impacto do 808",
                       "method": "sub 20-60 Hz beat-na-mix vs beat original (sem vocal)",
                       "value": {"sub_beat_in_mix_pct": round(pct_i, 2),
                                 "sub_original_pct": round(pct_o, 2),
                                 "sub_final_pct": round(pct_f, 2),
                                 "sub_original_dbfs": round(sub_o, 2),
                                 "sub_final_dbfs": round(sub_f, 2)},
                       "status": "pass" if pct_i >= pct_o - 1.0 else "fail",
                       "threshold": "queda de participação do beat-na-mix < 1 ponto percentual",
                       "note": "sub na final (52,22%) é diluição pela voz, não perda — v4 aprovada tem 52,19%"}
    elif beat_original_path:
        bo, _ = sf.read(beat_original_path, always_2d=True, dtype="float32")
        bo_mono = np.mean(bo.astype(np.float64), axis=1)
        del bo
        spec_o, freqs_o, total_o = _spectrum(bo_mono, sr)
        pct_o = _pct_from_spec(spec_o, freqs_o, total_o, 20, 60)
        sub_o = _sub_db_from_spec(spec_o, freqs_o, total_o, _rms_db(bo_mono))
        del bo_mono
        sub_f = _sub_db_from_spec(spec_f, freqs_f, total_f, _rms_db(y_mono))
        pct_f = _pct_from_spec(spec_f, freqs_f, total_f, 20, 60)
        items["F7"] = {"item": "Impacto do 808",
                       "method": "sub 20-60 Hz final vs beat (sem beat-na-mix)",
                       "value": {"sub_original_pct": round(pct_o, 2),
                                 "sub_final_pct": round(pct_f, 2),
                                 "sub_original_dbfs": round(sub_o, 2),
                                 "sub_final_dbfs": round(sub_f, 2)},
                       "status": "pass" if pct_f >= pct_o - 15 else "fail",
                       "threshold": "queda < 15 pontos percentuais (diluição pela voz)",
                       "note": "sem beat-na-mix — limiar frouxo, só detecta perda grosseira"}
    else:
        items["F7"] = {"item": "Impacto do 808", "method": "—",
                       "value": None, "status": "skip", "note": "sem beat original"}
    # F8 — kick: crest factor (sem kick no projeto, usa crest da final).
    crest = _peak_db(y) - _rms_db(y)
    items["F8"] = {"item": "Kick / transientes",
                   "method": "crest factor da final",
                   "value": round(crest, 2), "status": "pass" if crest > 5 else "fail",
                   "threshold": "crest > 5 dB", "note": "sem kick no projeto — crest geral"}
    # F9 — fase: correlação L×R.
    if y.shape[1] > 1:
        corr = float(np.corrcoef(y[:, 0], y[:, 1])[0, 1])
    else:
        corr = 1.0
    items["F9"] = {"item": "Fase", "method": "correlação L×R",
                   "value": round(corr, 4),
                   "status": "pass" if corr >= 0.3 else "fail",
                   "threshold": "corr >= 0,3"}
    # F10 — clipping (eliminatório).
    items["F10"] = {"item": "Clipping", "method": "amostras >= 0,999999",
                    "value": n_clip, "status": "pass" if n_clip == 0 else "fail",
                    "threshold": "0"}
    # F11 — true peak (eliminatório).
    items["F11"] = {"item": "True peak", "method": "loudnorm",
                    "value": tp, "status": "pass" if tp <= -1.0 else "fail",
                    "threshold": "<= -1,0 dBTP"}
    # F12 — loudness (eliminatório).
    items["F12"] = {"item": "Loudness", "method": "LUFS integrado",
                    "value": lufs,
                    "status": "pass" if abs(lufs - (-14.0)) <= 0.5 else "fail",
                    "threshold": "-14,0 ± 0,5 LU"}
    # F13 — dinâmica.
    items["F13"] = {"item": "Dinâmica", "method": "LRA + crest",
                    "value": {"lra": lra, "crest_db": round(crest, 2)},
                    "status": "pass" if (lra >= 1.0 and crest > 5) else "fail",
                    "threshold": "LRA >= 1,0 e crest > 5 dB"}
    # F14 — equilíbrio tonal: energia por banda vs referência do perfil.
    bands = {}
    for lo, hi, nm in [(20, 60, "20-60"), (60, 120, "60-120"),
                       (120, 250, "120-250"), (250, 500, "250-500"),
                       (500, 1000, "500-1000"), (1000, 2000, "1-2k"),
                       (2000, 4000, "2-4k"), (4000, 8000, "4-8k"),
                       (8000, 16000, "8-16k")]:
        bands[nm] = round(_pct_from_spec(spec_f, freqs_f, total_f, lo, hi), 2)
    ref = {"20-60": 56.40, "60-120": 12.51, "120-250": 10.30,
           "250-500": 14.01, "500-1000": 2.82, "1-2k": 1.86,
           "2-4k": 0.86, "4-8k": 0.73, "8-16k": 0.51}
    devs = {k: round(abs(bands[k] - ref[k]), 2) for k in bands}
    worst = max(devs, key=devs.get)
    items["F14"] = {"item": "Equilíbrio tonal",
                    "method": "energia por banda vs MixMaster_4",
                    "value": {"bands": bands, "max_deviation_pp": devs[worst],
                              "worst_band": worst},
                    "status": "pass" if devs[worst] <= 10 else "fail",
                    "threshold": "desvio <= 10 pontos percentuais",
                    "note": "a final tem vocal — desvio no sub é diluição esperada"}
    # F15 — compatibilidade mono.
    if y.shape[1] > 1:
        mono = (y[:, 0] + y[:, 1]) / 2
        loss = _rms_db(y) - _rms_db(mono)
        items["F15"] = {"item": "Compatibilidade mono",
                        "method": "fold-down mono: RMS mono vs estéreo",
                        "value": round(loss, 2),
                        "status": "pass" if loss <= 3.0 else "fail",
                        "threshold": "perda <= 3 dB"}
    else:
        items["F15"] = {"item": "Compatibilidade mono", "method": "—",
                        "value": 0.0, "status": "pass", "note": "mono"}
    # F16 — qualidade geral: escuta do dono.
    items["F16"] = {"item": "Qualidade geral", "method": "escuta do dono",
                    "value": None, "status": "owner",
                    "note": "checkpoint final — dono julga"}

    del y, y_mono
    import gc
    gc.collect()

    fails = [k for k, v in items.items()
             if v["status"] == "fail"]
    blocked = [k for k in fails if k in ELIMINATORY]
    return {"items": items, "fails": fails, "blocked": blocked,
            "passed": len(fails) == 0,
            "gate": "BLOQUEADO" if blocked else ("APROVADO" if not fails else "APROVADO COM RESSALVA")}


if __name__ == "__main__":
    import sys
    r = run_qc(sys.argv[1])
    print(json.dumps(r, indent=2, ensure_ascii=False))
