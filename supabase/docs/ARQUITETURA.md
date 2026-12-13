# Arquitetura proposta — Supabase Free-first no NASH

**Regra absoluta: R$ 0.** Só plano Free, sem cartão, sem upgrade, sem
cobrança automática. Estourar cota no Free gera restrição de serviço, não
fatura — e o Free Resource Manager corta antes, nos limites internos.

## Diagrama

```mermaid
flowchart TB
  subgraph PWA["PWA 2.0.1 — GitHub Pages (repo público)"]
    UI["Bibliotecas / Studio / chat"]
  end

  subgraph SB["Supabase — projeto Free (1 de 2)"]
    AUTH["Auth (JWT, cadastro público desligado)"]
    PG[("Postgres 500 MB<br/>metadados + memória-espelho")]
    ST[("Storage 1 GB<br/>buckets privados beats/fotos/studio")]
    RLS["RLS por owner_id = auth.uid()"]
  end

  subgraph CF["Cloudflare — Worker fechado (CORE)"]
    WORKER["Worker nash-preview-mcp<br/>auth própria mantida"]
    DO[("Durable Object NashMemory<br/>storage sqlite — fonte operacional")]
    FRM["Free Resource Manager<br/>limites internos + anti-pausa"]
  end

  NEON["Neon Auth (existente)<br/>verificação JWT — sem mudança"]
  GHA["GitHub Actions agendado<br/>heartbeat anti-pausa redundante"]

  UI -->|"publishable key + JWT do usuário"| AUTH
  UI -->|"REST, só o que a RLS permitir"| PG
  UI -->|"signed URL curta / upload autenticado"| ST
  AUTH --> RLS
  RLS --- PG
  RLS --- ST
  WORKER --> DO
  WORKER -->|"secret key só aqui (secret do Worker)<br/>espelho assíncrono de memória"| PG
  WORKER --> FRM
  FRM -->|"heartbeat = atividade real de banco"| PG
  GHA -->|"heartbeat redundante"| PG
  WORKER -.->|"verifica JWT (como hoje)"| NEON
```

## Fonte única de verdade por entidade

| Entidade | Fonte de verdade | Espelho/cópia | Observação |
|---|---|---|---|
| Memória operacional do CORE, jobs, checkpoints vivos | Durable Object | Postgres (`memories`, `checkpoints`) | Espelho consultável; primário só com prova + decisão do dono |
| Conversas/chats | Durable Object | Postgres (`conversations`, `messages`) | Idem |
| Arquivos de beats/fotos/Studio | Supabase Storage (bucket privado) | Originais fora do Supabase (dono) | Nunca só no Supabase: sem backup gerenciado no Free |
| Metadados das bibliotecas/mídia | Postgres (`library_items`, `media_assets`) | — | `storage_path` sem signed URL |
| Identidade para RLS | Supabase Auth (`auth.uid()`) | — | Cadastro público desligado |
| Sessão do CORE | Worker (cookie próprio) | — | Não trocar a fechadura no mesmo passo |
| Identidade Neon | Neon Auth | — | Sem mudança nesta missão |
| Uso/cotas | Free Resource Manager + `usage_snapshots` | Dashboard Supabase | Limites internos abaixo das cotas |

## Papel de cada provedor (abstração modular)

- **Supabase:** Postgres estruturado, Auth/RLS, Storage privado, Realtime e
  Edge Functions apenas dentro dos limites Free verificados (limites de
  Realtime/Functions ainda **não verificados** — conferir no dashboard
  antes de depender; nada nesta entrega depende deles).
- **Cloudflare (Worker/DO):** execução e fonte operacional atual. R2 fica
  como plano B e só com decisão financeira explícita do dono (exige método
  de pagamento e cobra excedente).
- **Neon:** auth existente; nenhum dado novo vai para lá nesta missão.
- **SQLite:** backend do DO; sem arquivo local novo.

A interface comum é `src/provider-abstraction.js` (insert/select/update/
remove/heartbeat). Provedores sem adaptador provado falham fechado com o
motivo — nunca fingem funcionar.

## Cotas Free verificadas (2026-12-13) × consumo estimado

| Recurso | Cota Free | Consumo estimado inicial | Folga |
|---|---|---|---|
| Banco | 500 MB | metadados + espelho textual: poucos MB | grande, com retenção de eventos |
| Storage | 1 GB | 4 beats + 25 fotos: dezenas de MB | grande |
| Arquivo máx. | 50 MB | MP3 final cabe; WAV master não sobe | ok |
| Egress | 5+5 GB/mês | streaming pessoal: bem abaixo | ok p/ uso pessoal |
| Auth MAU | 50.000 | 1 usuário | irrelevante |
| Projetos ativos | 2 | 1 (segundo fica p/ staging) | ok |
| Pausa | ~7 dias baixa atividade | heartbeat 48 h em camadas | mitigado, não eliminado |
| Backups | **não incluídos** | export próprio agendado (etapa futura) | responsabilidade nossa |

Limites internos do Free Resource Manager: alerta a 70% da cota, corte de
operações que consomem cota a 90% (leitura/exclusão sempre permitidas),
teto por arquivo de 50 MB, heartbeat devido a 48 h e crítico a 5 dias.

## Segurança

- RLS obrigatória em toda tabela privada; isolamento por `owner_id`.
- Buckets privados; caminho `<owner_uid>/...`; signed URL com TTL curto,
  nunca salva em banco/log.
- Publishable key pode ir ao frontend; **secret key só em backend
  controlado** (secret do Worker/Actions), nunca no repo/PWA/chat.
- Cliente fail-closed sem configuração; erro HTTP sem vazar corpo/headers.
- Nenhum dado pessoal ou segredo neste módulo (teste estrutural garante).

## Limitações reais e alternativas gratuitas por bloqueio

| Bloqueio | Alternativa gratuita |
|---|---|
| Range 206 em signed URL não garantido p/ iOS | Portão de teste no iPhone; plano B: proxy com Range no Worker |
| Pausa por inatividade | Heartbeat em camadas (Actions + cron do Worker + aviso por e-mail); CORE segue no DO |
| Sem backup gerenciado | Export agendado próprio (`db dump` via pooler) + teste de restore |
| Storage 1 GB / egress 5+5 GB | MP3 em vez de WAV, retenção/duplicação controladas; R2 só com decisão do dono |
| Limites Realtime/Edge Functions não verificados | Não depender deles; Worker/Actions cobrem o papel |
| Supabase mudar limites do Free | Detecção via Free Resource Manager, dados preservados, DO e originais fora do Supabase permitem migrar |
