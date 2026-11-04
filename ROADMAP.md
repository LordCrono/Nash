# NASH — Roadmap

Este roadmap organiza o desenvolvimento em etapas verificáveis. Uma fase só será considerada concluída após implementação e teste.

## Fase 0 — Fundação e estabilidade
**Status: em andamento**

- [x] Criar repositório privado.
- [x] Registrar visão, arquitetura e decisões iniciais.
- [x] Criar interface web experimental.
- [x] Criar comportamento local básico da conversa.
- [ ] Corrigir e validar o carregamento dos arquivos da interface.
- [ ] Confirmar o método correto de publicação no Cloudflare.
- [ ] Documentar como executar e testar a versão atual.

## Fase 1 — NASH 0.1: aplicação funcional
**Status: fundação técnica preparada; integração ainda não validada**

- [x] Preparar estrutura inicial de backend Cloudflare Workers.
- [x] Preparar binding Workers AI e configuração de assets.
- [x] Exigir segredo de acesso no endpoint de conversa.
- [x] Criar testes automatizados para as principais rotas e validações do Worker.
- [ ] Validar configuração e publicação no Cloudflare.
- [ ] Conectar a interface ao backend com autenticação segura.
- [ ] Testar integração real com o modelo de IA.
- [ ] Exibir estados de carregamento, erro e indisponibilidade.
- [ ] Testar em celular e computador.

## Fase 2 — Memória e continuidade
**Status: planejada**

- [ ] Definir quais dados podem ser armazenados.
- [ ] Implementar memória persistente com controles de consulta, edição e exclusão.
- [ ] Registrar decisões e histórico de execução.
- [ ] Criar exportação e rotina de backup.

## Fase 3 — Agente e ferramentas
**Status: planejada**

- [ ] Implementar planejamento de tarefas.
- [ ] Adicionar ferramentas com permissões mínimas.
- [ ] Exigir aprovação para ações sensíveis ou irreversíveis.
- [ ] Registrar ações e permitir interrupção.

## Fase 4 — Módulos criativos e integrações
**Status: planejada**

- [ ] Desenvolver recursos do STUDIO.
- [ ] Avaliar integrações de voz e multimídia.
- [ ] Adicionar serviços externos somente quando houver benefício concreto.

## Fase 5 — Avaliação e evolução controlada
**Status: planejada**

- [ ] Criar testes de qualidade, segurança e desempenho.
- [ ] Avaliar melhorias com critérios mensuráveis.
- [ ] Propor mudanças antes de aplicá-las.
- [ ] Manter histórico e possibilidade de reversão.

## Regras de progresso

1. Não marcar como concluído algo que não foi testado.
2. Priorizar a menor implementação útil.
3. Evitar custos e dependências desnecessárias.
4. Não expor credenciais no frontend ou no repositório.
5. Mudanças em produção e ações sensíveis exigem aprovação humana.
