#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — learn (Fase E do PLANO-FASES.md).

Registro de aprendizado: após cada trabalho, registra parâmetros que
funcionaram, erros encontrados, comparação da mix final com a referência,
presets aprovados atualizados e configurações que deram bons resultados.

REGRAS (iguais às do VOCAL SIGNATURE §9 e do SMOKY SOUND SIGNATURE §5):
  - Uma mudança só entra num preset aprovado se (a) melhorar >= 1 métrica
    sem piorar nenhuma outra, (b) passar na escuta do dono, (c) ser
    registrada com data, motivo e medições antes/depois.
  - Versão NÃO APROVADA nunca alimenta o perfil (regra de não-aprendizado).
  - O registro é append-only (JSONL + REGISTRO.md); nada é apagado.

Biblioteca de perfis: presets.py é a fonte de verdade dos parâmetros;
este módulo registra o HISTÓRICO de cada produção e as decisões de
atualização (ou de NÃO atualização, com motivo).
"""
import json
import os
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
LEARNING = os.path.join(ROOT, "learning")
REGISTRY = os.path.join(LEARNING, "registry.jsonl")
REGISTRO_MD = os.path.join(LEARNING, "REGISTRO.md")


def _now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")


def record(entry):
    """Registra uma produção no registry (append-only). entry: dict com
    project, date, profile, design, measurements, worked, errors,
    comparison, owner_verdict, preset_updates."""
    os.makedirs(LEARNING, exist_ok=True)
    entry = dict(entry)
    entry["recorded_at"] = _now()
    with open(REGISTRY, "a", encoding="utf-8") as f:
        f.write(json.dumps(entry, ensure_ascii=False) + "\n")
    # espelha no REGISTRO.md (resumo legível)
    with open(REGISTRO_MD, "a", encoding="utf-8") as f:
        f.write(f"\n## {entry.get('project', '?')} — {entry.get('date', '?')}\n")
        f.write(f"- Perfil: {entry.get('profile', '—')} · Design: {entry.get('design', '—')}\n")
        m = entry.get("measurements", {})
        if m:
            f.write(f"- Medições: LUFS {m.get('lufs', '—')} · TP {m.get('tp', '—')} · "
                    f"pico {m.get('peak_dbfs', '—')} dBFS · clipping {m.get('clipping', '—')} · "
                    f"sub 20-60 Hz {m.get('sub_pct', '—')}%\n")
        for w in entry.get("worked", []):
            f.write(f"- Funcionou: {w}\n")
        for e in entry.get("errors", []):
            f.write(f"- Erro: {e}\n")
        if entry.get("comparison"):
            f.write(f"- Comparação: {entry['comparison']}\n")
        f.write(f"- Veredicto do dono: {entry.get('owner_verdict', 'pendente')}\n")
        for u in entry.get("preset_updates", []):
            f.write(f"- Preset: {u}\n")
    return entry


def load_registry():
    """Lê todo o registry (lista de dicts)."""
    if not os.path.exists(REGISTRY):
        return []
    out = []
    with open(REGISTRY, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line:
                out.append(json.loads(line))
    return out


def seed_disshavoc():
    """Semeia o registro com o trabalho REAL da DissHavoc (números dos
    relatórios existentes). Só registra o que foi medido — nada inventado."""
    entries = [
        {"project": "DissHavoc — final v1 (NASH VOCAL SIGNATURE)",
         "date": "2026-12-10",
         "profile": "approved", "design": "none",
         "measurements": {"lufs": -13.9, "tp": -1.8, "peak_dbfs": -2.20,
                          "clipping": 0, "sub_pct": 6.5},
         "worked": ["cadeia vocal aprovada (afftdn + x42-autotune + seca + latência 0)",
                    "vocal-mix LUFS -14,0 / TP -1,0"],
         "errors": ["beat reconstruído trocou 5 timbres FLEX por ZynAddSubFX",
                    "808 rebaixado -6,27 dB RMS (balanço por pico)",
                    "LP 120 Hz aparou o ataque do 808",
                    "masterização dupla: sub -9,34 dB do stem à final"],
         "comparison": "vocal aprovado pelo dono ('extraordinário'); beat reprovado (grave fraco, 808 sem presença)",
         "owner_verdict": "vocal APROVADO; beat REPROVADO — gerou NASH BEAT FIDELITY",
         "preset_updates": ["NASH VOCAL SIGNATURE v1.0 criado (aprovado)"]},
        {"project": "DissHavoc — final v2 (MASTER BEAT LOCK / LYNX)",
         "date": "2026-12-10",
         "profile": "approved", "design": "none",
         "measurements": {"lufs": -14.03, "tp": -1.00, "peak_dbfs": -1.02,
                          "clipping": 0, "sub_pct": 65.64},
         "worked": ["render LYNX bit-idêntico do .flp novo; polaridade corrigida",
                    "beat intocado exceto correção de polaridade; master única"],
         "errors": ["5 timbres FLEX viraram Sakura (aproximação — packs criptografados)"],
         "comparison": "sub 65,64% vs 56,40% da MixMaster_4; correlação com MM4 +0,3288",
         "owner_verdict": "aprovado o som; questionou se o beat era 'original' — respondido: não 100% (Sakura)",
         "preset_updates": ["nenhuma — cadeia aprovada mantida"]},
        {"project": "DissHavoc — v3 (808 +1,58 dB, throws)",
         "date": "2026-12-10",
         "profile": "approved", "design": "rapid",
         "measurements": {"lufs": -14.03, "tp": -1.00, "peak_dbfs": None,
                          "clipping": 0, "sub_pct": None},
         "worked": ["808 +1,58 dB na final vs v2; 4 delay throws; 3 reverb throws; 1 drop"],
         "errors": ["drop cortou um palavrão (110,43-111,30 s) — violou a regra de conteúdo explícito; hi-hat e clap sumindo em momentos"],
         "comparison": "dono: 'tá bem melhor', mas pediu hi-hat/clap audíveis, mais reverb, 'fresh air'",
         "owner_verdict": "aprovado com ressalvas — gerou a v4",
         "preset_updates": ["nenhuma — regra absoluta de conteúdo explícito registrada"]},
        {"project": "DissHavoc — VOCAL CHAOS (10 momentos)",
         "date": "2026-12-10",
         "profile": "approved", "design": "full",
         "measurements": {"lufs": -14.10, "tp": -1.05, "peak_dbfs": None,
                          "clipping": 0, "sub_pct": 53.67},
         "worked": ["10 momentos de vocal design; beat provado intacto por subtração (resíduo -140,6 dBFS)",
                    "duck do bus vocal nos hits de 808 (GR máx 4,48 dB)",
                    "nenhuma palavra cortada (regra de conteúdo explícito cumprida)"],
         "errors": ["primeira versão do lead usava só o canal esquerdo duplicado (pan colapsado) — detectado e corrigido",
                    "primeiro master saiu em 192 kHz — refeito em 44,1 kHz"],
         "comparison": "LUFS -14,10 vs v2 -14,03; beat intacto; design +6,88 dB nos throws",
         "owner_verdict": "pendente",
         "preset_updates": ["nenhuma — aguardando veredicto do dono"]},
        {"project": "DissHavoc — beat masterizado (MIX & MASTER PRESERVATION)",
         "date": "2026-12-10",
         "profile": "approved", "design": "none",
         "measurements": {"lufs": -14.00, "tp": -4.55, "peak_dbfs": None,
                          "clipping": 0, "sub_pct": 64.32},
         "worked": ["1 único EQ (+1 dB @ 150 Hz, Q 1,5) + ganho linear -1,79 dB; correlação original x master 0,99942",
                    "HP 30 Hz testado e DESCARTADO com prova (destrutivo no 808 de 33 Hz)"],
         "errors": [],
         "comparison": "LUFS -14,00 exato; crest 6,51 -> 7,22 dB sem comprimir",
         "owner_verdict": "pendente",
         "preset_updates": ["nenhuma — aguardando veredicto do dono"]},
    ]
    for e in entries:
        record(e)
    return len(entries)


if __name__ == "__main__":
    print(f"seed: {seed_disshavoc()} entradas registradas")
