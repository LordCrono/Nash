# Integração Backend — Supabase (Nash Ω)

> Estado honesto: código implementado e testado localmente com fetch
> simulado. **Nada aqui foi validado ao vivo** contra o projeto real com
> a secret key — isso depende do dono inserir o secret (ver §2).
> R$ 0, plano Free apenas, sem merge/deploy nesta etapa.

## 1. Arquitetura em uma frase

Durable Objects são a **autoridade operacional** (estado vivo, decisão,
execução). O Postgres do Supabase é um **espelho consultável** e o
Storage guarda os arquivos privados (beats/fotos). Se o Supabase cair,
pausar ou estourar cota, o Nash continua operando pelo DO; o espelho
fica atrasado, nunca o contrário.

## 2. Publishable × secret: onde cada chave vive

| | Publishable (`sb_publishable_…`) | Secret (`sb_secret_…`) |
|---|---|---|
| Poder | Limitado por RLS; equivale ao papel `anon`/`authenticated` com JWT do usuário | Ignora RLS (service role); acesso total ao banco |
| Onde vive | Cliente (PWA), variáveis públicas do build | **Só** como secret do Worker e/ou secret do GitHub Actions |
| Quem insere | Pode ir no código/config pública | **O dono**, manualmente, no painel do Worker/Actions |
| Nunca | — | Nunca no repositório, nunca no frontend, nunca em chat/log |

Regras aplicadas no código (`src/backend-client.js`, `src/adapters.js`):

- Backend exige `SUPABASE_URL` (https) + `SUPABASE_SECRET_KEY`; sem
  qualquer um, erro fail-closed **antes de qualquer rede**.
- Secret com prefixo `sb_publishable_` é recusada (chave errada no
  lugar errado); publishable com prefixo `sb_secret_` também.
- Adaptadores de cliente (auth/storage) recusam a **presença** de
  `SUPABASE_SECRET_KEY` no ambiente — se ela vazou para o cliente, o
  erro aparece na construção, não depois.
- A secret só aparece nos headers `apikey`/`Authorization` das chamadas
  REST do backend. Nunca é retornada, nunca entra em erro/log: erros
  carregam só método, tabela e status HTTP.
- Configuração somente por variáveis de ambiente. Nenhuma URL/chave
  real no código.
- Chaves legadas (JWT) continuam aceitas pelo formato, mas o desenho é
  para as chaves novas com prefixo.

**Pendente do dono:** inserir `SUPABASE_SECRET_KEY` como secret do
Worker (e, se o heartbeat rodar em Actions, como secret do Actions).
Sem isso, o cliente backend não inicializa — por design.

## 3. Cliente backend (`src/backend-client.js`)

Server-side apenas. Métodos `insert/select/update/remove/upsert` sobre
allowlist fechada de tabelas (`conversations`, `messages`, `memories`,
`preferences`, `projects`, `decisions`, `missions`, `checkpoints`,
`agent_runs`, `library_items`, `media_assets`, `heartbeat`,
`usage_snapshots`), identificadores de coluna/filtro validados por
regex estrita, `update`/`remove` exigindo ao menos um filtro (nunca
operação em massa), timeout real via `AbortController` (padrão 8s) e
erros tratáveis sem vazar headers/corpo.

## 4. Espelho DO → Postgres (atrás de flag, desligado por padrão)

Fluxo desenhado, **desligado por padrão** até validação ao vivo:

1. DO grava a verdade (autoridade) e responde ao usuário sem esperar o
   espelho.
2. Se a flag do espelho estiver ligada, o backend chama
   `createMemoryMirror(backend).mirrorMemory({ ownerId, namespace, key, value })`,
   que faz `upsert` em `memories` com `onConflict: owner_id,namespace,key`
   (idempotente: repetir a mesma escrita não duplica).
3. Falha do espelho **não** desfaz nem bloqueia a operação do DO; é
   registrada para reconciliação posterior (replay do upsert).
4. `readMemory` é consulta/conveniência. Em conflito DO × Postgres,
   o DO vence e o espelho é reescrito a partir dele.

Ligar a flag exige, nesta ordem: secret inserido pelo dono → smoke
test ao vivo de insert/select/upsert numa linha descartável → só então
espelho contínuo.

## 5. Heartbeat real + agendamento gratuito

`backend.heartbeat(source)` faz **INSERT real** na tabela `heartbeat`
e retorna a linha inserida (`id`, `created_at`) — escrita verificável,
não SELECT disfarçado. `runHeartbeat({ backend, sink, source })`
(`src/heartbeat-runner.js`) executa uma vez, registra sucesso **ou
falha** num sink persistente obrigatório injetado (sem sink, erro —
registro importante não vive só em memória) e não lança por falha de
rede. Sem loop, sem agendamento interno.

Desenho de agendamento gratuito (**PENDENTE DE ATIVAÇÃO** — nada disso
está ligado, e prevenção de pausa **não** está comprovada):

- **GitHub Actions 2×/dia** (cron do workflow chamando o runner com
  `source: 'actions'`; secret no Actions inserido pelo dono), e/ou
- **Cron Trigger do Worker** (2×/dia, `source: 'worker-cron'`; secret
  no Worker).

Duas execuções diárias mantêm atividade bem dentro da janela de pausa
de ~7 dias do Free **se** a escrita contar como atividade do projeto —
hipótese razoável, mas só o tempo valida. Até ativar e observar,
tratar como não comprovado.

## 6. Projeto pausado: comportamento esperado

No Free, projeto sem atividade por ~7 dias pode ser pausado. Pausado:

- Chamadas REST/Auth/Storage falham (erro de rede/HTTP) — o cliente
  backend transforma em erro tratável com método/tabela/status, sem
  vazar segredo; o runner registra a falha no sink e retorna
  `{ ok: false, error }`.
- O Nash segue operando pelos Durable Objects; espelho e bibliotecas
  ficam indisponíveis/atrasados, sem perda da autoridade.
- Reativação é manual no painel do Supabase pelo dono (Free). Depois
  de reativar, reconciliar o espelho a partir do DO (upserts
  idempotentes) e confirmar com um heartbeat real.
- O sink do heartbeat é a prova histórica: sequência de falhas
  registrada = evidência de pausa/indisponibilidade, não achismo.

## 7. Limites Free e comportamento ao atingir cada um

| Limite (Free) | Ao atingir | Comportamento desenhado |
|---|---|---|
| Banco 500 MB | Escrita recusada / projeto restrito | Espelho para de gravar (erro registrado); DO segue autoridade; podar espelho antigo (checkpoints/runs) antes de qualquer upgrade — R$ 0 é regra |
| Storage 1 GB | Upload recusado | Upload falha com erro tratável; nada é apagado automaticamente; dono decide o que sai (beats/fotos são dele) |
| Arquivo 50 MB | Upload recusado | Validar tamanho antes de enviar e avisar; sem compressão silenciosa que altere o beat |
| Egress 5 GB + 5 GB (cache) | Throttling/bloqueio no ciclo | URLs assinadas com TTL ≤ 3600s, download sob demanda, sem pré-carregar biblioteca inteira |
| MAU 50k (auth) | Novos logins afetados | Uso é do dono (cadastro público desligado); limite não é gargalo realista |
| Pausa ~7 dias sem atividade | Projeto pausado (§6) | Heartbeat agendado (pendente de ativação) + reativação manual se pausar |
| Sem backup automático | Perda no Supabase é definitiva | DO é a autoridade e a fonte de reconstrução do espelho; arquivos originais não vivem só no Storage sem cópia do dono |

Em todos os casos: **sem cobrança automática, sem upgrade silencioso**.
Estourar cota degrada o espelho/biblioteca, nunca gera fatura e nunca
derruba a autoridade (DO).

## 8. Estado de cada adaptador

Fonte única: `ADAPTER_STATUS` em `src/adapters.js` (congelado).

| Adaptador | Estado | Significado |
|---|---|---|
| auth | `implemented-untested-live` | `signInWithPassword/getUser/refreshSession/signOut` só com publishable key; testado com fetch simulado; **sem validação ao vivo** |
| storage | `implemented-untested-live` | Buckets `beats/fotos/studio`, path obrigatoriamente `${ownerId}/…` sem `..`, TTL de URL assinada ≤ 3600s, publishable + JWT do usuário; sem validação ao vivo |
| memory | `implemented-untested-live` | Espelho via upsert server-side atrás de flag (§4); sem validação ao vivo |
| realtime | `pending` | **Não integrado**: `createRealtimeAdapter()` lança erro explícito. Limites Free de Realtime não verificados; nada depende dele |

## 9. O que falta para sair do "untested-live"

1. Dono insere `SUPABASE_SECRET_KEY` como secret do Worker/Actions.
2. Smoke test ao vivo (linha descartável: insert/select/upsert/remove
   + heartbeat real + leitura da última linha).
3. Login real do dono via adaptador auth e upload/download de arquivo
   descartável num bucket, com URL assinada.
4. Ativar agendamento do heartbeat e observar o sink por alguns dias.
5. Só então ligar a flag do espelho DO → Postgres.
