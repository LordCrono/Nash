# NASH — Plano de evolução e critérios de conclusão

## Marco atual

- **Nível 1 — Concepção:** concluído como marco conceitual.
- **Nível 2 — Construção técnica:** base funcional em Preview; ainda não concluído como produto completo.
- **Próximo marco:** transformar o NASH de chat + memória + executor textual supervisionado em assistente com ferramentas reais, mídia e integrações externas testadas.

A versão `1.0` do pacote/interface não significa que o roadmap conceitual esteja concluído.

## Base implementada

- PWA mobile/desktop, login e sessão assinada.
- Chat com Workers AI e adaptadores opcionais para OpenAI, Anthropic, Gemini e DeepSeek.
- Pesquisa pública Google via Gemini Search, condicionada à configuração.
- Memória do proprietário e Diário de Aprendizagem em Durable Object SQLite.
- Evolver para inspeção e propostas limitadas, com revisão multi-modelo opcional.
- Diagnóstico e recuperação supervisionada.
- Fila persistente de tarefas textuais, executor Workers AI, tentativas limitadas, lease e cancelamento.
- MCP Streamable HTTP com validação OAuth RS256, aguardando configuração e handshake reais.
- Voz de navegador, dependente do dispositivo.
- Central de capacidades que informa estados sem expor secrets.

## Evidência de validação disponível

A revisão do commit `0b8e6de58f417c6dcb84054616092da62576b6d8` teve CI e Preview smoke test aprovados. O smoke test confirmou login, sessão, health, PWA, memória recuperada em sessão independente e execução de uma tarefa textual pelo Workers AI.

A evidência não confirma todos os provedores externos, MCP OAuth, autoevolução completa, Colab, ComfyUI, geração de imagem/vídeo ou voz em tempo real.

## Pendências por prioridade

### P0 — Confiabilidade e documentação

- Manter documentação alinhada ao código e às capacidades realmente testadas.
- Confirmar que a UI comunica estados de erro, execução e indisponibilidade sem prometer ações não executadas.
- Testar fila em Preview: criação, conclusão, cancelamento, falha, retry e expiração de lease.
- Implementar e testar revogação server-side de sessões.
- Planejar backup/exportação e restauração dos dados persistentes.

**Aceite:** testes automatizados e smoke tests cobrindo os fluxos; nenhuma capacidade marcada como concluída sem evidência.

### P1 — Evolução supervisionada ponta a ponta

- Executar uma missão real no workflow `nash-evolve.yml`.
- Confirmar emissão e validação de OIDC, chamada ao Worker Preview, geração de proposta, allowlist, `git diff --check`, `npm test` e criação de PR draft.
- Verificar que o PR aponta para a branch de desenvolvimento correta.
- Manter revisão humana obrigatória; não fazer merge nem deploy de produção automaticamente.

**Aceite:** PR draft criado pelo workflow, com logs e checks verificáveis, sem alterações fora da allowlist.

### P2 — Integrações de modelos

- Configurar secrets de OpenAI, Anthropic, Gemini e DeepSeek diretamente no ambiente seguro.
- Validar cada chamada real com modelo disponível, timeout, tratamento de erro e consumo/custo.
- Validar o conselho multi-modelo do Evolver com pelo menos dois provedores reais.
- Implementar fallback previsível sem esconder qual provedor respondeu.

**Aceite:** chamada real bem-sucedida por provedor; falhas e custos documentados. Secret presente, isoladamente, não é critério de aceite.

### P3 — Estúdio de imagens

- Implementar UI de estúdio com prompt, parâmetros e histórico de jobs.
- Integrar um backend real de geração, preferencialmente ComfyUI por workflow API.
- Definir endpoint privado, autenticação, modelo/checkpoint e armazenamento de outputs.
- Persistir metadados e estado; armazenar arquivos grandes em serviço apropriado (por exemplo, R2, se provisionado).
- Tratar falhas, timeout, cancelamento e outputs ausentes.
- Não marcar geração como pronta até recuperar e exibir uma imagem real criada pelo backend.

**Aceite:** prompt enviado, job executado, imagem recuperada e exibida no NASH em teste de Preview.

### P4 — Google Colab

- Avaliar runtime temporário e limites de sessão; Colab gratuito não é servidor permanente.
- Integrar apenas por mecanismo autorizado e estável, sem automatizar login/cookies ou contornar controles.
- Definir inicialização, reconexão, armazenamento de outputs e encerramento.
- Oferecer ComfyUI no Colab como executor opcional, não como disponibilidade contínua.

**Aceite:** runtime iniciado e utilizado por um job real, com encerramento/expiração tratados corretamente.

### P5 — Ferramentas e memória

- Implementar histórico de conversas separado da memória explícita.
- Adicionar ferramentas invocáveis pelo modelo uma a uma, com schemas, permissões, auditoria, limites e timeouts.
- Implementar busca/recuperação de memória semântica somente quando houver armazenamento e controles adequados.
- Definir isolamento multiusuário antes de permitir outras contas.

**Aceite:** cada ferramenta executa uma ação real autorizada e registra resultado verificável; dados de usuários nunca se misturam.

### P6 — Voz e experiência móvel

- Melhorar fallback de reconhecimento de fala em iOS/Android.
- Adicionar STT/TTS com streaming apenas após escolher serviço e avaliar custo.
- Implementar conversação full-duplex se houver backend de áudio apropriado.
- Testar instalação PWA, sessão, áudio, fila e uploads em iPhone e Android.

**Aceite:** conversa por voz contínua e estável em dispositivos-alvo, com indicadores claros de microfone e estado.

## Regras permanentes

- Desenvolvimento e testes na branch `feat/nash-multi-model-council`.
- Produção permanece intocada sem decisão explícita.
- Nunca armazenar secrets no repositório, frontend ou chat.
- Não contornar autenticação, permissões ou termos de serviços externos.
- Nenhuma tarefa é considerada executada apenas porque foi solicitada ou planejada.
- Distinguir sempre: implementado no código, aprovado em teste simulado, validado no Preview, conectado a serviço externo e validado em produção.
