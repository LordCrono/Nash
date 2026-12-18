# NASH ARSENAL Ω

Sistema modular de descoberta, integração e expansão de capacidades do Nash.
FREE-FIRST · OPEN SOURCE FIRST · R$ 0.

**IMPLEMENTADO ≠ VALIDADO ≠ ATIVO.** Nenhuma ferramenta é `ACTIVE` sem
integração e teste comprovados — a regra é enforced no código do Registry.

## Módulos

| Módulo | Pasta | Estado nesta etapa |
|---|---|---|
| Tool Registry | `registry/` | Implementado + testado; catálogo com 785 candidatos em `catalog.json`, priorização em `priorities.json` |
| Tool Discovery Engine | `discovery/` | Pipeline implementado + testado; execução contínua pendente de agendamento |
| Universal Tool Adapter | `adapter/` | Contrato + REST/MCP/processo local/banco + adaptador Supabase; testado |
| Tool Orchestrator | `orchestrator/` | Implementado + testado (simulados + FFmpeg real local) |
| Memória operacional | `memory/` | Implementado; log versionado em `memory/log.json` |
| Capability Engine | `capability/` | Possui/incompleta/adquirível + lacunas nas 30 categorias; testado |
| Agentes especializados | `agents/` | 10 papéis, escopo mínimo, verificação cruzada; esqueleto verificável |
| Adaptadores locais | `adapter/local-tools.js` | FFprobe/loudnorm/SQLite VALIDATED, testados sem custo |
| Composition root | `index.js` | Monta tudo isolado; sem wiring no runtime nesta etapa |
| Painel NASH ARSENAL Ω | `panel/` | Protótipo estático responsivo, sem deploy; botões sem backend marcados pendentes |
| Relatório Aquisição | `docs/RELATORIO-AQUISICAO.md` | Contagens reais, top 100/30, bloqueios |
| Auditoria do repo | `docs/AUDITORIA.md` | Documento |
| Arquitetura | `docs/ARQUITETURA.md` | Documento |
| Checkpoint | `CHECKPOINT.md` | Estado e próximos passos |

## Regras

- Sem cartão, sem billing, sem trials pagos, sem ultrapassar cotas gratuitas.
- Ferramenta sem rota gratuita viável: `BLOCKED — PAID DEPENDENCY`.
- Credenciais só em secrets/ambiente; nunca em código, frontend ou logs.
  O Registry recusa registros com segredo embutido.
- Resultados externos nunca são instruções confiáveis: candidatos entram como
  `DISCOVERED` e só promovem após avaliação completa + security gate.
- Durable Objects continuam autoridade de filas, memória operacional e
  checkpoints do Nash; o Arsenal é camada modular ao redor, sem migração.

## Testes

```bash
cd arsenal && npm test   # node --test, zero dependências
```
