#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — rapid_mix.py (orquestrador).

Pipeline rápido: vocal + beat -> música finalizada, com META de até 10
minutos de processamento ativo (distribuição de referência):
  0:00-1:00 análise rápida · 1:00-2:00 estética/estratégia ·
  2:00-5:00 mix vocal+instrumental · 5:00-7:00 vocal design/efeitos ·
  7:00-9:00 masterização/render · 9:00-10:00 validação/entrega.

Cada etapa é cronometrada (tempo real, não estimado) e registrada em
timings.json. O prazo é META OPERACIONAL — nunca autorização para entregar
áudio defeituoso ou fingir etapa executada. Se o total passar de 10 min,
o relatório diz quanto levou e o que impede.

Reuso (não duplicação):
  - análise: engine/analyzer_v2.py (estende audio_analysis.py)
  - decisão: engine/producer.py (regras da Fase C)
  - cadeia vocal aprovada: NASH VOCAL SIGNATURE (via treat_vocal.py quando
    o vocal é cru; via vocal-mix já tratado quando o vocal já vem tratado)
  - vocal design: engine/vocal_design.py (builders provados do vocal-chaos)
  - master: loudnorm dual-pass LINEAR (vocal-chaos) — NÃO usa
    nash_studio.masterizar(), porque ele aplica highpass 30 Hz + compressor
    antes do loudnorm, e o HP 30 Hz foi PROVADO destrutivo no 808 de 33 Hz
    (MIX & MASTER PRESERVATION: HP 30 Hz -> TP +0,15 dBTP, sub 65,32% ->
    55,53%). O master do engine é só ganho global + loudnorm linear.
  - QC: engine/qc.py (gate de 16 itens, Fase F)
  - aprendizado: engine/learn.py (registro append-only, Fase E)

Uso:
  rapid_mix.py --vocal <wav> --beat <wav> [--v1 --v2 --v3 <treated>]
               [--profile approved|...] [--design none|rapid|full]
               [--bpm 138] [--out <dir>] [--name <nome>]
  Rodar com o venv do music studio: .venv/bin/python rapid_mix.py ...
"""
import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfiltfilt

HERE = os.path.dirname(os.path.abspath(__file__))
ENGINE = HERE
ROOT = os.path.dirname(HERE)
STUDIO = os.path.dirname(ROOT)
sys.path.insert(0, ENGINE)
sys.path.insert(0, STUDIO)

import analyzer_v2  # noqa: E402
import producer  # noqa: E402
import presets  # noqa: E402
import vocal_design as vd  # noqa: E402
import qc as qcmod  # noqa: E402
import learn  # noqa: E402
import bundle as bundlemod  # noqa: E402
import raw_vocal as rv  # noqa: E402
from nash_studio import file_info, exportar_mp3, run as ns_run  # noqa: E402

# vocal-chaos mix_master: só o sidechain_duck (o resto é específico daquela sessão).
CHAOS_WORK = os.path.join(STUDIO, "projects", "disshavoc", "vocal-chaos", "work")
sys.path.insert(0, CHAOS_WORK)
from mix_master import sidechain_duck  # noqa: E402

SR = 44100
BUDGET_TOTAL_S = 600.0
STAGE_BUDGET = {"intake": 60, "treat": 180, "analyze": 60, "strategy": 60,
                "tune": 120, "mix": 180, "design": 120, "master": 120,
                "qc": 60, "deliver": 30}


def log(msg):
    print(f"[rapid] {msg}", flush=True)


def sha256_file(path):
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def loudnorm_measure(path):
    r = subprocess.run(["ffmpeg", "-v", "info", "-i", path, "-af",
                        "loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True)
    out = r.stderr
    s, e = out.find("{"), out.rfind("}")
    if s < 0 or e < 0:
        raise RuntimeError(f"loudnorm sem JSON para {path}:\n{out[-1500:]}")
    return json.loads(out[s:e + 1])


def peak_db(y):
    return 20 * math.log10(float(np.max(np.abs(y))) + 1e-20)


def rms_db(y):
    return 20 * math.log10(float(np.sqrt(np.mean(y ** 2))) + 1e-20)


def sub_pct(y_mono, sr):
    n = len(y_mono)
    spec = np.abs(np.fft.rfft(y_mono * np.hanning(n))) ** 2
    freqs = np.fft.rfftfreq(n, 1 / sr)
    tot = float(np.sum(spec)) + 1e-20
    return float(np.sum(spec[(freqs >= 20) & (freqs < 60)]) / tot * 100)


LV2FILE = os.path.join(STUDIO, "build", "lv2file", "lv2file")
FAT1_URI = "http://gareus.org/oss/lv2/fat1#scales"
VENV_PY = os.path.join(STUDIO, ".venv", "bin", "python")
MEASURE_PITCH = os.path.join(STUDIO, "sessions", "disshavoc-vocal",
                            "work", "measure_pitch.py")


def _lag_samples(ref, test, t0=30.0, t1=40.0, maxlag_s=0.2, sr=SR):
    """Lag entre ref e test por correlação cruzada (tune_full.py, portado)."""
    a = ref - ref.mean()
    b = test - test.mean()
    s0, s1 = int(t0 * sr), int(t1 * sr)
    n = 1 << 20
    A = np.fft.rfft(a[s0:s1], n=n)
    B = np.fft.rfft(b[s0:s1], n=n)
    cc = np.fft.irfft(np.conj(A) * B)
    maxlag = int(maxlag_s * sr)
    lags = np.concatenate([np.arange(0, maxlag), np.arange(-maxlag, 0)])
    vals = np.concatenate([cc[:maxlag], cc[-maxlag:]])
    return int(lags[int(np.argmax(vals))])


def mid_tune_vocal(vocal_path, work_dir, corr=0.95, filt=0.05, bias=0.5,
                   tuning=440, scale=22, reference_path=None):
    """Auto-Tune via Mid (v4 §8 — tune_full.py portado para o pipeline):
    Mid=(L+R)/2 -> lv2file x42-autotune -> compensar latência -> makeup RMS
    -> recombinar com o Side original. O lead (centro) ganha o caráter
    marcado; as camadas (Side) não são re-afinadas; a imagem estéreo não
    diverge. Devolve (tuned_path, info). Levanta RuntimeError com a evidência
    se o lv2file faltar ou falhar — nunca finge que afinou."""
    from scipy.io import wavfile
    if not os.path.isfile(LV2FILE):
        raise RuntimeError(f"lv2file não encontrado em {LV2FILE} — "
                           "Mid-tuning inviável neste ambiente")
    if not os.access(LV2FILE, os.X_OK):
        raise RuntimeError(f"lv2file sem permissão de execução: {LV2FILE}")
    sr, voc = wavfile.read(vocal_path)
    if sr != SR:
        raise RuntimeError(f"vocal SR {sr} != 44100 — Mid-tuning abortado")
    voc = voc.astype(np.float64) / 32768.0
    if voc.ndim == 1:
        voc = np.column_stack([voc, voc])
    mid = (voc[:, 0] + voc[:, 1]) / 2
    side = (voc[:, 0] - voc[:, 1]) / 2
    rms_mid = float(np.sqrt(np.mean(mid ** 2)))
    mid_in = os.path.join(work_dir, "vocal_mid.wav")
    mid_out = os.path.join(work_dir, "vocal_mid_tuned.wav")
    wavfile.write(mid_in, SR, (mid * 32767).astype(np.int16))
    env = dict(os.environ)
    env["LV2_PATH"] = "/usr/lib/lv2"
    p = subprocess.run([LV2FILE, "-i", mid_in, "-o", mid_out,
                        "--parameters=mode:0",
                        f"--parameters=tuning:{tuning}",
                        f"--parameters=bias:{bias}",
                        f"--parameters=filter:{filt}",
                        f"--parameters=corr:{corr}",
                        f"--parameters=scale:{scale}", FAT1_URI],
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                       text=True, env=env)
    if p.returncode != 0:
        raise RuntimeError(f"lv2file falhou (rc={p.returncode}): "
                           f"{p.stderr[-1200:]}")
    _, t = wavfile.read(mid_out)
    t = t.astype(np.float64) / 32768.0
    lag = _lag_samples(mid, t)
    if lag > 0:
        t = np.concatenate([t[lag:], np.zeros(lag)])
    elif lag < 0:
        t = np.concatenate([np.zeros(-lag), t[:lag]])
    t = t[:len(mid)]
    mk = rms_mid / (np.sqrt(np.mean(t ** 2)) + 1e-12)
    t = t * mk
    l2 = np.clip(t + side, -1, 1)
    r2 = np.clip(t - side, -1, 1)
    out = np.stack([l2, r2], axis=1)
    tuned_path = os.path.join(work_dir, "vocal_mid_tuned.wav")
    sf.write(tuned_path, out.astype(np.float32), SR, subtype="FLOAT")
    info = {"tool": "x42-autotune via lv2file (Mid)", "corr": corr,
            "filter": filt, "bias": bias, "tuning": tuning, "scale": scale,
            "lag_samples": lag, "lag_ms": round(lag / 44.1, 1),
            "makeup_db": round(float(20 * np.log10(mk)), 2),
            "lr_corr_before": round(float(np.corrcoef(voc[:, 0], voc[:, 1])[0, 1]), 4),
            "lr_corr_after": round(float(np.corrcoef(out[:, 0], out[:, 1])[0, 1]), 4),
            "peak": round(float(np.abs(out).max()), 4),
            "rms_dbfs": round(float(20 * np.log10(np.sqrt(np.mean(out ** 2)) + 1e-20)), 2),
            "clipped_samples": int(np.sum(np.abs(out) >= 32767 / 32768)),
            "dur_s": round(len(out) / SR, 3)}
    # Verificação contra a referência da v4 (só leitura — não é insumo).
    if reference_path and os.path.isfile(reference_path):
        ref, _ = sf.read(reference_path, always_2d=True)
        ref = ref.astype(np.float64)
        m = min(len(ref), len(out))
        d = out[:m] - ref[:m]
        info["reference_check"] = {
            "reference": reference_path,
            "corr_mono": round(float(np.corrcoef(out[:m, 0] + out[:m, 1],
                                                 ref[:m, 0] + ref[:m, 1])[0, 1]), 6),
            "max_abs_diff": round(float(np.abs(d).max()), 6),
            "rms_diff_db": round(float(20 * np.log10(np.sqrt(np.mean(d ** 2)) + 1e-20)), 2),
        }
    # Verificação de afinação 30-90 s (antes/depois) quando o medidor existe.
    if os.path.isfile(MEASURE_PITCH) and os.path.isfile(VENV_PY):
        try:
            pitch = {}
            for tag, path in (("before", vocal_path), ("after", tuned_path)):
                clip = os.path.join(work_dir, f"pitch_{tag}.wav")
                subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", "30",
                                "-t", "60", "-i", path, "-ac", "1", "-ar",
                                "44100", "-sample_fmt", "s16", clip],
                               check=True)
                r = subprocess.run([VENV_PY, MEASURE_PITCH, clip, "Am"],
                                   capture_output=True, text=True)
                pitch[tag] = json.loads(r.stdout)
            info["pitch_30_90s"] = {
                "before_median_cents": pitch["before"]["medianAbsCents"],
                "after_median_cents": pitch["after"]["medianAbsCents"],
                "before_within50c": pitch["before"]["pctWithin50c"],
                "after_within50c": pitch["after"]["pctWithin50c"],
                "before_within25c": pitch["before"]["pctWithin25c"],
                "after_within25c": pitch["after"]["pctWithin25c"],
            }
        except Exception as e:  # medição auxiliar — não bloqueia o tuning
            info["pitch_30_90s"] = {"measured": False, "note": str(e)[:200]}
    return tuned_path, info


def _band_db(mono, sr, lo, hi):
    X = np.fft.rfft(mono * np.hanning(len(mono)))
    P = np.abs(X) ** 2
    f = np.fft.rfftfreq(len(mono), 1 / sr)
    e = P[(f >= lo) & (f < hi)].sum()
    return 10 * np.log10(e / len(mono) ** 2 * 4 + 1e-30)


def apply_fresh_air(mix, target_db=1.5, hp_hz=10000, drive=2.0, sr=SR):
    """Fresh air v4 §6 (mix_v4.py, portado): bus paralelo HP 10 kHz
    (Butterworth 4ª ordem, zero-phase) + tanh (drive 2,0); ganho resolvido
    por busca (0,00-0,80, passo 0,01) para +target dB em 12-16 kHz no
    premaster. Devolve (mix_com_air, info) com os deltas medidos por banda."""
    sos_hp = butter(4, hp_hz, btype="highpass", fs=sr, output="sos")
    hp = sosfiltfilt(sos_hp, mix, axis=0)
    air = np.tanh(drive * hp)
    m_mix = mix.mean(axis=1)
    m_air = air.mean(axis=1)
    X = np.fft.rfft(m_mix * np.hanning(len(m_mix)))
    Y = np.fft.rfft(m_air * np.hanning(len(m_air)))
    f = np.fft.rfftfreq(len(m_mix), 1 / sr)

    def band_e(Xa, Ya, g, lo, hi):
        msk = (f >= lo) & (f < hi)
        Z = Xa[msk] + g * Ya[msk]
        return 10 * np.log10(np.sum(np.abs(Z) ** 2) / len(m_mix) ** 2 * 4 + 1e-30)

    base1216 = band_e(X, Y, 0.0, 12000, 16000)
    best = None
    for g in np.arange(0.0, 0.81, 0.01):
        d = band_e(X, Y, g, 12000, 16000) - base1216
        if best is None or abs(d - target_db) < abs(best[1] - target_db):
            best = (round(float(g), 2), d)
    g_air, d1216 = best
    mix_air = mix + g_air * air
    info = {"hp_hz": hp_hz, "drive": drive, "target_12_16k_db": target_db,
            "gain": g_air,
            "gain_db": round(float(20 * np.log10(g_air)) if g_air > 0 else -99.0, 2),
            "d_12_16k_db": round(float(d1216), 2),
            "d_8_16k_db": round(float(_band_db(mix_air.mean(axis=1), sr, 8000, 16000)
                                      - _band_db(m_mix, sr, 8000, 16000)), 2),
            "d_5_8k_db": round(float(_band_db(mix_air.mean(axis=1), sr, 5000, 8000)
                                     - _band_db(m_mix, sr, 5000, 8000)), 2)}
    return mix_air, info


def main():
    ap = argparse.ArgumentParser(description="NASH RAPID MIX ENGINE")
    ap.add_argument("--vocal", required=True, help="vocal (WAV; tratado ou cru)")
    ap.add_argument("--raw-vocal", action="store_true",
                    help="vocal de entrada é CRU: aplica a cadeia NASH VOCAL "
                         "SIGNATURE (afftdn + x42-autotune + seca + latência) "
                         "antes da análise; a etapa tune é pulada (a afinação "
                         "do perfil já foi aplicada no tratamento — afinação "
                         "dupla seria erro)")
    ap.add_argument("--beat", required=True, help="beat oficial (WAV)")
    ap.add_argument("--v1", default=None, help="vocal tratado 1 (lead p/ design)")
    ap.add_argument("--v2", default=None, help="vocal tratado 2 (camada p/ design)")
    ap.add_argument("--v3", default=None, help="vocal tratado 3 (camada p/ design)")
    ap.add_argument("--profile", default="approved",
                    help="perfil vocal (approved ou um dos 8 artísticos)")
    ap.add_argument("--design", default="full",
                    choices=["none", "rapid", "full", "v4"],
                    help="perfil de vocal design (v4 = padrão oficial DissHavoc v4)")
    ap.add_argument("--bpm", type=float, default=None,
                    help="BPM (se ausente, usa o medido no beat)")
    ap.add_argument("--out", required=True, help="diretório de saída")
    ap.add_argument("--name", default="mix", help="nome base dos arquivos")
    args = ap.parse_args()

    t_start = time.perf_counter()
    timings = {}
    problems = []
    tune_info = None
    treat_info = None
    v4_audit = None
    fresh_air_info = None
    out = os.path.abspath(args.out)
    work = os.path.join(out, "work")
    orig = os.path.join(out, "originals")
    stems_dir = os.path.join(out, "stems")
    for d in (out, work, orig, stems_dir):
        os.makedirs(d, exist_ok=True)

    # Redireciona os temporários do vocal-chaos p/ o work DESTA sessão
    # (nunca escrever no diretório da missão vocal-chaos).
    vd.bs.W = work

    def stage(name):
        timings[name] = round(time.perf_counter() - t_start - sum(timings.values()), 2)
        return timings[name]

    # ---------------- 0. intake ----------------
    t0 = time.perf_counter()
    log("intake: copiando originais + SHA")
    vocal_src = os.path.abspath(args.vocal)
    beat_src = os.path.abspath(args.beat)
    vocal_path = os.path.join(orig, os.path.basename(vocal_src))
    beat_path = os.path.join(orig, os.path.basename(beat_src))
    shutil.copy2(vocal_src, vocal_path)
    shutil.copy2(beat_src, beat_path)
    intake = {"vocal": {"path": vocal_path, "sha256": sha256_file(vocal_path),
                        "info": file_info(vocal_path)},
              "beat": {"path": beat_path, "sha256": sha256_file(beat_path),
                       "info": file_info(beat_path)}}
    timings["intake"] = round(time.perf_counter() - t0, 2)
    prof = presets.get_profile(args.profile)

    # ---------------- 1b. treat (só com --raw-vocal) ----------------
    # Vocal cru -> cadeia NASH VOCAL SIGNATURE (afftdn + x42-autotune com
    # corr/filter do perfil + cadeia seca + compensação de latência).
    # O vocal tratado substitui o cru como entrada do resto do pipeline.
    # Se o tratamento falhar, o pipeline PARA — nunca entrega uma mix
    # dizendo que tratou um vocal cru sem ter tratado.
    if args.raw_vocal:
        t0 = time.perf_counter()
        log("treat: vocal cru -> cadeia NASH VOCAL SIGNATURE "
            "(afftdn + x42-autotune + seca + latência)")
        try:
            treated_path, treat_info = rv.treat_raw_vocal(
                vocal_path, work, prof)
        except RuntimeError as e:
            problems.append(f"BLOQUEIO raw-vocal: {e}")
            log(f"BLOQUEIO raw-vocal: {e}")
            _finish(out, args, timings,
                    {"decisions": [], "rules_fired": [],
                     "stop": f"tratamento de vocal cru bloqueado: {e}"},
                    None, problems, t_start)
            return 2
        with open(os.path.join(work, "treat.json"), "w") as f:
            json.dump(treat_info, f, indent=2, ensure_ascii=False)
        vocal_path = treated_path  # o resto do pipeline usa o vocal tratado
        for w in treat_info.get("warnings", []):
            problems.append(f"aviso treat: {w}")
        p30 = treat_info["pitch_30_90s"]
        log(f"  treat: lag {treat_info['latency']['measured_samples']} -> "
            f"{treat_info['latency']['after_samples']} amostras, ruído intro "
            f"{treat_info['noise_intro_dbfs']['before']} -> "
            f"{treat_info['noise_intro_dbfs']['after']} dBFS, afinação "
            f"{p30.get('before_median_cents')} -> "
            f"{p30.get('after_median_cents')} cents")
        timings["treat"] = round(time.perf_counter() - t0, 2)

    # ---------------- 1. analyze ----------------
    t0 = time.perf_counter()
    log("analyze: analyzer_v2 (vocal + beat)")
    vocal_a = analyzer_v2.analyze_file(vocal_path)
    beat_a = analyzer_v2.analyze_file(beat_path)
    with open(os.path.join(work, "analysis_vocal.json"), "w") as f:
        json.dump(vocal_a, f, indent=2, ensure_ascii=False)
    with open(os.path.join(work, "analysis_beat.json"), "w") as f:
        json.dump(beat_a, f, indent=2, ensure_ascii=False)
    log(f"  vocal: {vocal_a['kind']} (conf {vocal_a['kindConfidence']}), "
        f"BPM {vocal_a.get('bpm')}, tom {vocal_a.get('key')}")
    log(f"  beat: {beat_a['kind']} (conf {beat_a['kindConfidence']}), "
        f"BPM {beat_a.get('bpm')}, tom {beat_a.get('key')}")
    timings["analyze"] = round(time.perf_counter() - t0, 2)

    # ---------------- 2. strategy ----------------
    t0 = time.perf_counter()
    log("strategy: producer (regras da Fase C)")
    strategy = producer.build_strategy(vocal_a, beat_a, args.profile, args.design)
    if args.raw_vocal and treat_info is not None:
        # Decisões do tratamento de vocal cru (registradas aqui para o
        # relatório; a execução já aconteceu na etapa treat).
        tn = treat_info["tuning"]
        strategy["decisions"].append({
            "rule": "RAW-VOCAL-treat",
            "measurement": f"vocal cru tratado na etapa treat: afftdn "
                           f"nr={treat_info['noise']['nr']} "
                           f"nf={treat_info['noise']['nf']} + x42-autotune "
                           f"corr {tn['corr']}/filter {tn['filter']} "
                           f"(origem: {tn['origin']}) + cadeia seca do "
                           f"perfil; lag "
                           f"{treat_info['latency']['measured_samples']} -> "
                           f"{treat_info['latency']['after_samples']} "
                           f"amostras; ruído intro "
                           f"{treat_info['noise_intro_dbfs']['before']} -> "
                           f"{treat_info['noise_intro_dbfs']['after']} dBFS",
            "action": "vocal tratado substitui o vocal cru como entrada "
                      "do resto do pipeline",
            "params": {"tuning": tn, "noise": treat_info["noise"],
                       "lag_after_samples":
                           treat_info["latency"]["after_samples"]}})
        strategy["decisions"].append({
            "rule": "RAW-VOCAL-tune-skip",
            "measurement": "a afinação do perfil já foi aplicada UMA vez "
                           "no tratamento (mono = Mid p/ vocal dual-mono)",
            "action": "etapa tune PULADA — aplicar o Mid-tune por cima "
                      "seria afinação dupla",
            "params": {"tune_skipped": True,
                       "reason": "tuning already applied in treat stage"}})
    if args.profile == "approved-v4":
        # Decisões de base do padrão v4 (o producer.py não conhece o perfil
        # v4 — as decisões entram aqui, com medição de origem no perfil).
        mt = prof.get("mid_tune", {})
        strategy["decisions"].append({
            "rule": "BASE-v4-mid-tune",
            "measurement": f"Auto-Tune via Mid corr {mt.get('corr')} / "
                           f"filter {mt.get('filter')} (x42-autotune, escala Am)",
            "action": "afinar só o Mid do vocal-mix; Side intacto",
            "params": {"corr": mt.get("corr"), "filter": mt.get("filter"),
                       "via": "mid", "scale": mt.get("scale")}})
        strategy["decisions"].append({
            "rule": "BASE-v4-fx",
            "measurement": "reverb de base -16 dB + 8 delay throws + 3 reverb "
                           "throws + automações ponte/reentrada (v4 §5.2)",
            "action": "camada de FX v4 (build_v4_design); sem drop",
            "params": {"base_reverb_db": prof.get("base_reverb", {}).get("send_db"),
                       "delay_throws": len(prof.get("delay_throws", [])),
                       "reverb_throws": len(prof.get("reverb_throws", []))}})
        strategy["decisions"].append({
            "rule": "BASE-v4-fresh-air",
            "measurement": "fresh air: HP 10 kHz + tanh drive 2,0, alvo +1,5 dB "
                           "em 12-16 kHz no premaster (v4 §6)",
            "action": "bus paralelo no premaster, ganho resolvido por busca",
            "params": prof.get("fresh_air", {})})
        strategy["decisions"].append({
            "rule": "BASE-v4-beat",
            "measurement": "beat v4 como arquivo único (deltas de stems com "
                           "rótulos corrigidos v6 §1: s4 808 +0,16; s11/s12 "
                           "OPEN HAT +0,09/+0,14; s1/s2 não tocados)",
            "action": "beat v4 intocado na mix (só ganho global)",
            "params": {"beat_deltas": prof.get("beat_deltas", {})}})
        strategy["decisions"].append({
            "rule": "BASE-v4-no-duck",
            "measurement": "a mix v4 não usa sidechain duck",
            "action": "duck desativado para approved-v4",
            "params": {"sidechain_duck": False}})
    with open(os.path.join(work, "strategy.json"), "w") as f:
        json.dump(strategy, f, indent=2, ensure_ascii=False)
    if strategy.get("stop"):
        problems.append(f"PARADA SEGURA: {strategy['stop']}")
        log(f"STOP: {strategy['stop']}")
        _finish(out, args, timings, strategy, None, problems, t_start)
        return 2
    log(f"  {len(strategy['decisions'])} decisões; regras disparadas: "
        f"{strategy.get('rules_fired') or 'nenhuma'}")
    timings["strategy"] = round(time.perf_counter() - t0, 2)

    # ---------------- 2b. tune (só quando o perfil pede) ----------------
    # Auto-Tune via Mid no vocal de entrada (approved-v4). Se o Mid-tuning
    # não for viável, o pipeline PARA com o bloqueio registrado — nunca
    # entrega uma mix "v4" com o vocal sem afinar.
    # DECISÃO FRENTE 2 (coexistência treat x tune): com --raw-vocal o
    # tratamento JÁ aplicou a afinação do perfil (uma única vez, no mono —
    # que para vocal dual-mono é o próprio Mid). O tune é PULADO e o pulo
    # é registrado (tune.json + relatório); aplicar o Mid-tune por cima
    # seria afinação dupla.
    if prof.get("mid_tune") and not args.raw_vocal:
        t0 = time.perf_counter()
        log("tune: Auto-Tune via Mid (corr 0,95 / filter 0,05, escala Am)")
        ref = prof.get("verification_reference", {}).get("tuned_vocal")
        try:
            tuned_path, tune_info = mid_tune_vocal(
                vocal_path, work, corr=prof["mid_tune"]["corr"],
                filt=prof["mid_tune"]["filter"],
                bias=prof["mid_tune"].get("bias", 0.5),
                tuning=prof["mid_tune"].get("tuning", 440),
                scale=22, reference_path=ref)
        except RuntimeError as e:
            problems.append(f"BLOQUEIO mid-tune: {e}")
            log(f"BLOQUEIO mid-tune: {e}")
            _finish(out, args, timings, strategy, None, problems, t_start)
            return 2
        with open(os.path.join(work, "tune.json"), "w") as f:
            json.dump(tune_info, f, indent=2, ensure_ascii=False)
        vocal_path = tuned_path  # o resto do pipeline usa o vocal afinado
        log(f"  mid-tune: lag {tune_info['lag_samples']} amostras, "
            f"makeup {tune_info['makeup_db']:+.2f} dB, L/R "
            f"{tune_info['lr_corr_before']} -> {tune_info['lr_corr_after']}")
        if tune_info.get("reference_check"):
            rc = tune_info["reference_check"]
            log(f"  ref v4: corr {rc['corr_mono']}, max|diff| {rc['max_abs_diff']}")
        timings["tune"] = round(time.perf_counter() - t0, 2)
    elif prof.get("mid_tune") and args.raw_vocal:
        # Afinação única: já aplicada na etapa treat — tune pulado.
        tune_info = {"skipped": True,
                     "reason": "vocal cru já afinado na etapa treat "
                               "(corr/filter do perfil, uma única vez); "
                               "Mid-tune por cima seria afinação dupla",
                     "tuning_applied_in": "treat",
                     "tuning": (treat_info or {}).get("tuning")}
        with open(os.path.join(work, "tune.json"), "w") as f:
            json.dump(tune_info, f, indent=2, ensure_ascii=False)
        log("tune: PULADO — vocal já afinado no tratamento "
            "(afinação única, sem dupla)")
        timings["tune"] = 0.0

    # ---------------- 3. mix (preparo) ----------------
    t0 = time.perf_counter()
    log("mix: carregando vocal + beat, balanço do perfil")
    bpm = args.bpm or beat_a.get("bpm") or vocal_a.get("bpm")
    if bpm is None:
        problems.append("BPM não medido e não informado — design usará 138 BPM (padrão da DissHavoc)")
        bpm = 138.0
    vocal_st, sr = sf.read(vocal_path, always_2d=True)
    beat_st, sr2 = sf.read(beat_path, always_2d=True)
    assert sr == SR and sr2 == SR, f"SR esperado 44100, obtido {sr}/{sr2}"
    vocal_st = vocal_st.astype(np.float64)
    beat_st = beat_st.astype(np.float64)
    dur_s = max(len(vocal_st), len(beat_st)) / SR
    n = int(dur_s * SR)

    def pad(y):
        if len(y) < n:
            return np.vstack([y, np.zeros((n - len(y), 2))])
        return y[:n]

    vocal_st, beat_st = pad(vocal_st), pad(beat_st)
    vocal_mono = np.mean(vocal_st, axis=1)
    # momentos derivados (validação da derivação) + momentos do perfil
    derived = vd.derive_moments(vocal_a, dur_s)
    with open(os.path.join(work, "derived_moments.json"), "w") as f:
        json.dump(derived, f, indent=2, ensure_ascii=False)
    if args.design == "full":
        moments = vd.FULL_MOMENTS
    elif args.design == "rapid":
        moments = vd.RAPID_MOMENTS
    elif args.design == "v4":
        moments = vd.V4_MOMENTS
    else:
        moments = []
    log(f"  BPM {bpm} · duração {dur_s:.2f} s · design {args.design} "
        f"({len(moments)} momentos) · derivados: {len(derived)}")
    timings["mix"] = round(time.perf_counter() - t0, 2)

    # ---------------- 4. design ----------------
    t0 = time.perf_counter()
    log("design: construindo stems (builders provados do vocal-chaos)")
    v1 = args.v1 or vocal_path
    v2 = args.v2 or vocal_path
    v3 = args.v3 or vocal_path
    if not (args.v1 and args.v2 and args.v3) and args.design != "v4":
        problems.append("v1/v2/v3 não informados — doubles usam o vocal-mix como fonte (fallback)")
    stems, moment_timings = None, {}
    v4_bus = None
    if args.design == "v4":
        log("design: camada de FX v4 (base reverb + 8 delay + 3 reverb throws)")
        vocal_bus_v4, fx_bus_v4, v4_timings, v4_audit = vd.build_v4_design(
            vocal_st, bpm, sr=SR)
        moment_timings = v4_timings
        stem_files = {}
        p = os.path.join(stems_dir, "01_LEAD.wav")
        sf.write(p, vocal_st.astype(np.float32), SR, subtype="FLOAT")
        stem_files["01_LEAD"] = p
        p = os.path.join(stems_dir, "v4_vocal_bus.wav")
        sf.write(p, vocal_bus_v4.astype(np.float32), SR, subtype="FLOAT")
        stem_files["v4_vocal_bus"] = p
        p = os.path.join(stems_dir, "v4_fx_bus.wav")
        sf.write(p, fx_bus_v4.astype(np.float32), SR, subtype="FLOAT")
        stem_files["v4_fx_bus"] = p
        v4_bus = vocal_bus_v4 + fx_bus_v4
        del vocal_bus_v4, fx_bus_v4
        with open(os.path.join(work, "v4_audit.json"), "w") as f:
            json.dump(v4_audit, f, indent=2, ensure_ascii=False)
        log(f"  v4: {len(vd.V4_DELAY_THROWS)} delay + "
            f"{len(vd.V4_REVERB_THROWS)} reverb throws, base -16 dB, "
            f"palavrão corr {v4_audit['palavrao_corr']} "
            f"(tempos: {moment_timings})")
        timings["design"] = round(time.perf_counter() - t0, 2)
        # o lead M9 não existe na v4; o bus v4 já está pronto p/ o master.
        lead = None
        bus_design = None
        goto_master = True
    else:
        goto_master = False
    if not goto_master:
        stems, moment_timings = vd.build_design(
            vocal_mono, vocal_st, v1, v2, v3, moments, bpm, work, dur_s=dur_s)
        # lead: vocal-mix estéreo + edição M9 (se o perfil full incluir)
        lead = vocal_st.copy()
        m9 = next((m for m in moments if m["type"] == "lead_filter"), None)
        if m9 is not None:
            lead = vd.apply_lead_filter(lead, m9)
            log("  M9 aplicado ao lead (abertura de filtro 194.15-194.95 s)")
        # salva os stems e acumula o bus de design incrementalmente (evita
        # segurar 10 stems full-length em memória ao mesmo tempo — OOM)
        stem_files = {}
        bus_design = np.zeros_like(vocal_st)
        for name, arr in stems.items():
            if arr is None:
                continue
            p = os.path.join(stems_dir, f"{name}.wav")
            sf.write(p, arr.astype(np.float32), SR, subtype="FLOAT")
            stem_files[name] = p
            bus_design += arr
            del arr
        del stems
        sf.write(os.path.join(stems_dir, "01_LEAD.wav"), lead.astype(np.float32),
                 SR, subtype="FLOAT")
        log(f"  {len(stem_files)} stems de design + lead "
            f"(tempos por momento: {moment_timings})")
    timings["design"] = round(time.perf_counter() - t0, 2)

    # ---------------- 5. master ----------------
    t0 = time.perf_counter()
    log("master: bus vocal + duck + mix + loudnorm dual-pass linear")
    if args.design == "v4":
        # Bus v4: já inclui +1,5 dB (D5), automações e fx — sem ganho extra
        # e sem duck (a mix v4 não usa sidechain duck).
        bus = v4_bus
        del v4_bus
        log(f"  bus vocal v4: pico {peak_db(bus):.2f} dBFS "
            f"(D5 + automações + fx já aplicados)")
        bus_d = bus
        duck_info = {"enabled": False,
                     "note": "approved-v4 não usa sidechain duck (padrão oficial v4)"}
        log("  duck: desativado (approved-v4)")
    else:
        bus = lead.copy()
        bus += bus_design
        del bus_design, lead
        vg = prof["balance"]["vocal_gain_db"]
        bus *= 10 ** (vg / 20)
        log(f"  bus vocal: ganho +{vg} dB, pico {peak_db(bus):.2f} dBFS")
        # duck por sidechain nos hits de 808 (chave = beat lowpass 120 Hz)
        key = beat_st[:, 0].copy()
        sos = butter(4, 120, btype="lowpass", fs=SR, output="sos")
        key_lp = sosfiltfilt(sos, key)
        win = int(0.010 * SR)
        m = len(key_lp) // win
        env = 20 * np.log10(np.sqrt(np.mean(
            key_lp[: m * win].reshape(m, win) ** 2, axis=1)) + 1e-20)
        thresh = float(np.percentile(env, 50))
        bus_d, gr_s, duck_info = sidechain_duck(bus, key_lp, thresh, 2.0)
        log(f"  duck: threshold {thresh:.1f} dB, GR máx {duck_info['max_gr_db']} dB")
    bus_path = os.path.join(out, f"{args.name}_vocal-bus.wav")
    sf.write(bus_path, bus_d.astype(np.float32), SR, subtype="FLOAT")
    # mix = beat (0 dB, intocado) + bus; ganho global p/ pico <= -3 dBFS
    mix = beat_st + bus_d
    g = -3.0 - peak_db(mix)
    if g < 0:
        mix *= 10 ** (g / 20)
        log(f"  ganho global {g:.2f} dB -> pico {peak_db(mix):.2f} dBFS")
    g_lin = 10 ** (g / 20) if g < 0 else 1.0
    # beat na mix (p/ F6): calculado ANTES do fresh air — o air é um processo
    # paralelo do premaster, não uma alteração do beat na mix.
    beat_in_mix = mix / g_lin - bus_d
    beat_in_mix_path = os.path.join(work, "beat_in_mix.wav")
    sf.write(beat_in_mix_path, beat_in_mix.astype(np.float32), SR, subtype="FLOAT")
    # fresh air (só quando o perfil pede): bus paralelo no premaster.
    if prof.get("fresh_air"):
        t_air = time.perf_counter()
        fa = prof["fresh_air"]
        mix, fresh_air_info = apply_fresh_air(
            mix, target_db=fa.get("target_12_16k_db", 1.5),
            hp_hz=fa.get("hp_hz", 10000), drive=fa.get("drive", 2.0))
        with open(os.path.join(work, "fresh_air.json"), "w") as f:
            json.dump(fresh_air_info, f, indent=2, ensure_ascii=False)
        log(f"  fresh air: ganho {fresh_air_info['gain']} "
            f"({fresh_air_info['gain_db']:+.2f} dB) -> 12-16k "
            f"{fresh_air_info['d_12_16k_db']:+.2f} dB, 8-16k "
            f"{fresh_air_info['d_8_16k_db']:+.2f} dB, 5-8k "
            f"{fresh_air_info['d_5_8k_db']:+.2f} dB "
            f"({round(time.perf_counter() - t_air, 2)} s)")
    premaster = os.path.join(work, "premaster_f32.wav")
    sf.write(premaster, mix.astype(np.float32), SR, subtype="FLOAT")
    mix_nomeaster = os.path.join(out, f"{args.name}_mix-sem-master.wav")
    sf.write(mix_nomeaster, mix.astype(np.float32), SR, subtype="FLOAT")
    # libera os arrays grandes antes do QC (o QC lê os arquivos do disco)
    del mix, beat_in_mix, bus_d, bus, vocal_st, beat_st, vocal_mono
    import gc
    gc.collect()
    # master loudnorm dual-pass LINEAR (sem HP 30 Hz, sem compressor)
    m1 = loudnorm_measure(premaster)
    log(f"  loudnorm pass 1: I {m1['input_i']} TP {m1['input_tp']} LRA {m1['input_lra']}")
    f2 = (f"loudnorm=I=-14:TP=-1.0:LRA=11:measured_I={m1['input_i']}:"
          f"measured_TP={m1['input_tp']}:measured_LRA={m1['input_lra']}:"
          f"measured_thresh={m1['input_thresh']}:offset={m1['target_offset']}:linear=true,"
          f"aresample=44100")
    final_wav = os.path.join(out, f"{args.name}_final.wav")
    ns_run(["ffmpeg", "-y", "-v", "error", "-i", premaster, "-af", f2,
            "-c:a", "pcm_s24le", final_wav])
    m2 = loudnorm_measure(final_wav)
    overshoot_fix = "nenhuma"
    tp = float(m2["input_tp"])
    if tp > -1.0:
        trim = -1.0 - tp - 0.05
        overshoot_fix = f"trim {trim:.2f} dB (TP {tp} > -1,0)"
        log(f"  TP {tp} acima de -1,0 -> {overshoot_fix}")
        ns_run(["ffmpeg", "-y", "-v", "error", "-i", final_wav, "-af",
                f"volume={trim:.2f}dB", "-c:a", "pcm_s24le",
                os.path.join(work, "final_trim.wav")])
        os.replace(os.path.join(work, "final_trim.wav"), final_wav)
        m2 = loudnorm_measure(final_wav)
    log(f"  master: I {m2['input_i']} TP {m2['input_tp']} LRA {m2['input_lra']}")
    final_mp3 = os.path.join(out, f"{args.name}_final.mp3")
    exportar_mp3(final_wav, final_mp3)
    # medições finais
    yf, _ = sf.read(final_wav, always_2d=True)
    yf = yf.astype(np.float64)
    n_clip = int(np.sum(np.abs(yf) >= 0.999999))
    measurements = {
        "lufs": float(m2["input_i"]), "tp": float(m2["input_tp"]),
        "lra": float(m2["input_lra"]),
        "peak_dbfs": round(peak_db(yf), 2),
        "rms_dbfs": round(rms_db(yf), 2),
        "clipping": n_clip,
        "sub_pct": round(sub_pct(np.mean(yf, axis=1), SR), 2),
        "dur_s": round(len(yf) / SR, 3),
        "target_lufs": -14.0, "target_tp": -1.0,
        "master_passes": 1,
        "loudnorm_pass1": m1,
        "overshoot_fix": overshoot_fix,
        "sidechain": duck_info,
        "global_gain_db": round(float(g), 2),
        "moment_timings_s": moment_timings,
        "mid_tune": tune_info,
        "raw_vocal_treatment": treat_info,
        "fresh_air": fresh_air_info,
        "v4_audit": v4_audit,
    }
    timings["master"] = round(time.perf_counter() - t0, 2)

    # ---------------- 6. qc ----------------
    t0 = time.perf_counter()
    log("qc: gate de 16 itens (Fase F)")
    q = qcmod.run_qc(final_wav, bus_path, beat_path, beat_in_mix_path,
                     vocal_analysis=vocal_a, beat_analysis=beat_a,
                     lag_samples=(treat_info or {}).get("latency", {})
                     .get("after_samples", 0))
    log(f"  gate: {q['gate']} (falhas: {q['fails'] or 'nenhuma'})")
    timings["qc"] = round(time.perf_counter() - t0, 2)

    # ---------------- 7. deliver ----------------
    t0 = time.perf_counter()
    log("deliver: bundle + relatório + registro de aprendizado")
    total_s = round(sum(timings.values()), 2)
    report = {
        "project": args.name, "date": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
        "profile": args.profile, "design": args.design,
        "timings": dict(timings), "total_s": total_s,
        "budget_s": BUDGET_TOTAL_S, "within_budget": total_s <= BUDGET_TOTAL_S,
        "strategy": strategy, "measurements": measurements,
        "qc": q, "problems": problems,
        "intake": intake,
        "tune": tune_info, "raw_vocal": treat_info, "v4_audit": v4_audit,
        "fresh_air": fresh_air_info,
    }
    bundle_files = {
        f"{args.name}_final.wav": final_wav,
        f"{args.name}_final.mp3": final_mp3,
        f"{args.name}_mix-sem-master.wav": mix_nomeaster,
        f"{args.name}_vocal-bus.wav": bus_path,
        f"{args.name}_beat-usado.wav": beat_path,
    }
    if treat_info is not None:
        # O vocal tratado é entrega da etapa treat — fica no bundle.
        bundle_files[f"{args.name}_vocal-tratado.wav"] = os.path.join(
            work, "vocal_treated.wav")
    manifest = bundlemod.build_bundle(out, bundle_files,
                                      {"target_lufs": -14.0, "target_tp": -1.0,
                                       "passes": 1, "loudnorm_pass1": m1,
                                       "overshoot_fix": overshoot_fix}, report)
    report["bundle"] = manifest
    # re-render o relatório COM a lista de arquivos do bundle
    md = bundlemod.render_report_md(report)
    with open(os.path.join(out, "RELATORIO.md"), "w") as f:
        f.write(md)
    with open(os.path.join(work, "timings.json"), "w") as f:
        json.dump({"timings": timings, "total_s": total_s,
                   "budget_s": BUDGET_TOTAL_S,
                   "within_budget": total_s <= BUDGET_TOTAL_S}, f, indent=2)
    worked_notes = [f"pipeline rápido em {total_s} s "
                    f"({'dentro' if total_s <= BUDGET_TOTAL_S else 'fora'} da meta de 10 min)"]
    if treat_info is not None:
        p30 = treat_info["pitch_30_90s"]
        worked_notes.append(
            f"vocal cru tratado na etapa treat (cadeia NASH VOCAL "
            f"SIGNATURE v1.0, perfil {args.profile}): afftdn "
            f"nr={treat_info['noise']['nr']} "
            f"nf={treat_info['noise']['nf']} + x42-autotune corr "
            f"{treat_info['tuning']['corr']}/filter "
            f"{treat_info['tuning']['filter']} + cadeia seca; lag "
            f"{treat_info['latency']['measured_samples']} -> "
            f"{treat_info['latency']['after_samples']} amostras; ruído "
            f"intro {treat_info['noise_intro_dbfs']['before']} -> "
            f"{treat_info['noise_intro_dbfs']['after']} dBFS; afinação "
            f"30-90 s {p30.get('before_median_cents')} -> "
            f"{p30.get('after_median_cents')} cents; duração exata "
            f"{treat_info['duration_samples']['input']} amostras")
        if (tune_info or {}).get("skipped"):
            worked_notes.append(
                "etapa tune PULADA por decisão FRENTE 2 — afinação do "
                "perfil já aplicada uma única vez no tratamento (sem "
                "afinação dupla)")
    if args.profile == "approved-v4":
        if tune_info and not tune_info.get("skipped"):
            rc = (tune_info.get("reference_check") or {})
            worked_notes.append(
                f"mid-tune via Mid corr 0,95/filter 0,05: lag "
                f"{tune_info['lag_samples']} amostras, makeup "
                f"{tune_info['makeup_db']:+.2f} dB, L/R "
                f"{tune_info['lr_corr_before']} -> {tune_info['lr_corr_after']}, "
                f"corr vs referência v4 {rc.get('corr_mono', '—')}")
        elif (tune_info or {}).get("skipped"):
            # O registro do pulo já foi acrescentado acima (bloco treat);
            # aqui só evita o acesso a chaves do mid-tune executado.
            pass
        if fresh_air_info:
            worked_notes.append(
                f"fresh air: ganho {fresh_air_info['gain']} -> 12-16 kHz "
                f"{fresh_air_info['d_12_16k_db']:+.2f} dB (alvo +1,5), 5-8 kHz "
                f"{fresh_air_info['d_5_8k_db']:+.2f} dB")
        if v4_audit:
            worked_notes.append(
                f"FX v4: 8 delay + 3 reverb throws, base -16 dB, palavrão "
                f"corr {v4_audit['palavrao_corr']}")
    learn.record({
        "project": f"{args.name} (rapid-mix-engine, perfil {args.profile}, design {args.design})",
        "date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "profile": args.profile, "design": args.design,
        "measurements": {"lufs": measurements["lufs"], "tp": measurements["tp"],
                         "peak_dbfs": measurements["peak_dbfs"],
                         "clipping": measurements["clipping"],
                         "sub_pct": measurements["sub_pct"]},
        "worked": worked_notes,
        "errors": problems,
        "comparison": f"QC gate: {q['gate']}",
        "owner_verdict": "pendente",
        "preset_updates": ["nenhuma — aguardando veredicto do dono"],
    })
    timings["deliver"] = round(time.perf_counter() - t0, 2)
    total_s = round(sum(timings.values()), 2)
    log(f"CONCLUÍDO em {total_s} s "
        f"({'DENTRO' if total_s <= BUDGET_TOTAL_S else 'FORA'} da meta de 10 min)")
    log(f"saída: {out}")
    with open(os.path.join(work, "timings.json"), "w") as f:
        json.dump({"timings": timings, "total_s": total_s,
                   "budget_s": BUDGET_TOTAL_S,
                   "within_budget": total_s <= BUDGET_TOTAL_S}, f, indent=2)
    return 0 if not q["blocked"] else 3


def _finish(out, args, timings, strategy, measurements, problems, t_start):
    """Finaliza uma execução interrompida (parada segura): registra o motivo."""
    total_s = round(time.perf_counter() - t_start, 2)
    report = {"project": args.name,
              "date": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
              "profile": args.profile, "design": args.design,
              "timings": dict(timings), "total_s": total_s,
              "strategy": strategy, "measurements": measurements,
              "problems": problems, "status": "stopped"}
    with open(os.path.join(out, "RELATORIO.md"), "w") as f:
        f.write(bundlemod.render_report_md(report))
    log(f"PARADO em {total_s} s — motivo registrado no relatório")


if __name__ == "__main__":
    sys.exit(main())
