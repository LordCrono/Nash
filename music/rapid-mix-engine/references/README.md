# BANCO DE REFERÊNCIAS — NASH90s / RAPID MIX ENGINE Ω

**Status:** estrutura v1.0 — 2026-12-10.
**Custo:** R$ 0.
**Escopo:** frente 3 da missão NASH90s (MUSICAL INTELLIGENCE & RAPID MIX ENGINE Ω).
**Documentos irmãos:** `../profiles/` (perfis de mix por artista), `../engine/` (motor de mix), `../learning/` (aprendizado), `../validation/` (validação). O banco de referências é a **matéria-prima medida** que alimenta os perfis — não os substitui.

---

## 1. O que é este banco

Um catálogo de **mapas de referência**: para cada música de referência, um documento que registra — com rótulos obrigatórios — o que foi ouvido, o que foi medido, o que é hipótese e o que ainda precisa ser testado. O banco serve a dois propósitos:

1. **Ensinar o Rapid Mix Engine** como soam as referências que o dono admira — estética vocal, cadeia de processamento provável, efeitos, camadas, mixagem e masterização.
2. **Preservar a honestidade** — nenhuma análise entra aqui sem evidência real. Um mapa vazio é honesto; um mapa inventado é falso e contamina o motor.

**O que este banco NÃO é:**
- Não é imitação de identidade vocal de nenhum artista — só características gerais de produção.
- Não é reprodução de gravações protegidas — nenhuma faixa de áudio de terceiros é copiada, hospedada ou distribuída aqui. As referências são analisadas a partir de áudio obtido legalmente (streaming, compra, ou arquivo enviado pelo dono) e **nunca** armazenadas neste repositório.
- Não é um atalho para copiar uma mix alheia — é um mapa de **princípios adaptáveis**, no mesmo espírito do `SMOKY-SOUND-SIGNATURE.md`.

---

## 2. Regra de honestidade (não negociável)

> **Analise SÓ músicas e materiais reais efetivamente ouvidos/disponíveis legalmente. NÃO invente análises de músicas não ouvidas.**

Consequências práticas:

- Como neste ambiente **não há áudio real das referências externas disponível**, o banco nasce com a estrutura pronta e **TODAS as análises externas marcadas como PENDENTE** — nunca preenchidas com invenção.
- A **única** análise com conteúdo real é a da **"DissHavoc" (MixMaster_4, do dono)**, porque existe medição real dela em `ai-producer/RELATORIO-REFERENCIA.md` e `ai-producer/SMOKY-SOUND-SIGNATURE.md`. Os números dela foram copiados com a fonte citada — nada além.
- Nenhum número, plugin, parâmetro, BPM, tom ou característica de qualquer outra música aparece neste banco enquanto não houver audição/medição real.
- Campo sem evidência fica com **"—"** e o motivo registrado. Nunca preencha um campo com palpite "para não deixar vazio".

**Violação desta regra = corrupção do banco.** Se um mapa contiver afirmação sem rótulo ou número sem fonte, ele deve ser revertido para PENDENTE.

---

## 3. Ciclo de vida de uma referência

```
PENDENTE → OUVIDA → MEDIDA → MAPA PRONTO
```

| Estado | O que significa | Critério para avançar |
|---|---|---|
| **PENDENTE** | Entrada criada no `index.json`; nenhum áudio real disponível para análise. Todos os campos de análise = "—". | Obter o áudio por via legal (streaming, compra, arquivo enviado pelo dono) e registrar a fonte em `fonte_legal`. |
| **OUVIDA** | Áudio ouvido por completo, com escuta estruturada (ver `analise-vocal.md`). Anotações qualitativas com rótulo [OUVIDO]. | Nenhuma afirmação quantitativa ainda — só percepção auditiva rotulada. |
| **MEDIDA** | Medições objetivas feitas com ferramentas (LUFS, TP, LRA, espectro por banda, estéreo, pitch, etc.) e registradas com método e fonte. Rótulo [MEDIDO]. | Todas as medições do checklist de `analise-vocal.md` executadas, ou o motivo da ausência registrado. |
| **MAPA PRONTO** | `mapa-<slug>.md` completo: todos os campos com rótulo, hipóteses marcadas como [HIPÓTESE] e itens abertos como [TESTAR]. Revisado contra a regra de honestidade. | Checklist de revisão (§5) aprovado. Só então o mapa pode alimentar um perfil em `../profiles/`. |

**Regras de transição:**
- Nunca pular estado (não ir de PENDENTE direto para MAPA PRONTO).
- Uma referência pode voltar de estado (ex.: nova medição contradiz uma hipótese → volta para MEDIDA com a hipótese corrigida).
- O `index.json` é a fonte de verdade do estado de cada referência — o estado no arquivo de mapa e no índice devem concordar.

---

## 4. Estrutura do banco

```
references/
  README.md              # este arquivo
  index.json             # catálogo — uma entrada por artista + DissHavoc
  template-mapa.md       # template do mapa por música (nunca vira mapa)
  analise-vocal.md       # framework de análise profunda dos vocais
  mapa-disshavoc.md      # o único mapa com conteúdo real (MixMaster_4)
  mapa-<slug>.md         # um arquivo por referência, criado quando sair de PENDENTE
```

- O **template nunca vira mapa**: cada mapa nasce como cópia preenchida do template, e o template continua vazio.
- Um arquivo `mapa-<slug>.md` **só é criado** quando a referência sai de PENDENTE (áudio real disponível). Antes disso, a entrada existe apenas no `index.json`.

---

## 5. Checklist de revisão de um mapa (antes de marcar MAPA PRONTO)

- [ ] Toda afirmação tem rótulo: [OUVIDO], [MEDIDO], [HIPÓTESE] ou [TESTAR]. Nenhuma afirmação sem rótulo.
- [ ] Todo [MEDIDO] cita método e fonte (arquivo, ferramenta, data).
- [ ] Todo [HIPÓTESE] declara a incerteza (o que falta para confirmar).
- [ ] Nenhum número, plugin ou parâmetro sem fonte.
- [ ] Campos sem evidência estão com "—" e motivo, não com palpite.
- [ ] Fonte legal do áudio registrada (serviço/plataforma ou arquivo do dono).
- [ ] Nenhuma afirmação de imitação de identidade vocal; só características gerais de produção.
- [ ] `index.json` atualizado com o mesmo estado e a mesma data.

---

## 6. Como adicionar uma nova referência

1. **Criar a entrada no `index.json`** com `status: "pendente"`, todos os campos de análise = "—" e `motivo` = "sem áudio real disponível para análise". Não criar ainda o arquivo de mapa.
2. **Obter o áudio legalmente** — streaming (ouvir na plataforma), compra, ou arquivo enviado pelo dono. Registrar em `fonte_legal` a origem exata. Nunca baixar de fonte pirata; nunca copiar o arquivo de áudio para este repositório.
3. **Ouvir** a faixa por completo, seguindo o framework de `analise-vocal.md`. Anotar com [OUVIDO]. Atualizar o status para `"ouvida"`.
4. **Medir** com as ferramentas do checklist (LUFS/TP/LRA, espectro por banda, correlação estéreo, pitch, etc.). Registrar método e valores com [MEDIDO]. Atualizar o status para `"medida"`.
5. **Criar o mapa** copiando `template-mapa.md` para `mapa-<slug>.md` e preenchendo cada seção com rótulos. Hipóteses de engenharia vão como [HIPÓTESE]; o que não dá para confirmar vira [TESTAR].
6. **Revisar** com o checklist do §5 e, se aprovado, marcar `"mapa_pronto"` no `index.json` e no cabeçalho do mapa.
7. **Só então** o mapa pode alimentar um perfil em `../profiles/` — nunca antes.

---

## 7. Estado atual do banco (2026-12-10)

| Referência | Estado | Conteúdo |
|---|---|---|
| DissHavoc / MixMaster_4 (Smoky) | **MAPA PRONTO** | Único mapa com conteúdo real — ver `mapa-disshavoc.md`. Números copiados de `RELATORIO-REFERENCIA.md` e `SMOKY-SOUND-SIGNATURE.md`, com fontes citadas. |
| Derek, Leviano, LH Chucro, Filipe Ret, Veigh, Teto, Matuê, BK', Djonga | **PENDENTE** | Sem áudio real disponível para análise. Campos = "—". |
| Travis Scott, Future, Young Thug, Playboi Carti, Don Toliver, 21 Savage, Kendrick Lamar, Kanye West | **PENDENTE** | Sem áudio real disponível para análise. Campos = "—". |

A lista de artistas é **ABERTA** — ponto de partida citado pelo dono. Novos artistas entram pelo mesmo processo do §6, sempre começando em PENDENTE.

---

## 8. Relação com os outros documentos

| Documento | Papel |
|---|---|
| `ai-producer/SMOKY-SOUND-SIGNATURE.md` | Perfil sonoro do dono — princípios com formato Princípio/Evidência/Referência/Adaptação/Status; a fonte dos números da DissHavoc. |
| `ai-producer/RELATORIO-REFERENCIA.md` | Relatório da análise real da DissHavoc — fonte primária das medições. |
| `standards/NASH-VOCAL-SIGNATURE.md` | Cadeia vocal aprovada — métricas de aceitação vocal que todo mapa deve comparar quando houver vocal medido. |
| `analise-vocal.md` (neste banco) | Framework de análise vocal usado por todos os mapas. |
| `../profiles/` | Perfis de mix derivados dos mapas prontos — nunca o contrário. |
