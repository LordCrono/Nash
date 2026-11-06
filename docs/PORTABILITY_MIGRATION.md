# Migração do NASH para infraestrutura independente

## Objetivo

Retirar a dependência obrigatória do Cloudflare sem perder autenticação, memória, histórico, tarefas, arquivos ou a interface PWA. O NASH deverá poder ser executado em qualquer ambiente compatível com Node.js e serviços portáveis.

**Regra de migração:** não desligar nem apagar a infraestrutura atual antes de exportar, importar e validar os dados e comprovar o novo ambiente. Cloudflare permanece apenas como ambiente legado durante a transição.

## Auditoria do runtime atual

A branch de origem `fix/nash-pending-mission-resume` confirma dependências concretas:

| Área | Dependência atual | Impacto |
|---|---|---|
| Aplicação/API | Cloudflare Worker + `src/index.js` | O entrypoint atual é publicado pelo Wrangler |
| Interface | Worker Assets binding `ASSETS` | O servidor usa `env.ASSETS.fetch()` para servir a PWA |
| Inferência padrão | Workers AI binding `env.AI` e modelo `@cf/meta/llama-3.2-3b-instruct` | Chat, agentes, tarefas e FLUX podem depender desse binding |
| Persistência | Durable Object `NASH_MEMORY` / classe `NashMemory` | Memória, conversas, sessões de trabalho, tarefas e checkpoints estão acoplados ao storage do DO |
| Rate limit | binding `LOGIN_RATE_LIMITER` | Login, ferramentas, assets e outras rotas exigem esse binding |
| Arquivos | binding opcional `NASH_R2` | Integração de objetos compatível conceitualmente com S3, mas acoplada à API R2 |
| Rede | header `CF-Connecting-IP` | Identificação de IP usa header específico do Cloudflare |
| Configuração | `wrangler.jsonc` | Define publicação, assets, AI, Durable Objects e rate limit |

## Arquitetura de destino

- **Runtime:** Node.js 20+ com servidor HTTP padrão e adaptador Fetch API.
- **Aplicação:** manter handlers e contratos HTTP; remover acesso direto a bindings do código de domínio.
- **Persistência:** PostgreSQL como opção de produção e SQLite para desenvolvimento/testes, por meio de uma interface de repositório.
- **Arquivos:** API S3-compatible, sem pressupor R2.
- **Rate limit:** interface de rate limiter com implementação local para desenvolvimento e implementação compartilhada no ambiente de produção.
- **IA:** roteador multi-provedor independente. Nenhum provedor será obrigatório; Workers AI será removido do caminho padrão e mantido apenas como adaptador legado temporário.
- **Segredos:** variáveis de ambiente do runtime, nunca commits ou frontend.
- **PWA:** manter os mesmos caminhos e contratos da API para não quebrar a instalação no iPhone.

## Ordem obrigatória

1. Criar interfaces para inferência, persistência, arquivos, rate limit e identidade de requisição.
2. Implementar adaptadores portáveis e testes de contrato.
3. Migrar primeiro a inferência para provedores independentes, preservando fallback honesto quando nenhum estiver configurado.
4. Migrar Durable Object para repositórios SQL, com exportação/importação e verificação de contagem/checksum.
5. Migrar R2 para S3-compatible e rate limit para adaptador independente.
6. Executar a mesma suíte de testes e smoke tests no runtime Node.
7. Validar login, recuperação, chat, memória entre reinicializações, histórico, fila/checkpoints, arquivos e ferramentas.
8. Só então preparar troca de domínio/hosting e desativar Cloudflare após autorização do proprietário.

## Critérios de aceite

- [ ] A aplicação inicia em Node.js sem Wrangler.
- [ ] Nenhum binding Cloudflare é obrigatório para inicialização ou fluxo básico.
- [ ] Login e sessão funcionam no novo runtime.
- [ ] Memória e histórico persistem após reinício do processo.
- [ ] Tarefas e checkpoints sobrevivem a reinício e concorrência.
- [ ] Rate limit funciona sem headers proprietários.
- [ ] Upload/download de arquivos funciona via S3-compatible.
- [ ] Provedor de IA é selecionável e não assume Cloudflare por padrão.
- [ ] Testes e smoke tests passam no runtime de destino.
- [ ] Dados legados são preservados e reconciliados.
- [ ] Nenhum deploy de produção ou exclusão de recursos acontece sem autorização explícita.

## Estado

Auditoria inicial concluída por inspeção do código e configuração. A migração de runtime e dados ainda não foi implementada nem validada. Esta documentação não representa remoção concluída do Cloudflare.
