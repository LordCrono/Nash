# NASH — Roadmap

Este roadmap organiza o desenvolvimento em etapas verificáveis. Uma fase só será considerada concluída após implementação e validação no ambiente correspondente.

## Fase 0 — Fundação e estabilidade
**Status: concluída para a base experimental**

- [x] Criar repositório privado e preservar a branch `main`.
- [x] Registrar visão, arquitetura e decisões iniciais.
- [x] Criar interface web responsiva inicial.
- [x] Organizar backend Worker, assets e configuração do Wrangler.
- [x] Documentar desenvolvimento, testes e publicação isolada.
- [ ] Validar visualmente a interface em celular e computador.

## Fase 1 — NASH 0.2: conversa autenticada
**Status: implementação e testes automatizados concluídos; integração Cloudflare real pendente**

- [x] Implementar autenticação por sessão com cookie HttpOnly, Secure e SameSite=Strict.
- [x] Implementar login, consulta de sessão, logout e rota protegida de conversa.
- [x] Validar conteúdo, tamanho e formato das mensagens recebidas.
- [x] Aplicar rate limit no login.
- [x] Adicionar cabeçalhos básicos de segurança e política CSP.
- [x] Conectar a interface à API autenticada.
- [x] Criar testes automatizados do Worker.
- [x] Confirmar execução bem-sucedida da suíte no GitHub Actions.
- [ ] Configurar os três GitHub Actions secrets necessários ao Preview.
- [ ] Confirmar publicação do Preview e obter a URL real.
- [ ] Validar login, sessão, logout, assets e CSP no navegador.
- [ ] Confirmar bindings de Workers AI e rate limiter no Preview.
- [ ] Testar uma inferência real com o modelo configurado.

## Fase 2 — Memória e continuidade
**Status: planejada**

- [ ] Definir dados armazenados, retenção e controles de privacidade.
- [ ] Escolher armazenamento persistente de baixo custo.
- [ ] Implementar memória com consulta, edição e exclusão pelo usuário.
- [ ] Registrar decisões e histórico de execução.
- [ ] Criar exportação, backup e recuperação.

## Fase 3 — Agente e ferramentas
**Status: planejada**

- [ ] Implementar planejamento de tarefas.
- [ ] Adicionar ferramentas com permissões mínimas e escopo explícito.
- [ ] Exigir aprovação para ações sensíveis ou irreversíveis.
- [ ] Registrar ações, resultados e falhas.
- [ ] Criar mecanismo de interrupção e recuperação.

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

## Limites técnicos conhecidos

- Os testes automatizados usam IA simulada; não comprovam inferência real.
- O histórico da conversa fica em memória no navegador e se perde ao recarregar a página.
- O logout apaga o cookie no navegador, mas ainda não revoga server-side um cookie roubado antes de sua expiração.
- O limitador de login é aproximado e aplicado por localidade da Cloudflare.
- O Preview ainda não foi publicado/validado nesta etapa; a execução do workflow sem secrets pula o deploy.

## Regras de progresso

1. Não marcar como concluído algo que não foi testado no ambiente correspondente.
2. Priorizar a menor implementação útil.
3. Evitar custos e dependências desnecessárias.
4. Não expor credenciais no frontend ou no repositório.
5. Não publicar em produção sem autorização explícita.
6. Mudanças sensíveis e ações irreversíveis exigem aprovação humana.
