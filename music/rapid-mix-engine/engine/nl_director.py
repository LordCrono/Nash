#!/usr/bin/env python3
"""NASH RAPID MIX ENGINE — nl_director (NL Music Director, FASE B / FRENTE 3).

Tradutor de comando em pt-BR -> parametros tecnicos do Rapid Mix Engine.
Arquivo NOVO (FASE B, FRENTE 3). Nao modifica o engine existente: nao toca
em presets.py, vocal_design.py, rapid_mix.py nem treat_vocal.py.

Regra de honestidade: cada intencao mapeada CITA a fonte (qual comando real
do dono a justifica). Intencao sem fonte e marcada como "hipotese, nao
validada" e NAO entra no mapeamento ativo.

Comandos reais validados (7 — unico conjunto de validacao):
  C1 "voce pode mixar" (WhatsApp, 2026-12-10 21:39 -03) — autorizacao p/ mixar o beat.
  C2 "ta bem melhor" + "hi-hat e clap somem em alguns momentos" + "mais
     efeitos/reverb" + "fresh air" (WhatsApp, 2026-12-10 21:55 -03) — v4.
  C3 "mais Auto-Tune, no estilo geral de Felipe Ret / Menor Toddy / Jovem Dex /
     Tz da Coronel — mais presente/marcado" (audio, 2026-12-10 22:03 -03) — v4 §8.
  C4 "testar tirar as batidas do 808 no compasso 4" + "mais automacoes na voz" +
     "pesquisar/implementar a 'travadinha do Derek' (Recayd Mob) e outros
     efeitos vocais" (WhatsApp, 2026-12-10 22:41 -03) — v5.
  C5 "open hats muito altos — abaixar" + "hi-hat e clap sobem um pouco mais" +
     "mais throws no fim das frases, com mais frequencia" + "vamos brincar —
     mais travadinhas COM MODERACAO (sem cansar) + outros efeitos vocais
     criativos, a criterio da producao" (WhatsApp, 2026-12-10 23:06-23:10 -03) — v6.
  C6 "ta cada vez melhor. Vamos deixar assim por enquanto." (audio, 2026-12-11
     00:22 -03) — veredicto da v8: aprovar por ora e pausar a mix.
  C7 "Junte meu vocal com esse beat, aplique Auto-Tune, deixe minha voz mais
     encorpada, adicione reverb e delay, trap melodico com referencias de
     Travis Scott, entregue a musica pronta" (missao NASH AI MUSIC PRODUCER,
     2026-12-10 16:43 -03) — comando canonico de producao por linguagem natural.

Referencias de artistas sao caracteristicas gerais de producao (estilo),
nunca imitacao de identidade vocal nem reproducao de gravacoes protegidas:
o diretor registra apenas uma tag de estilo; nenhum parametro copia a voz
de ninguem.

Alvo tecnico quando o comando pede o som da v4 (perfil approved-v4, em
construcao pela FRENTE 1 — AINDA NAO existe em presets.py; o diretor o
cita como string-alvo, sem importar presets):
  reverb de base -16 dB; 8 delay throws (D1 3,60 s, D2 9,15 s, D3 13,55 s,
  D4 17,10 s, D5 20,55 s, D6 24,85 s, D7 117,90 s, D8 122,25 s — colcheia
  pontuada @138 BPM = 0,326 s, 1o eco -7 dB); 3 reverb throws (R1 35,20 s,
  R2 114,50 s, R3 132,60 s, nivel -14 dB); fresh air +1,44 dB em 12-16 kHz
  (HP 10 kHz + tanh); Auto-Tune corr 0,95 / filter 0,05 via Mid; master sem
  HP; LUFS -14,03 / TP -1,00. Tolerancia de TP aprovada pelo dono
  (2026-12-10 23:15 -03): teto + banda [-1,5, -1,0] dBTP, trim do TP medido.

Uso:
  python nl_director.py --command "mais reverb na voz"
  python nl_director.py --validate   # roda os 7 comandos reais e imprime JSON
  from nl_director import translate; translate("mais Auto-Tune")
"""
import argparse
import json
import re
import unicodedata

# ---------------------------------------------------------------------------
# Alvo v4 (especificacao da FRENTE 1; valores copiados do briefing, nao inventados)
# ---------------------------------------------------------------------------
V4_TARGET = {
    "profile": "approved-v4",
    "status": "em construcao pela FRENTE 1 — ainda nao existe em presets.py",
    "base_reverb_db": -16,
    "delay_throws": {"count": 8, "times_s": [3.60, 9.15, 13.55, 17.10, 20.55, 24.85, 117.90, 122.25],
                     "spacing": "colcheia pontuada @138 BPM = 0,326 s", "first_echo_db": -7},
    "reverb_throws": {"count": 3, "times_s": [35.20, 114.50, 132.60], "level_db": -14},
    "fresh_air_db": 1.44,
    "fresh_air_band": "12-16 kHz (HP 10 kHz + tanh)",
    "tuning": {"corr": 0.95, "filter": 0.05, "via": "Mid"},
    "master": {"highpass": None, "lufs": -14.03, "tp_dbTP": -1.00},
    "tp_tolerance_dbTP": [-1.5, -1.0],
}

# ---------------------------------------------------------------------------
# Normalizacao
# ---------------------------------------------------------------------------

def normalize(text):
    """Minusculas + sem acento (p/ matching). O original e preservado a parte."""
    t = unicodedata.normalize("NFKD", text.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = re.sub(r"[^a-z0-9\s]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


# ---------------------------------------------------------------------------
# Intensidade: "mais" / "um pouco mais" / "bem mais" / "muito" -> magnitude
# ---------------------------------------------------------------------------
# magnitude multiplica o delta-base da intencao. Direcao -1 = abaixar/menos.
INTENSITY_PATTERNS = [
    (r"\bbem mais\b|\bmuito mais\b|\b bem mais \b", 2.0),
    (r"\bum pouco mais\b|\bum pouquinho mais\b|\bum pouco\b|\bso um pouco\b", 0.5),
    (r"\bmuito\b|\bbastante\b", 1.5),
    (r"\bmais\b", 1.0),
]
DOWN_PATTERNS = [r"\babaixar\b", r"\babaixa\b", r"\bmenos\b", r"\btirar\b",
                 r"\bremover\b", r"\bsem\b", r"\bdiminuir\b", r"\bbaixar\b"]


def extract_intensity(norm_text):
    """Intensidade GLOBAL (fallback p/ o comando inteiro). A traducao usa a
    intensidade LOCAL (por intencao) — ver _local_intensity. Global existe
    so p/ compatibilidade/CLI."""
    direction = -1 if any(re.search(p, norm_text) for p in DOWN_PATTERNS) else 1
    for pat, mag in INTENSITY_PATTERNS:
        if re.search(pat, norm_text):
            return mag, direction
    return 1.0, direction


def _segment_intensity(segment):
    """Intensidade DENTRO de um trecho (clausula) do comando.

    CORRECAO (validacao 2026-12-11, 2a rodada): a janela de +-60 caracteres
    sangrava entre clausulas. Em C5, 'open hats muito altos — abaixar' +
    'hi-hat e clap sobem um pouco mais': a janela do hi-hat alcancava o
    'abaixar' da clausula anterior e invertia os deltas (hi-hat -1,0 dB em
    vez de +1,0; open hat +1,0 em vez de -2,0). A unidade correta e a
    clausula (separada por virgula/ponto): cada pedido carrega sua propria
    intensidade e direcao.
    """
    direction = -1 if any(re.search(p, segment) for p in DOWN_PATTERNS) else 1
    for pat, mag in INTENSITY_PATTERNS:
        if re.search(pat, segment):
            return mag, direction
    return 1.0, direction


def _clauses(norm):
    """Divide o comando normalizado em clausulas (virgula/ponto/ponto-e-virgula).

    ATENCAO: normalize() apaga pontuacao — por isso as clausulas sao
    separadas ANTES da normalizacao (ver translate()). Esta funcao recebe
    o texto ORIGINAL; cada clausula sai normalizada.
    """
    return [normalize(c) for c in re.split(r"[.,;:]+", norm) if c.strip()]


# ---------------------------------------------------------------------------
# Intencoes — cada uma com: padroes (texto normalizado), fonte (comando real),
# e mapeamento p/ parametros do engine. Sem fonte -> hipotese (inativa).
# ---------------------------------------------------------------------------
# Formato do mapeamento: chaves do dict "params" sao parametros do engine:
#   profile, design, tuning{corr,filter}, reverb{base_db,wet_delta},
#   delay_throws{count_delta,frequency}, fresh_air_db, balance{vocal_gain_db},
#   stems{hihat_db,clap_db,open_hat_db,808_db}, arrangement{...},
#   vocal_design{stutter,automation}, beat_mix_allowed, action, loudness{...}
INTENTS = [
    {
        "id": "authorize_beat_mix",
        "label": "autorizacao para mixar o beat",
        "patterns": [r"\bpode mixar\b", r"\bmixar o beat\b", r"\bvoce pode mixar\b",
                     r"\bmixa o beat\b", r"\bmexe no beat\b"],
        "source": "C1 — 'voce pode mixar' (WhatsApp, 2026-12-10 21:39 -03)",
        "params": {"beat_mix_allowed": True},
        "note": "Antes de C1 o beat era intocavel; depois, deltas por stem (ex.: 808 +1,58 dB na v3).",
    },
    {
        "id": "stem_hihat_clap_up",
        "label": "hi-hat e clap mais presentes",
        "patterns": [r"\bhi hat e clap\b", r"\bclap e hi hat\b",
                     r"\bhi hat\b.*\bsomem\b", r"\bclap\b.*\bsomem\b",
                     r"\bhi hat\b.*\bsobem\b", r"\bclap\b.*\bsobem\b",
                     r"\bhi hat\b.*\bsobe\b", r"\bhi hat e clap sobem\b"],
        "source": "C2 — 'hi-hat e clap somem em alguns momentos' (21:55 -03); C5 — 'hi-hat e clap sobem um pouco mais' (23:06-23:10 -03)",
        "params": {"stems": {"hihat_db": 2.0, "clap_db": 2.0}},
        "note": "v4: hi-hat/clap +2,0 dB em 8-16 kHz (deltas g11=0,09, g12=0,14 por stem). Magnitude escala com a intensidade ('um pouco mais' -> 0,5x = +1,0 dB).",
    },
    {
        "id": "stem_open_hat_down",
        "label": "open hats mais baixos",
        "patterns": [r"\bopen hat", r"\bopen hats\b", r"\bchapeu aberto\b"],
        "source": "C5 — 'open hats muito altos — abaixar' (23:06-23:10 -03)",
        "params": {"stems": {"open_hat_db": -2.0}},
        "note": "Open hat e hi-hat (fechado) sao stems distintos: NAO confundir. C5 pede open hat PARA BAIXO e hi-hat PARA CIMA no mesmo comando.",
    },
    {
        "id": "reverb_up",
        "label": "mais reverb / mais efeitos / voz com mais espaco",
        "patterns": [r"\bmais reverb\b", r"\bmais efeito", r"\bmais espaco\b",
                     r"\bmais ambiencia\b", r"\breverb maior\b",
                     r"\badicione reverb\b", r"\bcom reverb\b"],
        "source": "C2 — 'mais efeitos/reverb' (21:55 -03), esclarecido: reverb maior NA VOZ INTEIRA; C7 — 'adicione reverb e delay' (16:43 -03)",
        "params": {"reverb": {"base_db": -16, "wet_delta": 0.05},
                   "profile": "approved-v4"},
        "note": "Ambiguidade registrada: 'mais efeitos' pode ser reverb de base OU throws; a v4 fez os dois (base -16 dB + 3 reverb throws -14 dB). O diretor mapeia p/ base e sinaliza a ambiguidade.",
    },
    {
        "id": "delay_throws_up",
        "label": "mais delay / throws no fim das frases",
        "patterns": [r"\bmais delay\b", r"\bmais throws\b", r"\bthrows no fim",
                     r"\b eco\b", r"\brepeticao\b", r"\badicione .* delay\b",
                     r"\bdelay\b"],
        "source": "C5 — 'mais throws no fim das frases, com mais frequencia' (23:06-23:10 -03); C7 — 'adicione reverb e delay' (16:43 -03)",
        "params": {"delay_throws": {"count_delta": 2, "frequency": "mais frequente",
                                     "placement": "fim das frases"},
                   "profile": "approved-v4"},
        "note": "v4: 8 delay throws (colcheia pontuada @138, 1o eco -7 dB). 'Com mais frequencia' aumenta a contagem, nao o nivel.",
    },
    {
        "id": "tuning_up",
        "label": "mais Auto-Tune / afinação mais marcada",
        "patterns": [r"\bmais auto tune\b", r"\bmais autotune\b", r"\baplique auto tune\b",
                     r"\bmais afinacao\b", r"\bmais marcado\b", r"\bauto tune\b",
                     r"\bautotune\b"],
        "source": "C3 — 'mais Auto-Tune, no estilo geral de Felipe Ret / Menor Toddy / Jovem Dex / Tz da Coronel — mais presente/marcado' (22:03 -03); C7 — 'aplique Auto-Tune' (16:43 -03)",
        "params": {"tuning": {"corr": 0.95, "filter": 0.05, "via": "Mid"},
                   "profile": "approved-v4"},
        "note": "v4 §8: corr 0,95/filter 0,05 via Mid. Nomes de artistas -> tag de estilo apenas (caracteristicas gerais de producao); nunca imitacao de identidade vocal.",
    },
    {
        "id": "fresh_air",
        "label": "fresh air / brilho / agudo",
        "patterns": [r"\bfresh air\b", r"\b ar \b", r"\bmais brilho\b", r"\bmais agudo",
                     r"\bagudo\b.*\bmais\b"],
        "source": "C2 — 'fresh air' (21:55 -03)",
        "params": {"fresh_air_db": 1.44, "fresh_air_band": "12-16 kHz (HP 10 kHz + tanh)",
                   "profile": "approved-v4"},
        "note": "v4: fresh air paralelo -> +1,44 dB em 12-16 kHz no premaster.",
    },
    {
        "id": "vocal_body",
        "label": "voz mais encorpada / presente / na frente",
        "patterns": [r"\bvoz mais encorpada\b", r"\bvoz mais presente\b",
                     r"\bvoz na frente\b", r"\bminha voz mais\b",
                     r"\bdeixe minha voz\b"],
        "source": "C7 — 'deixe minha voz mais encorpada' (16:43 -03)",
        "params": {"balance": {"vocal_gain_db": 1.5},
                   "profile": "melodic-trap"},
        "note": "C7 e o unico comando que pede corpo/presenca da voz explicitamente; 1,5 dB e o ganho do perfil aprovado (presets.py).",
    },
    {
        "id": "arrangement_808_bar4",
        "label": "tirar as batidas do 808 no compasso 4",
        "patterns": [r"\btirar .* 808\b", r"\b808 no compasso 4\b", r"\bsem 808 no compasso\b",
                     r"\btirar as batidas do 808\b"],
        "source": "C4 — 'testar tirar as batidas do 808 no compasso 4' (22:41 -03)",
        "params": {"arrangement": {"remove_808_bar": 4, "mode": "testar"}},
        "note": "'Testar' = modo de teste, nao remocao definitiva: o diretor marca mode=testar e pede A/B com o dono.",
    },
    {
        "id": "vocal_automation",
        "label": "mais automacoes na voz",
        "patterns": [r"\bmais automacoes na voz\b", r"\bautomacoes na voz\b",
                     r"\bmais automacao\b"],
        "source": "C4 — 'mais automacoes na voz' (22:41 -03)",
        "params": {"vocal_design": {"automation": True, "design": "full"}},
        "note": "Automacao = variacao de parametros ao longo da musica (ex.: M9 abertura de filtro). Sem valores numericos no comando: o diretor so liga o design full.",
    },
    {
        "id": "stutter",
        "label": "travadinha / stutter / cortar a voz",
        "patterns": [r"\btravadinha", r"\bstutter\b", r"\bcortar a voz\b",
                     r"\btravadinhas\b"],
        "source": "C4 — \"'travadinha do Derek' (Recayd Mob)\" (22:41 -03); C5 — 'mais travadinhas COM MODERACAO (sem cansar)' (23:06-23:10 -03)",
        "params": {"vocal_design": {"stutter": True, "moderation": "com moderacao",
                                     "design": "full"}},
        "note": "PARCIAL: o builder generico de stutter existe (vocal_design M7 — ultima silaba 4x a cada semicolcheia), mas a variante especifica 'do Derek' NAO e um builder provado do engine — e hipotese, nao validada. 'Com moderacao' limita a frequencia (nao repetir em toda frase).",
    },
    {
        "id": "creative_effects",
        "label": "outros efeitos vocais criativos, a criterio da producao",
        "patterns": [r"\boutros efeitos vocais\b", r"\befeitos vocais criativos\b",
                     r"\ba criterio da producao\b", r"\bvamos brincar\b"],
        "source": "C5 — 'outros efeitos vocais criativos, a criterio da producao' (23:06-23:10 -03)",
        "params": {"design": "full"},
        "note": "Delegacao aberta: o diretor so pode ligar design=full (os 10 momentos provados). Efeitos NOVOS nao listados nao sao inventados — ficam como pendencia p/ a producao propor e o dono aprovar.",
    },
    {
        "id": "approve_pause",
        "label": "aprovar por ora / pausar a mix",
        "patterns": [r"\bdeixar assim por enquanto\b", r"\bvamos deixar assim\b",
                     r"\bta bom por enquanto\b", r"\bdeixa assim\b",
                     r"\bpausar\b", r"\bta cada vez melhor\b"],
        "source": "C6 — 'ta cada vez melhor. Vamos deixar assim por enquanto.' (00:22 -03)",
        "params": {"action": "approve_and_pause"},
        "note": "Acao, nao parametro de mix: aprova a versao atual e PAUSA novas iteracoes. Nao gera delta nenhum.",
    },
    {
        "id": "partial_approval",
        "label": "aprovacao parcial ('ta bem melhor' / 'ta cada vez melhor')",
        "patterns": [r"\bta bem melhor\b", r"\bta cada vez melhor\b",
                     r"\bmuito melhor\b"],
        "source": "C2 — 'ta bem melhor' (21:55 -03); C6 — 'ta cada vez melhor' (00:22 -03)",
        "params": {"action": "acknowledge_progress"},
        "note": "Sinal de direcao (continuar no mesmo caminho), nao de parada: C2 veio ACOMPANHADO de correcoes; C6 veio com 'deixar assim'. O diretor distingue pelos outros intents presentes.",
    },
    {
        "id": "produce_song",
        "label": "produzir a musica (vocal + beat, entregar pronta)",
        "patterns": [r"\bjunte meu vocal com esse beat\b", r"\bentregue a musica pronta\b",
                     r"\bmusica pronta\b", r"\btrap melodico\b"],
        "source": "C7 — missao NASH AI MUSIC PRODUCER (16:43 -03)",
        "params": {"profile": "melodic-trap", "design": "full",
                   "loudness": {"lufs": -14.0, "tp_dbTP": -1.0,
                                "tp_band_dbTP": [-1.5, -1.0]},
                   "action": "produce_and_deliver"},
        "note": "Comando canonico: junta vocal+beat, afina, encorpa, reverb+delay, trap melodico, entrega pronta. 'Trap melodico' -> perfil melodic-trap (delta corr 0,85/reverb 0,20 em presets.py) como ponto de partida; a v4 (corr 0,95) e o alvo quando o dono pede o som atual.",
    },
]

# Intencoes SEM fonte em comando real — hipoteses, NAO entram no mapeamento ativo.
HYPOTHESES = [
    {"id": "hyp_bass_up", "label": "mais grave / mais 808 (generico)",
     "patterns": [r"\bmais grave\b", r"\bmais 808\b"],
     "status": "hipotese, nao validada",
     "reason": "Nenhum comando real do dono pede 'mais grave/808' generico. O unico pedido sobre 808 e C4 (TIRAR no compasso 4). Nao mapear."},
    {"id": "hyp_dry_voice", "label": "voz mais seca",
     "patterns": [r"\bvoz seca\b"],
     "status": "hipotese, nao validada — ver nota",
     "reason": "O padrao 'voz seca' aparece em reverb_up como DIAGNOSTICO ('voz soando seca' -> mais reverb, C2). Sozinho, sem contexto, e ambiguo: pode ser pedido de secura (perfil boombap) ou diagnostico. Nao mapear como pedido de voz seca."},
    {"id": "hyp_derek_variant", "label": "variante especifica 'travadinha do Derek'",
     "patterns": [r"\btravadinha do derek\b"],
     "status": "hipotese, nao validada",
     "reason": "C4 pede 'pesquisar/implementar' — e um pedido de PESQUISA, nao um parametro conhecido. Nenhum builder 'Derek' existe no engine. Mapeado apenas p/ stutter generico (M7), com ressalva."},
    {"id": "hyp_louder", "label": "mais alto / mais volume (generico)",
     "patterns": [r"\bmais alto\b", r"\bmais volume\b"],
     "status": "hipotese, nao validada",
     "reason": "Nenhum comando real pede volume generico. Loudness e alvo fixo do engine (LUFS -14 / TP -1,0, banda aprovada). Nao mapear."},
]

# Estilos (tags apenas — caracteristicas gerais de producao, nunca identidade vocal).
STYLE_TAGS = {
    "felipe ret": "trap BR melodico — referencia de estilo (C3)",
    "menor toddy": "trap BR melodico — referencia de estilo (C3)",
    "jovem dex": "trap BR melodico — referencia de estilo (C3)",
    "tz da coronel": "trap BR melodico — referencia de estilo (C3)",
    "travis scott": "trap melodico — referencia de estilo (C7)",
    "recayd mob": "coletivo — origem da 'travadinha do Derek' (C4)",
    "derek": "origem da 'travadinha do Derek' (C4)",
}


# ---------------------------------------------------------------------------
# Traducao
# ---------------------------------------------------------------------------

def _scale_params(params, magnitude, direction):
    """Escala os deltas numericos pela intensidade; direcao -1 inverte deltas
    de stem (abaixar) mas NAO inverte flags booleanas nem acoes."""
    out = {}
    for k, v in params.items():
        if isinstance(v, dict):
            out[k] = _scale_params(v, magnitude, direction)
        elif isinstance(v, (int, float)) and not isinstance(v, bool):
            # deltas de stem / dB escalam; valores-alvo absolutos (corr, base_db,
            # fresh_air_db, lufs, tp) NAO escalam — sao o alvo, nao o delta.
            if k in ("hihat_db", "clap_db", "open_hat_db", "808_db"):
                out[k] = round(v * magnitude * direction, 2)
            elif k == "count_delta":
                out[k] = max(1, int(round(v * magnitude)))
            else:
                out[k] = v
        else:
            out[k] = v
    return out


def translate(command):
    """Traduz um comando pt-BR -> dict com intencoes, parametros e ressalvas.
    Nunca inventa: o que nao casa com nenhuma intencao vai p/ 'uncovered'."""
    original = command
    norm = normalize(command)
    # Clausulas separadas no ORIGINAL (a normalizacao apaga a pontuacao).
    clauses = _clauses(original)
    intents = []
    params = {}
    sources = []
    ambiguities = []
    uncovered = []

    for intent in INTENTS:
        hit_clause = None
        for clause in clauses:
            if any(re.search(p, clause) for p in intent["patterns"]):
                hit_clause = clause
                break
        if hit_clause:
            magnitude, direction = _segment_intensity(hit_clause)
            scaled = _scale_params(intent["params"], magnitude, direction)
            # 'com moderacao' so vale quando o comando diz isso (C5); C4 nao diz.
            if intent["id"] == "stutter":
                mod = "com moderacao" if ("moderacao" in norm or "sem cansar" in norm) else None
                scaled.setdefault("vocal_design", {})["moderation"] = mod
            intents.append({"id": intent["id"], "label": intent["label"],
                            "source": intent["source"], "params": scaled,
                            "intensity": {"magnitude": magnitude, "direction": direction}})
            sources.append(intent["source"])
            # mescla (raso, por chave; dicts aninhados mesclam chave a chave).
            # Precedencia de acao: 'approve_and_pause' (C6) nunca e sobrescrita
            # por 'acknowledge_progress' (a aprovacao parcial vem junto do elogio).
            for k, v in scaled.items():
                if k == "action" and params.get("action") == "approve_and_pause":
                    continue
                if isinstance(v, dict) and isinstance(params.get(k), dict):
                    params[k] = {**params[k], **v}
                else:
                    params[k] = v

    # tags de estilo (nomes de artistas/coletivos citados)
    styles = [tag for tag in STYLE_TAGS if tag in norm]

    # ressalvas conhecidas
    if any(i["id"] == "reverb_up" for i in intents) and "mais efeito" in norm:
        ambiguities.append("'mais efeitos/reverb' e ambiguo: mapeado p/ reverb de base "
                           "(-16 dB) + throws; a v4 fez os dois, mas o comando nao distingue.")
    if any(i["id"] == "stutter" for i in intents) and "derek" in norm:
        ambiguities.append("'travadinha do Derek' nao tem builder provado no engine: "
                           "mapeado p/ stutter generico (M7); a variante especifica e hipotese.")
    if any(i["id"] == "creative_effects" for i in intents):
        ambiguities.append("Delegacao aberta ('a criterio da producao'): so liga design=full; "
                           "efeitos novos precisam de proposta + aprovacao do dono, nao sao inventados.")
    if any(i["id"] == "stem_open_hat_down" for i in intents) and \
       any(i["id"] == "stem_hihat_clap_up" for i in intents):
        ambiguities.append("Open hat (abaixar) x hi-hat fechado (subir) no mesmo comando: "
                           "stems distintos, deltas opostos — nao confundir.")
    if any(i["id"] == "partial_approval" for i in intents) and \
       not any(i["id"] == "approve_pause" for i in intents):
        ambiguities.append("Aprovacao parcial ('ta bem melhor') SEM ordem de pausa: "
                           "continuar iterando nas correcoes que acompanham o elogio.")
    if any(i["id"] == "approve_pause" for i in intents) and len(intents) > 2:
        ambiguities.append("Ordem de pausa acompanhada de outros pedidos: a pausa vale p/ "
                           "a versao atual; novos pedidos ficam p/ a proxima iteracao, nao p/ agora.")
    if not intents:
        uncovered.append("nenhuma intencao conhecida casa com este comando")
    if "voz seca" in norm and not any(i["id"] == "reverb_up" for i in intents):
        uncovered.append("'voz seca' sozinha e ambigua: em C2 era diagnostico "
                         "('voz soando seca' -> MAIS reverb); sozinha pode ser pedido "
                         "de voz seca (perfil boombap). Nao mapeado — pedir esclarecimento ao dono.")
    if "sem reverb" in norm:
        uncovered.append("'sem reverb' nao tem mapeamento: nenhum comando real pede "
                         "remover reverb; o perfil boombap (wet 0,08) e o ponto de partida "
                         "mais proximo, nao validado p/ esse pedido.")

    # perfil sugerido: v4 quando ha pedido do som atual; senao o do mapeamento.
    profile = params.get("profile", "approved")
    return {
        "command_original": original,
        "command_normalized": norm,
        # intensidade: local, por intencao (ver _local_intensity) — vai dentro
        # de cada item de "intents", nao no topo.
        "intents": intents,
        "params": params,
        "profile_suggested": profile,
        "style_tags": styles,
        "sources": sorted(set(sources)),
        "ambiguities": ambiguities,
        "uncovered": uncovered,
        "hypotheses_not_mapped": [h["id"] for h in HYPOTHESES],
    }


# ---------------------------------------------------------------------------
# Validacao — os 7 comandos reais + o que foi de fato executado
# ---------------------------------------------------------------------------
REAL_COMMANDS = [
    {"id": "C1", "command": "voce pode mixar",
     "source": "WhatsApp, 2026-12-10 21:39 -03",
     "executed": "Beat liberado p/ mix a partir da v3: deltas por stem (808 +1,58 dB na v3; hi-hat/clap na v4). Antes, beat intocavel.",
     "expected_intents": ["authorize_beat_mix"]},
    {"id": "C2", "command": "ta bem melhor. hi-hat e clap somem em alguns momentos. mais efeitos, mais reverb. fresh air",
     "source": "WhatsApp, 2026-12-10 21:55 -03 (feedback da v3)",
     "executed": "v4 — as 4 correcoes: (1) hi-hat/clap +2,0 dB 8-16 kHz; (2) reverb de base -16 dB na voz inteira; (3) fresh air +1,44 dB 12-16 kHz; (4) palavrao restaurado (regra absoluta).",
     "expected_intents": ["partial_approval", "stem_hihat_clap_up", "reverb_up", "fresh_air"]},
    {"id": "C3", "command": "mais Auto-Tune, no estilo geral de Felipe Ret, Menor Toddy, Jovem Dex, Tz da Coronel — mais presente, mais marcado",
     "source": "audio, 2026-12-10 22:03 -03",
     "executed": "v4 §8: Auto-Tune extra via Mid, corr 0,95 / filter 0,05 (mediana 33,3 -> 23,4 cents).",
     "expected_intents": ["tuning_up"]},
    {"id": "C4", "command": "testar tirar as batidas do 808 no compasso 4. mais automacoes na voz. pesquisar e implementar a travadinha do Derek, do Recayd Mob, e outros efeitos vocais",
     "source": "WhatsApp, 2026-12-10 22:41 -03 (origem da v5)",
     "executed": "v5 (memoria): remocao-teste do 808 no compasso 4 + mais automacoes + travadinha. A variante especifica 'do Derek' nao tem builder provado registrado.",
     "expected_intents": ["arrangement_808_bar4", "vocal_automation", "stutter", "creative_effects"]},
    {"id": "C5", "command": "open hats muito altos, abaixar. hi-hat e clap sobem um pouco mais. mais throws no fim das frases, com mais frequencia. vamos brincar: mais travadinhas com moderacao, sem cansar, e outros efeitos vocais criativos, a criterio da producao",
     "source": "WhatsApp, 2026-12-10 23:06-23:10 -03 (origem da v6)",
     "executed": "v6 (memoria): open hats abaixados; hi-hat/clap subiram um pouco; mais throws no fim das frases com mais frequencia; travadinhas com moderacao + efeitos criativos.",
     "expected_intents": ["stem_open_hat_down", "stem_hihat_clap_up", "delay_throws_up", "stutter", "creative_effects"]},
    {"id": "C6", "command": "ta cada vez melhor. Vamos deixar assim por enquanto.",
     "source": "audio, 2026-12-11 00:22 -03 (veredicto da v8)",
     "executed": "v8 aprovada por ora; mix pausada. Nenhum delta novo.",
     "expected_intents": ["approve_pause", "partial_approval"]},
    {"id": "C7", "command": "Junte meu vocal com esse beat, aplique Auto-Tune, deixe minha voz mais encorpada, adicione reverb e delay, trap melodico com referencias de Travis Scott, entregue a musica pronta",
     "source": "missao NASH AI MUSIC PRODUCER, 2026-12-10 16:43 -03",
     "executed": "Missao canonica: vocal+beat, Auto-Tune, voz encorpada, reverb+delay, trap melodico, musica pronta (pipeline do Rapid Mix Engine).",
     "expected_intents": ["produce_song", "tuning_up", "vocal_body", "reverb_up", "delay_throws_up"]},
]


def validate():
    """Roda o tradutor sobre os 7 comandos reais e compara com o executado.
    Devolve {results, summary}. Veredicto por comando: match / partial / miss."""
    results = []
    for c in REAL_COMMANDS:
        out = translate(c["command"])
        got = [i["id"] for i in out["intents"]]
        missing = [e for e in c["expected_intents"] if e not in got]
        extra = [g for g in got if g not in c["expected_intents"]]
        if not missing and not extra and not out["ambiguities"]:
            verdict = "match"
        elif set(c["expected_intents"]) & set(got):
            verdict = "partial"
        else:
            verdict = "miss"
        results.append({
            "id": c["id"], "command": c["command"], "source": c["source"],
            "intents_detected": got,
            "expected_intents": c["expected_intents"],
            "missing": missing, "extra": extra,
            "params": out["params"],
            "profile_suggested": out["profile_suggested"],
            "style_tags": out["style_tags"],
            "intensities": {i["id"]: i["intensity"] for i in out["intents"]},
            "ambiguities": out["ambiguities"],
            "uncovered": out["uncovered"],
            "executed": c["executed"],
            "verdict": verdict,
        })
    summary = {
        "total": len(results),
        "match": sum(1 for r in results if r["verdict"] == "match"),
        "partial": sum(1 for r in results if r["verdict"] == "partial"),
        "miss": sum(1 for r in results if r["verdict"] == "miss"),
        "not_covered": [r["id"] for r in results if r["uncovered"]],
    }
    return {"results": results, "summary": summary}


def main():
    ap = argparse.ArgumentParser(description="NL Music Director — tradutor pt-BR -> params do Rapid Mix Engine")
    ap.add_argument("--command", default=None, help="comando em pt-BR p/ traduzir")
    ap.add_argument("--validate", action="store_true", help="valida os 7 comandos reais do dono")
    args = ap.parse_args()
    if args.validate:
        print(json.dumps(validate(), indent=2, ensure_ascii=False))
    elif args.command:
        print(json.dumps(translate(args.command), indent=2, ensure_ascii=False))
    else:
        ap.print_help()
        raise SystemExit(2)


if __name__ == "__main__":
    main()
