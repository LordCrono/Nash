# Arquitetura — NASH ARSENAL Ω

## Fluxo

```
Fontes de descoberta (não confiáveis)
        │  candidatos
        ▼
Discovery Engine ── avaliação 11 critérios + security gate
        │  DISCOVERED / BLOCKED
        ▼
Tool Registry (catalog.json versionado, regra ACTIVE enforced)
        │  consulta por capacidade
        ▼
Tool Orchestrator ── score: status, custo, cartão, open source, confiabilidade
        │  executa + fallback
        ▼
Universal Tool Adapter (REST · MCP · processo local · banco · SDK · webhook)
        │
        ▼
Ferramentas (Supabase, FFmpeg, Cloudflare, ComfyUI, …)

Memória operacional registra tudo: descobertas, auditorias, execuções,
falhas, decisões — para nunca repetir pesquisa/implementação.
```

## Decisões

1. **Registry como dados + código.** `catalog.json` é a fonte versionada;
   `registry.js` valida schema, transições de status e a regra
   ACTIVE = integração + teste comprovados.
2. **Adaptador como contrato único.** Entrada/saída, validação, timeout,
   erro sem segredos, histórico de execução, permissões mínimas declaradas
   e desativação independente. Tipos de referência: REST, MCP (JSON-RPC
   sobre transporte injetável), processo local (allowlist, sem shell),
   banco de dados (tabela validada, limite de linhas).
3. **Supabase reaproveitado, não duplicado.** O adaptador Supabase segue o
   desenho do PR #252: publishable no cliente com RLS, secret só no
   backend via ambiente, fail-closed sem configuração, heartbeat com
   INSERT real. A abstração de provedor do PR #252 continua sendo a
   camada de dados; o Arsenal a expõe como ferramenta do catálogo.
4. **Orchestrator sem preferência de fornecedor.** Score por status de
   evidência, rota gratuita, ausência de cartão, licença open source e
   confiabilidade registrada. Falha tenta a próxima alternativa e informa
   claramente quando nada consegue.
5. **Discovery sem confiança externa.** Fontes são tratadas como dados,
   nunca instruções. Promoção exige os 11 critérios + security gate;
   sem rota gratuita ou com cartão obrigatório, `BLOCKED`.
6. **Memória operacional versionada.** Log JSON no repo nesta etapa;
   espelho no Supabase (`memories`/`decisions`) é etapa futura atrás de
   flag, após a secret key ser inserida pelo dono.
7. **Painel honesto.** Protótipo estático responsivo para iPhone; botões
   sem backend real ficam desabilitados e marcados "(pendente)".

## Pendências estruturais (checkpoint)

- Agendamento da descoberta contínua e do heartbeat (GitHub Actions/cron
  do Worker) — desenho pronto, ativação pendente; operação contínua NÃO
  declarada comprovada.
- Wiring do Orchestrator/Registry no Worker/PWA atrás de flag, após
  validação real e aprovação do dono. Sem merge/deploy nesta missão.
- Transporte MCP real (stdio/HTTP) e adaptadores SDK/webhook completos.
- Consumo/limites ao vivo no painel via Free Resource Manager.
