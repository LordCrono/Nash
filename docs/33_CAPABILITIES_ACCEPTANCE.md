# NASH — critérios de conclusão das 33 capacidades

Este documento transforma a lista de produto em critérios verificáveis. Uma capacidade só recebe status **concluída** quando: (1) existe implementação no backend/frontend; (2) está protegida por autenticação e validação; (3) possui testes automatizados; (4) passa em teste de integração no Preview; e (5) dependências externas foram exercitadas em ambiente autorizado. Presença de variável, chave ou binding, isoladamente, não comprova funcionamento.

## Estados permitidos

- **implemented**: código presente e coberto por testes.
- **integration_pending**: código presente, mas serviço externo ainda não foi conectado/testado.
- **verified_preview**: teste real concluído no ambiente Preview.
- **blocked_external**: depende de conta, credencial, bucket, endpoint ou hardware que não está disponível.
- **not_implemented**: ainda não existe implementação funcional.

## Matriz de aceitação

| # | Capacidade | Critério mínimo de aceitação | Teste obrigatório / dependência |
|---:|---|---|---|
| 1 | Login e autenticação | Sessão assinada, expiração, logout, proteção de rotas e rate limit | Testes de sessão válida, expirada, forjada, origem inválida e brute force |
| 2 | Chat com NASH | Enviar mensagem, receber resposta, tratar erro e manter contexto da conversa | Integração autenticada no Preview; validar limites e falhas |
| 3 | Motor Cloudflare Workers AI | Chamada real ao binding AI e resposta validada | Smoke test no Preview com modelo configurado |
| 4 | GPT, Claude, Gemini e DeepSeek | Adaptadores com payloads atuais, parsing, timeout, erros e seleção por provedor | Uma chamada real por provedor; chaves apenas em secrets |
| 5 | Pesquisa pública Google | Busca real, fontes HTTPS, deduplicação e exibição de citações | Consulta real via Gemini/Google Search; verificar links |
| 6 | Entrada por voz | Reconhecimento, permissões, idioma pt-BR, fallback e tratamento de indisponibilidade | Teste manual em Safari iOS e navegador desktop compatível |
| 7 | Respostas faladas | Síntese de fala, seleção de voz/idioma, cancelamento e fallback | Teste manual em iPhone e desktop |
| 8 | PWA instalável | Manifest, ícones, service worker, atualização e modo offline definido | Lighthouse/inspeção de instalação em iOS e Chromium |
| 9 | Geração FLUX | Chamada real ao modelo, validação MIME/tamanho e retorno da imagem | Geração real em Preview; verificar imagem decodificável |
| 10 | Download e compartilhamento | Baixar arquivo íntegro e compartilhar em dispositivos compatíveis | Teste manual Safari iOS e desktop |
| 11 | Memória persistente | CRUD durável, controle de versão, concorrência e isolamento | Gravar, ler em nova sessão, atualizar e apagar no Preview |
| 12 | Diário de aprendizagem | CRUD durável, ordenação e limites | Criar/ler/apagar em Preview e testar concorrência |
| 13 | Fila persistente | Estado durável, ordenação, leases e recuperação após interrupção | Reiniciar/expirar execução e confirmar estado consistente |
| 14 | Execução textual | Executor real, saída validada, timeout e registro de resultado | Tarefa real ponta a ponta no Preview |
| 15 | Tentativas/cancelamento/leases | Idempotência, limite de tentativas, cancelamento e lease expiry | Testes de corrida, duplicidade, cancelamento e retry |
| 16 | Inspeção GitHub | Leitura somente dos caminhos autorizados, paginação e redaction | Teste com repositório conectado e permissões mínimas |
| 17 | Propostas de evolução | Diff limitado, validação, testes e explicação de impacto | Proposta real sem escrita automática em produção |
| 18 | Conselho multi-modelo | Chamadas reais independentes, timeout, falha parcial e síntese | Teste com pelo menos dois provedores ativos |
| 19 | Diagnóstico/recuperação supervisionada | Classificação, plano seguro, aprovação humana e trilha de auditoria | Injetar falhas conhecidas e verificar que não há ação destrutiva |
| 20 | MCP e OAuth | Metadados, fluxo OAuth, validação de token, scopes e proteção de recursos | Cliente MCP real com autorização e token inválido |
| 21 | Painel de capacidades | Estados derivados de health checks reais, não apenas presença de secrets | Verificar serviço indisponível e refletir estado degradado |
| 22 | Evolução GitHub Actions / PR | OIDC, escopo de branch, criação de PR e checks | Workflow real em branch de teste; sem autoaprovação ou deploy indevido |
| 23 | Compute Manager | Inventário, dispatch, heartbeat, limites, fila e failover real | Dois executores autorizados, falha induzida e retomada segura |
| 24 | ComfyUI conectado | Submeter workflow, acompanhar prompt_id, recuperar output e validar imagem | Instância ComfyUI real autenticada; teste positivo/negativo |
| 25 | Google Colab | Integração suportada por sessão autorizada, sem contornar cotas | Notebook executado manualmente; validar limites e expiração da sessão |
| 26 | Geração de vídeos | Backend real, job assíncrono, status, output e limites de duração | Gerar vídeo curto real; validar codec e reprodução |
| 27 | Armazenamento R2 | Upload, metadados, listagem, leitura e exclusão autenticados | Bucket Preview real; round-trip de arquivo e controle de acesso |
| 28 | Google OAuth Gmail/Drive | OAuth consent, scopes mínimos, refresh seguro e APIs autorizadas | Fluxo real com projeto Google e conta de teste |
| 29 | Histórico integral | Persistir mensagens, paginação, ordenação, retenção e exclusão | Conversa recuperada em nova sessão/dispositivo |
| 30 | Voz em tempo real | Transporte bidirecional, interrupção, latência e fallback | Sessão de voz real em dispositivo compatível |
| 31 | Checkpoints e retomada | Checkpoint atômico, cursor de progresso, lease e retomada idempotente | Interromper job no meio e provar continuação sem duplicar efeitos |
| 32 | Controle de navegador/sistema/apps | Ferramentas explícitas, escopo mínimo, confirmação para ações sensíveis e auditoria | Sandbox de teste; bloquear origem/ação não autorizada |
| 33 | Alternância de executores GPU | Health/heartbeat, seleção por capacidade/custo, failover e recuperação | Dois executores reais; desligar um durante tarefa e validar fallback |

## Sequência técnica sugerida

1. Fechar lacunas de persistência e histórico: R2, histórico de conversas e checkpoints.
2. Fechar integração de inferência: adaptadores de provedores e ComfyUI.
3. Fechar execução: Compute Manager, dispatch, heartbeat, retries e failover.
4. Conectar integrações externas: Google OAuth e Colab dentro dos limites oficiais.
5. Implementar vídeo e voz em tempo real.
6. Implementar agente de navegador com sandbox e permissões graduais.
7. Rodar a matriz inteira no Preview, registrar evidências e só então preparar release.

## Limites de segurança e infraestrutura

- Nenhuma chave, senha, cookie ou token deve ser colocado no código, commits ou conversa; usar secrets do provedor.
- Não criar/rotacionar contas para contornar cotas, não usar túneis para transformar sessões gratuitas temporárias em servidores persistentes e não automatizar evasão de limites.
- Colab é executor temporário/interativo; não deve ser anunciado como GPU sempre ligada.
- Nunca reportar uma integração como funcional apenas porque sua variável de ambiente existe.
- Não fazer deploy de produção nem mesclar uma release sem testes e revisão apropriados.
- Falha de um serviço externo deve produzir estado explícito de indisponibilidade, sem simular sucesso.
