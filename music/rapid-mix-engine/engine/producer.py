#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — producer (Fase C do PLANO-FASES.md).

Pipeline de decisão do produtor: recebe os JSONs de análise (analyzer v2)
+ o perfil SMOKY SOUND SIGNATURE v1.0 (valores de referência abaixo) e
devolve a ESTRATÉGIA (lista de problemas -> ações -> parâmetros).

REGRA DE OURO: uma decisão só entra na estratégia se (a) tiver uma medição
que a dispare, (b) tiver uma ação definida, (c) for registrada com
antes/depois. NENHUMA decisão sem medição. Se o analyzer disser
"desconhecido", o pipeline PARA e pede ao humano — não inventa.

Referências do perfil (SMOKY SOUND SIGNATURE v1.0, D1-D6):
  - loudness alvo: LUFS -14,0 / TP -1,0 dBTP (D4, padrão Nash)
  - balanço voz/beat: vocal +1,5 dB à frente (D5, versão Nash)
  - sub 20-60 Hz: 50-56% da energia total (referência MM4)
  - cauda a cappella mantida (D3)
  - cadeia vocal aprovada: NASH VOCAL SIGNATURE v1.0
"""
import json

# Referências do perfil (valores medidos na MixMaster_4 / cadeia aprovada).
PROFILE = {
    "target_lufs": -14.0,
    "target_tp_dbTP": -1.0,
    "vocal_gain_db": 1.5,
    "beat_gain_db": 0.0,
    "sub_pct_range": (50.0, 56.0),
    "lead_target_rms_db": -18.0,
    "layer_target_rms_db": -22.0,
    "lra_range": (2.0, 3.0),
    "crest_range": (9.0, 10.0),
    "stereo_corr_min": 0.95,
}

# Regras de detecção (Fase C §4): problema, condição medida, ação, limiar.
RULES = [
    {"id": "R1-noise", "problem": "Ruído estacionário alto",
     "condition": "RMS do silêncio da intro > -55 dBFS",
     "threshold": -55.0, "action": "afftdn nr=12 nf=-50 (padrão aprovado)",
     "params": {"nr": 12, "nf": -50}},
    {"id": "R2-tuning", "problem": "Afinação fora da escala",
     "condition": "mediana |desvio| > 40 cents (janela 30-90 s)",
     "threshold": 40.0, "action": "x42-autotune, escala medida, corr 0,7",
     "params": {"corr": 0.7, "tuning": 440}},
    {"id": "R3-sibilance", "problem": "Sibilância alta",
     "condition": "sibilância > 35%",
     "threshold": 0.35, "action": "de-esser dinâmico (deesser nativo)",
     "params": {"threshold_ratio": 0.35}},
    {"id": "R4-buried-voice", "problem": "Voz enterrada",
     "condition": "RMS vocal < RMS beat - 6 dB na mix",
     "threshold": -6.0, "action": "ganho vocal por alvo RMS (-18 dBFS lead)",
     "params": {"lead_target_rms_db": -18.0}},
    {"id": "R5-masking", "problem": "Mascaramento vocal x beat",
     "condition": "mesma banda com energia alta nos dois (>25%)",
     "threshold": 25.0, "action": "EQ corretiva NA VOZ na banda em conflito",
     "params": {}},
    {"id": "R6-clipping", "problem": "Clipping",
     "condition": "amostras >= 0,99 > 0,1%",
     "threshold": 0.001, "action": "redução de ganho (trim)",
     "params": {}},
    {"id": "R7-peak", "problem": "Pico acima do teto",
     "condition": "pico > -1,0 dBFS pré-master",
     "threshold": -1.0, "action": "trim + re-render (laço do produtor)",
     "params": {"target_peak_db": -3.0}},
    {"id": "R8-phase", "problem": "Fase/mono",
     "condition": "correlação < 0,3 ou perda mono > 3 dB",
     "threshold": 0.3, "action": "sinalizar + não entregar sem revisão humana",
     "params": {"mono_loss_max_db": 3.0}},
]


def _band_pct(bands, name):
    return bands.get(name, {}).get("pct", 0.0) if bands else 0.0


def build_strategy(vocal, beat, profile_name="approved", design="full"):
    """Gera a estratégia de produção. Devolve dict com decisions + stop.
    vocal/beat: JSONs do analyzer_v2. Se qualquer um for 'desconhecido',
    a estratégia PARA (stop) com o motivo — não inventa."""
    decisions = []
    stop = None

    for role, a in (("vocal", vocal), ("beat", beat)):
        if a.get("kind") == "desconhecido":
            stop = (f"classificação de {role} = 'desconhecido' "
                    f"(confiança {a.get('kindConfidence')}) — pipeline parado; "
                    f"é preciso identificar o arquivo antes de produzir")
            return {"profile": profile_name, "design": design,
                    "decisions": decisions, "stop": stop}

    # R1 — ruído: usa o piso de ruído do analyzer (intro aproximada).
    noise = vocal.get("noiseFloorDb")
    if noise is not None and noise > -55:
        decisions.append({"rule": "R1-noise",
                          "measurement": f"piso de ruído {noise} dBFS",
                          "action": "afftdn nr=12 nf=-50", "params": {"nr": 12, "nf": -50}})
    # R2 — afinação: desvio de pitch (cents) — usar pitchStdCents como proxy
    # da mediana |desvio| quando a medição dedicada não existir.
    std_cents = vocal.get("pitchStdCents")
    if std_cents is not None and std_cents > 40:
        decisions.append({"rule": "R2-tuning",
                          "measurement": f"desvio de pitch {std_cents} cents",
                          "action": "x42-autotune, escala medida, corr 0,7",
                          "params": {"corr": 0.7, "tuning": 440,
                                     "key": vocal.get("key"),
                                     "key_confidence": vocal.get("keyConfidence")}})
    # R3 — sibilância.
    sib = vocal.get("sibilanceRatio")
    if sib is not None and sib > 0.35:
        decisions.append({"rule": "R3-sibilance",
                          "measurement": f"sibilância {sibil:.2f}",
                          "action": "de-esser dinâmico",
                          "params": {"threshold_ratio": 0.35}})
    # R4 — voz enterrada: compara RMS vocal vs beat.
    rv, rb = vocal.get("rms"), beat.get("rms")
    if rv is not None and rb is not None and rv > 0 and rb > 0:
        import math
        diff = 20 * math.log10(rv / rb)
        if diff < -6:
            decisions.append({"rule": "R4-buried-voice",
                              "measurement": f"RMS vocal {diff:.1f} dB abaixo do beat",
                              "action": "ganho vocal por alvo RMS (-18 dBFS lead)",
                              "params": {"lead_target_rms_db": -18.0}})
    # R5 — mascaramento: bandas em conflito.
    vb, bb = vocal.get("bands", {}), beat.get("bands", {})
    conflicts = []
    for name in ("20-60", "60-120", "120-250", "250-500", "500-1000",
                 "1-2k", "2-4k", "4-8k", "8-16k"):
        if _band_pct(vb, name) > 25 and _band_pct(bb, name) > 25:
            conflicts.append(name)
    if conflicts:
        decisions.append({"rule": "R5-masking",
                          "measurement": f"bandas em conflito: {', '.join(conflicts)}",
                          "action": "EQ corretiva NA VOZ nas bandas em conflito",
                          "params": {"bands": conflicts}})
    # R6 — clipping (vocal ou beat).
    for role, a in (("vocal", vocal), ("beat", beat)):
        if (a.get("clippingRatio") or 0) > 0.001:
            decisions.append({"rule": "R6-clipping",
                              "measurement": f"{role}: clipping {a['clippingRatio']:.4f}",
                              "action": "redução de ganho (trim)",
                              "params": {"role": role}})
    # R7 — pico acima do teto (pré-master: usa o pico do arquivo).
    for role, a in (("vocal", vocal), ("beat", beat)):
        import math
        pk = a.get("peak")
        if pk and 20 * math.log10(pk) > -1.0:
            decisions.append({"rule": "R7-peak",
                              "measurement": f"{role}: pico {20 * math.log10(pk):.2f} dBFS",
                              "action": "trim + re-render (laço do produtor)",
                              "params": {"role": role, "target_peak_db": -3.0}})
    # R8 — fase/mono.
    for role, a in (("vocal", vocal), ("beat", beat)):
        ph = a.get("phase", {})
        if ph.get("flag"):
            decisions.append({"rule": "R8-phase",
                              "measurement": f"{role}: {ph['flag']}",
                              "action": "sinalizar + não entregar sem revisão humana",
                              "params": {"role": role}})

    # Decisões de base (sempre presentes, vindas do perfil aprovado):
    base = [
        {"rule": "BASE-vocal-chain",
         "measurement": "cadeia NASH VOCAL SIGNATURE v1.0 (aprovada)",
         "action": "aplicar cadeia aprovada ao vocal (ou usar vocal-mix já tratado)",
         "params": {"chain": "approved-v1.0"}},
        {"rule": "BASE-balance",
         "measurement": f"perfil D5: vocal +{PROFILE['vocal_gain_db']} dB, beat {PROFILE['beat_gain_db']} dB",
         "action": "balanço voz/beat do perfil",
         "params": {"vocal_gain_db": PROFILE["vocal_gain_db"],
                    "beat_gain_db": PROFILE["beat_gain_db"]}},
        {"rule": "BASE-master",
         "measurement": f"perfil D4: LUFS {PROFILE['target_lufs']}, TP {PROFILE['target_tp_dbTP']} dBTP",
         "action": "master loudnorm dual-pass linear, uma só passada no caminho do beat",
         "params": {"lufs": PROFILE["target_lufs"], "tp": PROFILE["target_tp_dbTP"]}},
        {"rule": "BASE-beat-fidelity",
         "measurement": "NASH BEAT FIDELITY v1.0 — beat só leitura",
         "action": "beat intocado (só ganho global); conflitos resolvidos na voz",
         "params": {}},
    ]
    return {"profile": profile_name, "design": design,
            "decisions": base + decisions, "stop": stop,
            "rules_fired": [d["rule"] for d in decisions]}


if __name__ == "__main__":
    import sys
    v = json.load(open(sys.argv[1]))
    b = json.load(open(sys.argv[2]))
    print(json.dumps(build_strategy(v, b), indent=2, ensure_ascii=False))
