#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — bundle (Fase G do PLANO-FASES.md).

Formato de entrega padrão por música (bundle completo, originais
preservados, projeto editável quando houver suporte real):

  <out>/
    <nome>_final.wav            # WAV final (24-bit, 44,1 kHz)
    <nome>_final.mp3            # MP3 320k de referência
    <nome>_mix-sem-master.wav   # mix sem masterização final
    <nome>_vocal-bus.wav        # bus vocal usado (ouvir o design sem o beat)
    <nome>_beat-usado.wav       # instrumental utilizado (cópia, SHA registrado)
    stems/                      # stems de design (quando houver)
    originals/                  # cópias byte a byte dos originais (SHA)
    work/                       # intermediários + timings.json
    report.json                 # medições estruturadas
    RELATORIO.md                # relatório resumido + bloco de masterização

O bloco de masterização é próprio no relatório (G2): alvo, LUFS, TP,
pico, LRA, nº de passadas de master no caminho do beat.
"""
import hashlib
import json
import os
import shutil


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def build_bundle(out_dir, files, master_block, report):
    """Monta o bundle. files: dict {dest_name: src_path}. Devolve o manifesto.
    Se src já estiver no destino (mesmo arquivo), não copia — só registra."""
    os.makedirs(out_dir, exist_ok=True)
    manifest = {"files": {}, "master": master_block}
    for dest, src in files.items():
        if src is None or not os.path.exists(src):
            manifest["files"][dest] = {"status": "missing", "reason": "arquivo não gerado"}
            continue
        dst = os.path.join(out_dir, dest)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        if os.path.abspath(src) != os.path.abspath(dst):
            shutil.copy2(src, dst)
        manifest["files"][dest] = {
            "status": "ok",
            "bytes": os.path.getsize(dst),
            "sha256": sha256_file(dst),
        }
    manifest["report"] = report
    with open(os.path.join(out_dir, "report.json"), "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    return manifest


def render_report_md(r):
    """Relatório resumido da produção (com bloco de masterização próprio)."""
    t = r.get("timings", {})
    m = r.get("measurements", {})
    lines = [f"# {r.get('project', 'Produção')} — relatório rápido",
             "",
             f"**Data:** {r.get('date', '—')} · **Perfil:** {r.get('profile', '—')} "
             f"· **Design:** {r.get('design', '—')} · **Tempo total:** {r.get('total_s', '—')} s",
             "",
             "## Medições finais",
             "",
             f"- LUFS: {m.get('lufs', '—')} (alvo −14,0) · True peak: {m.get('tp', '—')} dBTP "
             f"(teto −1,0) · Pico: {m.get('peak_dbfs', '—')} dBFS · Clipping: {m.get('clipping', '—')}",
             f"- Sub 20–60 Hz: {m.get('sub_pct', '—')}% · LRA: {m.get('lra', '—')} · "
             f"Crest: {m.get('crest_db', '—')} dB · Duração: {m.get('dur_s', '—')} s",
             "",
             "## Masterização (bloco próprio)",
             "",
             f"- Alvo: LUFS {m.get('target_lufs', -14.0)} / TP {m.get('target_tp', -1.0)} dBTP",
             f"- Passadas de master no caminho do beat: {m.get('master_passes', 1)} "
             f"(uma só — sem compressão dupla)",
             f"- Medido (pass 1): {m.get('loudnorm_pass1', '—')}",
             f"- Correção de overshoot: {m.get('overshoot_fix', 'nenhuma')}",
             "",
             "## Tempos por etapa (processamento ativo, segundos)",
             "",
             "| Etapa | Tempo (s) | Orçamento (s) |",
             "|---|---|---|",
             ]
    budget = {"intake": 60, "treat": 180, "analyze": 60, "strategy": 60,
              "tune": 120, "mix": 180, "design": 120, "master": 120,
              "qc": 60, "deliver": 30}
    for stage in ("intake", "treat", "analyze", "strategy", "tune", "mix",
                  "design", "master", "qc", "deliver"):
        lines.append(f"| {stage} | {t.get(stage, '—')} | {budget.get(stage, '—')} |")
    lines += ["",
              "## Estratégia (decisões do produtor)",
              ""]
    for d in r.get("strategy", {}).get("decisions", []):
        lines.append(f"- **{d['rule']}**: {d['action']} — {d.get('measurement', '')}")
    lines += ["",
              "## QC (gate)",
              "",
              f"- Resultado: **{r.get('qc', {}).get('gate', '—')}**",
              ]
    for f in r.get("qc", {}).get("fails", []):
        lines.append(f"- Falha: {f}")
    lines += ["",
              "## Problemas encontrados",
              ""]
    for p in r.get("problems", []):
        lines.append(f"- {p}")
    if not r.get("problems"):
        lines.append("- Nenhum.")
    lines += ["",
              "## Arquivos entregues",
              ""]
    for dest, info in r.get("bundle", {}).get("files", {}).items():
        lines.append(f"- `{dest}` — {info.get('status', '—')} "
                     f"({info.get('bytes', '—')} B)")
    return "\n".join(lines) + "\n"
