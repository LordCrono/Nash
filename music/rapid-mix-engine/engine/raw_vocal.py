#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — raw_vocal (FASE B, FRENTE 2).

Tratamento de vocal CRU como etapa do pipeline (intake -> treat ->
analyze -> ... -> mix). Adaptação das funções reutilizáveis de
sessions/disshavoc-vocal/work/treat_vocal.py (FASE 1, cadeia NASH VOCAL
SIGNATURE v1.0) para UM vocal genérico, com parâmetros vindos do perfil.

Cadeia (ordem fixa, NASH VOCAL SIGNATURE §3):
  mono -> afftdn nr=12 nf=-50 -> x42-autotune (corr/filter do perfil,
  escala Am 22) -> cadeia seca (HP 80 Hz, cortes 300/900 Hz, comp 4:1,
  de-esser -5 dB @ 6,5 kHz, presença +4 dB @ 5 kHz — parâmetros do perfil)
  -> medir lag por correlação cruzada -> compensar latência -> estéreo.

COEXISTÊNCIA COM A ETAPA TUNE (decisão FRENTE 2 — documentada):
  a etapa `tune` do rapid_mix.py aplica Auto-Tune via Mid no vocal de
  entrada quando o perfil pede (approved-v4: corr 0,95/filter 0,05).
  Quando --raw-vocal é usado, o tratamento JÁ aplica a afinação do perfil
  (corr/filter do perfil, no mono). Para vocal cru dual-mono (L==R, como
  as faixas da DissHavoc — verificado em lr_corr_raw), o mono É o Mid:
  afinar o mono = afinar o Mid. Aplicar o tune de novo por cima seria
  afinação dupla — por isso o rapid_mix.py PULA a etapa tune quando
  --raw-vocal está ativo, e registra o pulo no relatório (tune_skipped).
  A afinação acontece UMA vez, no tratamento. Se o vocal cru NÃO for
  dual-mono (lr_corr_raw < 0,99), o fato é registrado como aviso em
  `info["warnings"]` — a extração de mono segue o procedimento da FASE 1,
  mas a imagem estéreo original se perde (limitação documentada).

Resolução dos parâmetros de afinação (por perfil):
  - perfil com `tuning` (approved, artísticos): usa corr/filter/bias/
    tuning dele. A escala do approved é "measured" — resolve para Am (22),
    a escala medida na FASE 1 (confiança 0,619; mediana ~214 Hz ≈ A3),
    registrada em `scale_resolved_from`.
  - perfil com `mid_tune` e sem `tuning` (approved-v4): usa corr/filter/
    bias/tuning do mid_tune (0,95/0,05) — a afinação do perfil, aplicada
    uma única vez aqui, em vez de via Mid no vocal-mix.
  - nunca os dois: uma única chamada ao lv2file por vocal.

Latência: afftdn + x42-autotune atrasam o áudio (~49 ms somados na
FASE 1). O lag total é medido por correlação cruzada contra o mono
original, removido do início e o fim completado com silêncio até a
duração exata em amostras. Esperado após compensação: 0 amostras.

Tudo R$ 0 (FFmpeg 8 + x42-autotune + lv2file, locais). Se o lv2file
faltar ou falhar, levanta RuntimeError — o pipeline PARA, nunca entrega
um vocal dizendo que tratou sem ter tratado.
"""
import json
import math
import os
import subprocess
import time

import numpy as np
import soundfile as sf

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STUDIO = os.path.dirname(ROOT)

LV2FILE = os.path.join(STUDIO, "build", "lv2file", "lv2file")
FAT1_URI = "http://gareus.org/oss/lv2/fat1#scales"
VENV_PY = os.path.join(STUDIO, ".venv", "bin", "python")
MEASURE_PITCH = os.path.join(STUDIO, "sessions", "disshavoc-vocal",
                            "work", "measure_pitch.py")
SR = 44100


def _run(cmd, err_prefix="comando falhou"):
    p = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       text=True)
    if p.returncode != 0:
        raise RuntimeError(f"{err_prefix} (rc={p.returncode}): "
                           f"{p.stderr[-1200:]}")
    return p


def mono_wav(src, out):
    """Extrai o canal 0 em mono 44,1 kHz 16-bit (treat_vocal.py)."""
    _run(["ffmpeg", "-y", "-v", "error", "-i", src, "-ac", "1", "-ar",
          "44100", "-sample_fmt", "s16", out], "mono falhou")
    return out


def gap_rms_dbfs(path, t0=0.2, t1=1.0):
    """RMS do silêncio da intro (0,2–1,0 s, antes da primeira palavra)."""
    y, sr = sf.read(path, always_2d=True)
    g = y[int(t0 * sr):int(t1 * sr), 0]
    return round(20 * math.log10(float(np.sqrt(np.mean(g ** 2))) + 1e-12), 1)


def measure_lag_samples(ref_path, test_path, t0=30.0, t1=40.0, maxlag_s=0.2):
    """Atraso do teste em relação à referência, em amostras, por correlação
    cruzada numa janela vozeada. >0 = teste atrasado. (treat_vocal.py)"""
    a, sr = sf.read(ref_path, always_2d=True)
    b, _ = sf.read(test_path, always_2d=True)
    a = a[:, 0].astype(np.float64)
    b = b[:, 0].astype(np.float64)
    a = a - a.mean()
    b = b - b.mean()
    s0, s1 = int(t0 * sr), int(t1 * sr)
    n = 1 << 20
    A = np.fft.rfft(a[s0:s1], n=n)
    B = np.fft.rfft(b[s0:s1], n=n)
    cc = np.fft.irfft(np.conj(A) * B)
    maxlag = int(maxlag_s * sr)
    lags = np.concatenate([np.arange(0, maxlag), np.arange(-maxlag, 0)])
    vals = np.concatenate([cc[:maxlag], cc[-maxlag:]])
    return int(lags[int(np.argmax(vals))])


def compensate_latency(in_path, out_path, lag_samples, target_samples,
                       sr=SR):
    """Remove o atraso do início e completa o fim com silêncio, restaurando
    a duração exata em amostras. (treat_vocal.py)"""
    start = lag_samples / sr
    dur = target_samples / sr
    _run(["ffmpeg", "-y", "-v", "error", "-i", in_path,
          "-af", f"atrim=start={start:.6f},asetpts=PTS-STARTPTS,apad,"
                 f"atrim=0:{dur:.6f}",
          "-ac", "1", "-ar", "44100", "-sample_fmt", "s16", out_path],
         "compensação de latência falhou")
    return out_path


def denoise(in_wav, out_wav, nr=12, nf=-50):
    """afftdn — redução de ruído (NASH VOCAL SIGNATURE §3.1)."""
    _run(["ffmpeg", "-y", "-v", "error", "-i", in_wav, "-af",
          f"afftdn=nr={nr}:nf={nf}", "-ac", "1", "-ar", "44100",
          "-sample_fmt", "s16", out_wav], "afftdn falhou")
    return out_wav


def tune_lv2file(in_wav, out_wav, corr=0.7, filt=0.1, bias=0.5,
                 tuning=440, scale=22):
    """x42-autotune via lv2file (treat_vocal.py, parametrizado)."""
    if not os.path.isfile(LV2FILE):
        raise RuntimeError(f"lv2file não encontrado em {LV2FILE} — "
                           "afinação inviável neste ambiente")
    if not os.access(LV2FILE, os.X_OK):
        raise RuntimeError(f"lv2file sem permissão de execução: {LV2FILE}")
    env = dict(os.environ)
    env["LV2_PATH"] = "/usr/lib/lv2"
    p = subprocess.run(
        [LV2FILE, "-i", in_wav, "-o", out_wav,
         "--parameters=mode:0", f"--parameters=tuning:{tuning:g}",
         f"--parameters=bias:{bias:g}", f"--parameters=filter:{filt:g}",
         f"--parameters=corr:{corr:g}", f"--parameters=scale:{scale}",
         FAT1_URI],
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, env=env)
    if p.returncode != 0:
        raise RuntimeError(f"lv2file falhou (rc={p.returncode}): "
                           f"{p.stderr[-1200:]}")
    return out_wav


def dry_chain_filter(dry):
    """Monta o filtro FFmpeg da cadeia seca a partir do dict `dry` do
    perfil. Para o approved (v1.0) reproduz EXATAMENTE o comando da
    FASE 1 (treat_vocal.py §dry_chain)."""
    thr = 10 ** (dry["comp_threshold_db"] / 20)
    mk = 10 ** (dry["comp_makeup_db"] / 20)
    return (
        f"highpass=f={dry['highpass_hz']:g},"
        f"equalizer=f=300:width_type=o:width=1:g={dry['cut_300_db']:g},"
        f"equalizer=f=900:width_type=o:width=1:g={dry['cut_900_db']:g},"
        f"acompressor=threshold={thr:.3f}:ratio={dry['comp_ratio']:g}:"
        f"attack=8:release=80:makeup={mk:.3f},"
        f"equalizer=f={dry['deesser_hz']:g}:width_type=o:width=1:"
        f"g={dry['deesser_db']:g},"
        f"equalizer=f={dry['presence_hz']:g}:width_type=o:width=1:"
        f"g={dry['presence_db']:g}"
    )


def dry_chain(in_wav, out_wav, dry):
    """Cadeia seca do perfil (HP + cortes + comp + de-esser + presença)."""
    _run(["ffmpeg", "-y", "-v", "error", "-i", in_wav, "-af",
          dry_chain_filter(dry), "-ac", "1", "-ar", "44100",
          "-sample_fmt", "s16", out_wav], "cadeia seca falhou")
    return out_wav


def stereoize(in_wav, out_wav):
    """Duplica o mono nos dois canais (timing intacto). (treat_vocal.py)"""
    _run(["ffmpeg", "-y", "-v", "error", "-i", in_wav,
          "-af", "pan=stereo|c0=c0|c1=c0",
          "-ac", "2", "-ar", "44100", "-sample_fmt", "s16", out_wav],
         "estéreo falhou")
    return out_wav


def lr_corr(path):
    """Correlação L/R do arquivo (1,0 = dual-mono)."""
    y, _ = sf.read(path, always_2d=True)
    if y.shape[1] < 2:
        return None
    return round(float(np.corrcoef(y[:, 0], y[:, 1])[0, 1]), 4)


def resolve_tuning_params(profile):
    """Resolve corr/filter/bias/tuning/scale do perfil. `tuning` tem
    precedência; sem ele, usa `mid_tune` (approved-v4). A escala
    'measured' do approved resolve para Am (22), medida na FASE 1."""
    src = profile.get("tuning") or profile.get("mid_tune") or {}
    origin = "tuning" if profile.get("tuning") else (
        "mid_tune" if profile.get("mid_tune") else "default")
    scale_raw = src.get("scale", 22)
    scale_note = None
    if isinstance(scale_raw, (int, float)):
        scale = int(scale_raw)
    elif isinstance(scale_raw, str) and scale_raw.strip().isdigit():
        scale = int(scale_raw.strip())
    elif isinstance(scale_raw, str) and "22" in scale_raw:
        scale = 22
        scale_note = f"escala '{scale_raw}' resolvida para 22 (Am)"
    else:
        scale = 22
        scale_note = (f"escala '{scale_raw}' resolvida para Am (22) — "
                      "escala medida na FASE 1 (confiança 0,619)")
    return {"corr": src.get("corr", 0.7), "filter": src.get("filter", 0.1),
            "bias": src.get("bias", 0.5), "tuning": src.get("tuning", 440),
            "scale": scale, "scale_raw": str(scale_raw),
            "scale_note": scale_note, "origin": origin}


def _measure_pitch(path, work_dir, tag):
    """Afinação numa janela vozeada 30–90 s (measure_pitch.py, como o
    mid_tune_vocal). Medição auxiliar: falha não bloqueia o tratamento."""
    if not (os.path.isfile(MEASURE_PITCH) and os.path.isfile(VENV_PY)):
        return {"measured": False,
                "note": "measure_pitch.py ou venv ausente"}
    try:
        clip = os.path.join(work_dir, f"raw_pitch_{tag}.wav")
        _run(["ffmpeg", "-y", "-v", "error", "-ss", "30", "-t", "60",
              "-i", path, "-ac", "1", "-ar", "44100", "-sample_fmt", "s16",
              clip], "clip de pitch falhou")
        r = subprocess.run([VENV_PY, MEASURE_PITCH, clip, "Am"],
                           capture_output=True, text=True)
        return json.loads(r.stdout)
    except Exception as e:  # noqa: BLE001
        return {"measured": False, "note": str(e)[:200]}


def treat_raw_vocal(src_path, work_dir, profile, name="vocal"):
    """Trata UM vocal cru pela cadeia do perfil. Devolve
    (treated_stereo_path, info). `info` registra cada passo com tempo
    real, parâmetros, lag, ruído de intro e afinação antes/depois."""
    os.makedirs(work_dir, exist_ok=True)
    tuning = resolve_tuning_params(profile)
    dry = profile.get("dry", {})
    noise = profile.get("noise", {})
    nr = noise.get("nr", 12)
    nf = noise.get("nf", -50)
    steps = {}

    def timed(step, fn, *a, **kw):
        t0 = time.perf_counter()
        out = fn(*a, **kw)
        steps[step] = round(time.perf_counter() - t0, 2)
        return out

    info0 = sf.info(src_path)
    n_samples = int(info0.frames)
    if info0.samplerate != SR:
        raise RuntimeError(f"vocal cru SR {info0.samplerate} != 44100 — "
                           "tratamento abortado")
    gap0 = gap_rms_dbfs(src_path)
    lr = lr_corr(src_path)
    pitch0 = _measure_pitch(src_path, work_dir, "before")

    mono = os.path.join(work_dir, f"{name}_raw_mono.wav")
    timed("mono", mono_wav, src_path, mono)
    dn = os.path.join(work_dir, f"{name}_raw_denoised.wav")
    timed("denoise", denoise, mono, dn, nr, nf)
    tuned = os.path.join(work_dir, f"{name}_raw_tuned.wav")
    timed("tune", tune_lv2file, dn, tuned, tuning["corr"],
          tuning["filter"], tuning["bias"], tuning["tuning"],
          tuning["scale"])
    dryp = os.path.join(work_dir, f"{name}_raw_dry.wav")
    timed("dry_chain", dry_chain, tuned, dryp, dry)
    lag = measure_lag_samples(mono, dryp)
    t0 = time.perf_counter()
    comp = os.path.join(work_dir, f"{name}_raw_comp.wav")
    compensate_latency(dryp, comp, lag, n_samples)
    steps["latency_measure_compensate"] = round(time.perf_counter() - t0, 2)
    lag_after = measure_lag_samples(mono, comp)
    out_stereo = os.path.join(work_dir, f"{name}_treated.wav")
    timed("stereoize", stereoize, comp, out_stereo)
    gap1 = gap_rms_dbfs(out_stereo)
    pitch1 = _measure_pitch(out_stereo, work_dir, "after")
    info1 = sf.info(out_stereo)

    warnings = []
    if lr is not None and lr < 0.99:
        warnings.append(
            f"vocal cru não é dual-mono (L/R corr {lr}) — a extração de "
            "mono segue a FASE 1, mas a imagem estéreo original se perde")
    if info1.frames != n_samples:
        warnings.append(
            f"duração em amostras divergiu: entrada {n_samples}, saída "
            f"{info1.frames}")
    if lag_after != 0:
        warnings.append(
            f"lag após compensação = {lag_after} amostras (esperado 0)")

    info = {
        "tool": "raw_vocal.treat_raw_vocal (FASE B, FRENTE 2)",
        "source": os.path.abspath(src_path),
        "chain": ("mono > afftdn nr={nr} nf={nf} > x42-autotune (Am, corr "
                  "{corr}/filter {filt}) > cadeia seca do perfil > "
                  "compensação de latência > estéreo (L=R)").format(
                      nr=nr, nf=nf, corr=tuning["corr"], filt=tuning["filter"]),
        "profile": profile.get("name"),
        "noise": {"tool": "afftdn", "nr": nr, "nf": nf},
        "tuning": tuning,
        "dry": dry,
        "dry_chain_filter": dry_chain_filter(dry),
        "steps_s": steps,
        "total_s": round(sum(steps.values()), 2),
        "duration_samples": {"input": n_samples, "output": int(info1.frames),
                             "exact": int(info1.frames) == n_samples},
        "lr_corr_raw": lr,
        "noise_intro_dbfs": {"before": gap0, "after": gap1},
        "pitch_30_90s": {
            "before_median_cents": pitch0.get("medianAbsCents"),
            "after_median_cents": pitch1.get("medianAbsCents"),
            "before_within50c": pitch0.get("pctWithin50c"),
            "after_within50c": pitch1.get("pctWithin50c"),
            "before_within25c": pitch0.get("pctWithin25c"),
            "after_within25c": pitch1.get("pctWithin25c"),
        },
        "latency": {"measured_samples": lag,
                    "measured_ms": round(lag / 44.1, 1),
                    "after_samples": lag_after,
                    "expected_after": 0},
        "treated_file": os.path.abspath(out_stereo),
        "warnings": warnings,
    }
    return out_stereo, info
