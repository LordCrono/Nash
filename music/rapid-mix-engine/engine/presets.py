#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — presets (perfis vocais e estilos de mixagem).

O perfil "approved" é a cadeia NASH VOCAL SIGNATURE v1.0 — APROVADA pelo
dono, medida na DissHavoc. É a base de tudo; os outros 8 perfis são DELTAS
sobre ela (não cadeias separadas).

Os 8 perfis artísticos (Brazilian Melodic Rap, Boom Bap, Modern Trap,
Melodic Trap, Dark Trap, Atmospheric Trap, Aggressive Rap, Clean Studio
Rap) são conjuntos de parâmetros derivados dos 5 perfis de vocal-chains.js
(FASE 1) + da cadeia aprovada. HONESTIDADE: eles NÃO foram validados por
uma produção real cada — o status de cada um é "defined — pending
validation". Nenhum deles afirma reproduzir o som de um artista específico;
referências de artistas são características gerais de produção, nunca
imitação de identidade vocal nem reprodução de gravações protegidas.

Regra de evolução (igual à do VOCAL SIGNATURE §9): um perfil só muda de
status para "validated" depois de uma produção real medida com ele + escuta
do dono. Sem isso, o perfil continua como ponto de partida, não como verdade.
"""
import json

# Cadeia aprovada (NASH VOCAL SIGNATURE v1.0) — valores medidos na DissHavoc.
APPROVED_CHAIN = {
    "name": "approved",
    "label": "NASH VOCAL SIGNATURE v1.0 (aprovada)",
    "status": "approved",
    "evidence": "DissHavoc, 2026-12-10 — dono: 'resultado extraordinário'",
    "noise": {"tool": "afftdn", "nr": 12, "nf": -50},
    "tuning": {"tool": "x42-autotune", "corr": 0.7, "tuning": 440,
               "bias": 0.5, "filter": 0.1, "scale": "measured"},
    "dry": {"highpass_hz": 80, "cut_300_db": -3, "cut_900_db": -2,
            "comp_ratio": 4, "comp_threshold_db": -18, "comp_makeup_db": 3,
            "deesser_hz": 6500, "deesser_db": -5,
            "presence_hz": 5000, "presence_db": 4},
    "mix": {"lead_target_rms_db": -18.0, "layer_target_rms_db": -22.0,
            "pans": [0, -0.25, 0.25],
            "reverb": {"where": "lead only", "tool": "aecho",
                       "delay_ms": [60, 120], "wet": 0.15},
            "delay": {"where": "layers only", "tool": "aecho",
                      "ms": "sixteenth @ BPM", "feedback": 0.30, "wet": 0.12}},
    "balance": {"vocal_gain_db": 1.5, "beat_gain_db": 0.0},
    "master": {"lufs": -14.0, "tp_dbTP": -1.0},
}

# Perfil "approved-v4" — CADEIA COMPLETA do padrão oficial DissHavoc v4
# (RELATORIO-v4.md §5, §6, §8, §11; dono 22:39 -03: "MANTENHA ESSE PADRÃO").
# NÃO é um delta sobre o approved: ele muda tuning, reverb de base, design,
# fresh air e master. O perfil "approved" (v1.0) NÃO foi alterado.
# Status: "defined — pending validation" até a validação passar + escuta do dono.
APPROVED_V4 = {
    "name": "approved-v4",
    "label": "NASH VOCAL SIGNATURE v4 (padrão oficial DissHavoc v4)",
    "status": "defined — pending validation",
    "evidence": "DissHavoc v4, RELATORIO-v4.md — dono 22:39 -03: 'MANTENHA ESSE PADRÃO'",
    # Cadeia dry aprovada v1.0 PRESERVADA (o vocal-mix já vem tratado; a
    # afinação extra é aplicada POR CIMA, via Mid — não refaz a cadeia).
    "dry": {"highpass_hz": 80, "cut_300_db": -3, "cut_900_db": -2,
            "comp_ratio": 4, "comp_threshold_db": -18, "comp_makeup_db": 3,
            "deesser_hz": 6500, "deesser_db": -5,
            "presence_hz": 5000, "presence_db": 4},
    # Auto-Tune extra (v4 §8): x42-autotune via Mid (canal Mid do vocal-mix),
    # corr 0,95 / filter 0,05, escala Lá menor (22), tuning 440, bias 0,5.
    # Side intacto; latência medida e compensada; makeup p/ RMS do Mid original.
    "mid_tune": {"tool": "x42-autotune (fat1#scales, via lv2file)", "via": "mid",
                 "corr": 0.95, "filter": 0.05, "bias": 0.5, "tuning": 440,
                 "scale": "Am (22)",
                 "note": "aplicado por cima do vocal-mix aprovado, só no Mid; "
                         "Side intacto; imagem estéreo preservada (L/R 0,966)"},
    # Reverb de base (v4 §5.1): send contínuo -16 dB em toda a voz, mesma IR
    # da v3 (sintética estéreo, RT60 0,8 s, energia unitária normalizada,
    # 3 early reflections), somado em paralelo — o dry nunca é processado.
    "base_reverb": {"send_db": -16.0,
                    "ir": "sintética estéreo, RT60 0,8 s, energia unitária "
                          "normalizada, 3 early reflections (mesma da v3)",
                    "where": "voz inteira, contínuo, paralelo"},
    # Design v4 (v4 §5.2): 8 delay throws + 3 reverb throws, tempos exatos.
    "design": "v4",
    "delay_throws": [
        {"id": "D1", "t_end": 3.60, "pan": -0.18},
        {"id": "D2", "t_end": 9.15, "pan": -0.18},
        {"id": "D3", "t_end": 13.55, "pan": 0.18},
        {"id": "D4", "t_end": 17.10, "pan": -0.18},
        {"id": "D5", "t_end": 20.55, "pan": 0.18},
        {"id": "D6", "t_end": 24.85, "pan": 0.18},
        {"id": "D7", "t_end": 117.90, "pan": -0.18},
        {"id": "D8", "t_end": 122.25, "pan": 0.18},
    ],
    "delay_throw_params": {"spacing": "colcheia pontuada @138 BPM = 0,326 s",
                           "feedback": 0.32, "echoes": 4,
                           "lowpass": "progressivo (one-pole alpha 0,5)",
                           "first_echo_db": -7, "fade_out_s": 0.3,
                           "source_s": 0.35},
    "reverb_throws": [
        {"id": "R1", "t_end": 35.20},
        {"id": "R2", "t_end": 114.50},
        {"id": "R3", "t_end": 132.60},
    ],
    "reverb_throw_params": {"level_db": -14, "fade_out_s": 0.2,
                            "source_s": 0.40, "ir": "mesma da base"},
    # Automações de volume da voz, mantidas da v3 (v4 §5.2). Nenhum drop.
    "volume_automations": [
        {"id": "ponte", "t0": 97.39, "t1": 111.30, "db": 0.5},
        {"id": "reentrada", "t0": 111.30, "t1": 113.30, "db": 1.0},
    ],
    "volume_automation_params": {"ramp_s": 0.3},
    # Fresh air (v4 §6): bus paralelo HP 10 kHz (Butterworth 4ª ordem,
    # zero-phase) + tanh (drive 2,0), ganho resolvido p/ +1,5 dB em 12-16 kHz
    # no premaster. Na v4 o ganho resolvido foi 0,10 (-20 dB).
    "fresh_air": {"hp_hz": 10000, "drive": 2.0, "gain_solved_v4": 0.10,
                  "target_12_16k_db": 1.5, "where": "premaster (mix beat+voz)"},
    # Deltas de stems do beat v4 (v4 §4, §7) — com os RÓTULOS CORRETOS
    # (v6 RELATORIO-v6.md §1: a v4/v5 chamava o stem 11 de "clap" e o stem 12
    # de "hi-hat" — OS DOIS RÓTULOS ESTAVAM ERRADOS; stem N = canal N-1 do .flp).
    # O engine usa o beat como arquivo único: os deltas entram pelo arquivo
    # beat_v4 (reproduzível dos stems — ver RELATORIO-APPROVED-V4.md §beat).
    "beat_deltas": {
        "note": "deltas lineares somados ao render (polaridade invertida, x-1)",
        "stem_4": {"channel": "CH3 'Ouhboy 808s'", "sound": "808 sub", "g": 0.16},
        "stem_11": {"channel": "CH10 'Attack Shaker 02'", "sound": "OPEN HAT",
                    "g": 0.09},
        "stem_12": {"channel": "CH11 'Attack Shaker 07'", "sound": "OPEN HAT",
                    "g": 0.14},
        "not_touched_in_v4": {
            "stem_1": "CH0 '808 CH' — closed hi-hat (o hi-hat REAL, não tocado na v4)",
            "stem_2": "CH1 '14in Rim' — rim/clap do backbeat (o clap REAL, não tocado na v4)",
        },
    },
    # A v4 NÃO usa sidechain duck (não há duck na mix v4) — o engine respeita.
    "sidechain_duck": False,
    "balance": {"vocal_gain_db": 1.5, "beat_gain_db": 0.0},
    # Master (v4 §11): sem HP 30 Hz (padrão do engine); LUFS -14,0 / TP -1,0.
    # Tolerância de TP aprovada pelo dono 23:15 -03: teto + banda [-1,5, -1,0]
    # dBTP; trim sempre do TP medido no arquivo renderizado; margem 0,05 dB.
    "master": {"lufs": -14.0, "tp_dbTP": -1.0, "hp": None,
               "tp_tolerance_dbTP": [-1.5, -1.0], "tp_trim_margin_db": 0.05},
    # Referência de verificação (só leitura): o vocal afinado da v4, produzido
    # pelo tune_full.py. O pipeline compara o seu Mid-tuning com este arquivo
    # e registra a correlação — não o usa como insumo.
    "verification_reference": {
        "tuned_vocal": "/home/hatch/workspace/nash-music-studio/sessions/"
                       "disshavoc-vocal/v4/work/vocal-mix-v4-tuned.wav",
        "tuned_vocal_sha256": "e2e7815b627b3d19599ca837b3a4152d4ebb500c072ba39c1cc3525a289929ab",
        "beat_v4": "/home/hatch/workspace/nash-music-studio/sessions/"
                   "disshavoc-vocal/v4/work/beat_v4_f32.wav",
        "beat_v4_sha256": "72939688bf283317d82f342d460b160acd49c0163d9552ec261dceadfbe940c6",
    },
}

# 8 perfis artísticos: deltas sobre a cadeia aprovada.
# Cada delta muda SÓ o que o estilo pede; o resto herda do aprovado.
ARTISTIC_PROFILES = {
    "brazilian-melodic-rap": {
        "label": "Brazilian Melodic Rap",
        "description": "Rap melódico nacional: voz cantada/rimada com corpo, presença suave, reverb presente mas contido.",
        "status": "defined — pending validation",
        "delta": {"dry": {"presence_db": 3, "presence_hz": 4000},
                  "mix": {"reverb": {"wet": 0.18}},
                  "design": "rapid",
                  "balance": {"vocal_gain_db": 1.5}},
    },
    "boombap": {
        "label": "Boom Bap",
        "description": "Voz seca e direta, pouca ambiência, bateria à frente; reverb mínimo, delay quase ausente.",
        "status": "defined — pending validation",
        "delta": {"dry": {"highpass_hz": 100, "comp_ratio": 3,
                          "comp_makeup_db": 2, "deesser_db": -3,
                          "presence_db": 2, "presence_hz": 3500},
                  "mix": {"reverb": {"wet": 0.08}, "delay": {"wet": 0.0}},
                  "design": "none",
                  "balance": {"vocal_gain_db": 1.0}},
    },
    "modern-trap": {
        "label": "Modern Trap",
        "description": "Voz processada e presente, 808 protagonista, delay/reverb como atmosfera; é o perfil base do trap (cadeia aprovada).",
        "status": "defined — pending validation",
        "delta": {"design": "rapid",
                  "balance": {"vocal_gain_db": 1.5}},
    },
    "melodic-trap": {
        "label": "Melodic Trap",
        "description": "Trap melódico: voz com mais afinação perceptível (corr maior), doubles agudos, reverb longo nas frases.",
        "status": "defined — pending validation",
        "delta": {"tuning": {"corr": 0.85},
                  "mix": {"reverb": {"wet": 0.20}},
                  "design": "full",
                  "balance": {"vocal_gain_db": 1.5}},
    },
    "dark-trap": {
        "label": "Dark Trap",
        "description": "Trap escuro: voz grave e filtrada em momentos, saturação leve, reverb denso, pouca presença aguda.",
        "status": "defined — pending validation",
        "delta": {"dry": {"presence_db": 2, "presence_hz": 4000},
                  "mix": {"reverb": {"wet": 0.20}},
                  "design": "rapid",
                  "balance": {"vocal_gain_db": 1.0}},
    },
    "atmospheric-trap": {
        "label": "Atmospheric Trap",
        "description": "Trap atmosférico: voz espaçosa, washes de reverb, doubles graves/agudos, caudas longas.",
        "status": "defined — pending validation",
        "delta": {"mix": {"reverb": {"wet": 0.22}},
                  "design": "full",
                  "balance": {"vocal_gain_db": 1.0}},
    },
    "aggressive-rap": {
        "label": "Aggressive Rap",
        "description": "Rap agressivo: voz seca, compressão mais presente, pouca ambiência, impacto direto.",
        "status": "defined — pending validation",
        "delta": {"dry": {"comp_ratio": 5, "comp_makeup_db": 4,
                          "presence_db": 5, "presence_hz": 5000},
                  "mix": {"reverb": {"wet": 0.08}, "delay": {"wet": 0.08}},
                  "design": "rapid",
                  "balance": {"vocal_gain_db": 2.0}},
    },
    "clean-studio-rap": {
        "label": "Clean Studio Rap",
        "description": "Rap limpo de estúdio: voz transparente, ruído mínimo, EQ suave, ambiência discreta.",
        "status": "defined — pending validation",
        "delta": {"noise": {"nr": 12},
                  "dry": {"presence_db": 3, "presence_hz": 4500},
                  "mix": {"reverb": {"wet": 0.10}},
                  "design": "none",
                  "balance": {"vocal_gain_db": 1.5}},
    },
}


def get_profile(name):
    """Devolve o perfil resolvido (aprovado + delta). 'approved' = base pura.
    'approved-v4' = cadeia completa do padrão oficial v4 (não é delta)."""
    if name == "approved":
        return dict(APPROVED_CHAIN)
    if name == "approved-v4":
        import copy
        return copy.deepcopy(APPROVED_V4)
    if name not in ARTISTIC_PROFILES:
        raise ValueError(f"perfil desconhecido: {name} "
                         f"(disponíveis: approved + {sorted(ARTISTIC_PROFILES)})")
    prof = ARTISTIC_PROFILES[name]
    merged = {"name": name, "label": prof["label"],
              "description": prof["description"], "status": prof["status"]}
    # delta raso sobre a cadeia aprovada (só as chaves do delta mudam)
    base = {k: (dict(v) if isinstance(v, dict) else v)
            for k, v in APPROVED_CHAIN.items() if k not in ("name", "label", "status", "evidence")}
    for k, v in prof["delta"].items():
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            base[k] = {**base[k], **v}
        else:
            base[k] = v
    merged.update(base)
    merged["design"] = prof["delta"].get("design", "rapid")
    return merged


def list_profiles():
    out = {"approved": {"label": APPROVED_CHAIN["label"],
                        "status": APPROVED_CHAIN["status"]},
           "approved-v4": {"label": APPROVED_V4["label"],
                           "status": APPROVED_V4["status"]}}
    for k, v in ARTISTIC_PROFILES.items():
        out[k] = {"label": v["label"], "status": v["status"]}
    return out


if __name__ == "__main__":
    print(json.dumps(list_profiles(), indent=2, ensure_ascii=False))
