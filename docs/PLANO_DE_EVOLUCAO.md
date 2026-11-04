# NASH — Plano de evolução

Este documento separa o que já existe do que ainda é planejamento. Nenhuma etapa futura deve ser descrita como funcional antes de passar pelos critérios de aceite.

## Estado confirmado no código

- Interface web responsiva com tela de login e conversa.
- Cloudflare Worker com endpoints `/api/health`, `/api/login`, `/api/session`, `/api/logout` e `/api/chat`.
- Sessão assinada com HMAC-SHA-256 em cookie HttpOnly, Secure e SameSite=Strict, validade de 8 horas.
- Verificação de origem nas operações de escrita.
- Limites de tamanho e validação de histórico antes da chamada ao modelo.
- Rate limiter por IP de conexão.
- Adaptadores iniciais para Workers AI, OpenAI Responses API, Anthropic Messages API e Gemini Interactions API.\n- Seletor de provedor na interface; credenciais externas permanecem somente nos secrets do Worker.\n- A seleção multi-provedor é manual; ainda não há colaboração automática, votação ou consenso entre modelos.\n- Workers AI com o modelo inicial `@cf/meta/llama-3.2-3b-instruct`.
- Testes automatizados com binding de IA simulado.
- Preview de branch por Wrangler 4.135 ou superior, separado da configuração de produção.

## Fase 0 — Publicar e validar o MVP

**Objetivo:** obter um endereço de Preview funcional e testar o fluxo real de ponta a ponta.

1. Cadastrar no GitHub Actions os secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` e `NASH_LOGIN_PASSWORD`.
2. Executar o workflow na branch `feat/session-auth`.
3. Guardar a Preview URL e validar a página inicial.
4. Consultar `GET /api/health`; esperar `status=online`, `aiConfigured=true` e `authConfigured=true`.
5. Entrar com a senha privada e confirmar que a sessão sobrevive a uma atualização da página.
6. Enviar uma mensagem e confirmar uma resposta real do Workers AI.
7. Testar senha incorreta, logout, sessão expirada e acesso sem login.
8. Conferir logs e consumo do Workers AI; não presumir gratuidade ilimitada.

**Aceite:** interface, autenticação e inferência real funcionam no Preview, sem alterar produção.

## Fase 1 — Orquestração multi-IA\n\n- Validar chamadas reais dos três provedores externos em Preview.\n- Implementar modo de segunda opinião e comparação lado a lado.\n- Adicionar síntese final do NASH, limites de custo, timeouts e fallback controlado.\n- Registrar provedor/modelo usado sem armazenar prompts ou credenciais desnecessariamente.\n\n**Aceite:** o usuário consegue solicitar comparação entre modelos e o NASH apresenta diferenças e uma síntese identificando claramente as fontes.\n\n## Fase 2 — Qualidade de conversa

- Melhorar estados de carregamento, erros recuperáveis e acessibilidade.
- Permitir iniciar uma conversa nova e limpar o histórico local.
- Implementar tratamento explícito de falhas e evitar duplicação de mensagens ao repetir uma solicitação.
- Definir limites de uso e mensagens claras quando o provedor estiver indisponível.
- Comparar modelos usando uma pequena bateria de prompts em português, código e raciocínio; medir qualidade, latência e custo antes de trocar o modelo.

**Aceite:** experiência estável em celular e desktop, com erros compreensíveis e sem alegar capacidades inexistentes.

## Fase 3 — Memória persistente controlada

Antes de implementar, escolher o armazenamento compatível com o plano e o orçamento: D1 para dados estruturados e/ou armazenamento vetorial somente se a busca semântica realmente for necessária.

Requisitos:
- Memórias explícitas e resumos de conversa separados.
- Controles para consultar, corrigir, exportar e apagar dados.
- Isolamento por usuário; nunca misturar sessões.
- Política de retenção e minimização de dados.
- Não armazenar senhas, tokens ou informações sensíveis no histórico.
- Migrações versionadas e testes de acesso.

**Aceite:** a memória persiste entre sessões, é consultável e pode ser corrigida ou apagada pelo usuário.

## Fase 4 — Ferramentas com permissão

Integrar ferramentas uma por vez, começando por ações somente de leitura. Cada ferramenta deve ter:
- Esquema de entrada validado no servidor.
- Lista de permissões e escopo mínimo.
- Registro de auditoria.
- Limites de tempo, tamanho e frequência.
- Aprovação humana antes de ações externas, irreversíveis ou de produção.

**Aceite:** NASH explica o que pretende fazer, executa somente ferramentas autorizadas e registra o resultado real.

## Fase 5 — Agente supervisionado

- Fila de tarefas e execução assíncrona com estado persistente.
- Agendamentos e verificações periódicas somente após análise de custo e limites.
- Botão de parar, cancelamento, timeout e orçamento máximo por tarefa.
- Checkpoints, logs e rollback para operações compatíveis.
- Aprovação humana para publicar, comprar, enviar mensagens ou alterar dados externos.

**Aceite:** tarefas retomáveis e auditáveis, sem autonomia ilimitada nem execução escondida.

## Fase 6 — Evolução e operação

- Monitoramento de disponibilidade, latência, erros e custos.
- Backup e restauração testados.
- Gestão de versões e ambientes.
- Revisão periódica de dependências e segurança.
- Produção somente após aprovação explícita.

## Limites atuais

Ainda não existem memória persistente no servidor, integração com ferramentas externas, tarefas em segundo plano, painel de auditoria ou autonomia. O teste automatizado atual usa IA simulada; apenas uma chamada no Preview pode confirmar inferência real.
