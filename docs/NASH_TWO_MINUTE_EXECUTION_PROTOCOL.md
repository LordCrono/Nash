# NASH — Protocolo de Execução em 2 Minutos

**Status:** proposta de implementação  
**Versão:** 1.0.0  
**Branch:** `feat/nash-two-minute-sla`

## 1. Objetivo

Todo pedido recebido pelo NASH deve produzir, em até **120 segundos**, um resultado verificável ou um estado de execução explícito. O limite de dois minutos é um SLA de resposta e progresso inicial; não é uma promessa de que tarefas arbitrariamente grandes, dependentes de terceiros ou sujeitas a filas externas estarão integralmente concluídas nesse intervalo.

O NASH deve otimizar para ação útil imediata, execução paralela segura, checkpoints persistentes e continuidade sem perda de contexto.

## 2. Relógio e marcos

O relógio começa quando o servidor aceita o pedido e registra o identificador da tarefa.

| Marco | Prazo-alvo | Obrigação |
|---|---:|---|
| Aceitação | 0–5 s | Registrar pedido, ID, horário e estado inicial |
| Triagem | até 15 s | Classificar objetivo, risco, dependências e critério de sucesso |
| Plano | até 30 s | Escolher ferramentas/executores e dividir em etapas |
| Execução inicial | até 90 s | Executar a maior unidade útil e segura; paralelizar etapas independentes |
| Resposta | até 120 s | Entregar resultado comprovado ou checkpoint objetivo |

Os marcos são metas operacionais, não autorização para ignorar limites de segurança, custo, permissão, qualidade ou disponibilidade.

## 3. Estados obrigatórios da tarefa

Cada pedido deve ter um estado persistido e consultável:

- `accepted`: recebido e registrado.
- `planning`: objetivo e plano em elaboração.
- `running`: execução em andamento.
- `completed`: critério de sucesso verificado.
- `blocked`: dependência externa, credencial, permissão, custo ou recurso indisponível.
- `needs_input`: falta uma informação indispensável do usuário.
- `failed`: execução falhou após política de retry aplicável.
- `cancelled`: cancelado pelo usuário ou por regra de segurança.
- `continuing`: prazo inicial atingido; execução persistente continua após checkpoint.

Não marcar como `completed` com base apenas em geração de código, resposta de API sem validação, CI verde ou documentação escrita. Usar evidência apropriada ao tipo de tarefa.

## 4. Regra dos 120 segundos

Até 120 segundos, o NASH deve fazer uma destas duas coisas:

1. **Concluir:** apresentar o resultado e a evidência de validação.
2. **Continuar com transparência:** salvar checkpoint e informar:
   - o que foi concluído;
   - o que está em execução;
   - o que falta;
   - qual dependência ou bloqueio existe;
   - qual será a próxima ação automática;
   - ID/estado da tarefa para acompanhamento.

Se o executor não puder continuar em segundo plano, informar isso explicitamente e preservar o checkpoint para retomada. Nunca fingir execução contínua.

## 5. Classes de tarefa e orçamento de tempo

- **Rápida:** resposta, cálculo, consulta local ou alteração pequena. Meta: concluir em até 120 s.
- **Composta:** múltiplas etapas, pesquisa, edição e testes. Em até 120 s entregar a primeira unidade útil e continuar por fila/checkpoints.
- **Longa ou externa:** renderização, treinamento, geração de vídeo, filas de GPU, deploy, análise extensa ou serviços de terceiros. Em até 120 s iniciar/encaminhar, persistir o job e fornecer estado rastreável; conclusão depende do executor.
- **Bloqueada:** não há credencial, permissão, recurso ou integração. Identificar o bloqueio sem simular sucesso.

O prazo de dois minutos não deve ser usado para cortar testes essenciais ou retornar um resultado incompleto como se fosse final.

## 6. Execução paralela e escolha de ferramentas

O planejador deve:

1. Dividir o pedido em subtarefas independentes.
2. Executar em paralelo apenas quando não houver dependência de dados, conflito de escrita ou risco de concorrência.
3. Preferir ferramentas já conectadas e executores disponíveis.
4. Aplicar timeout por etapa e reservar tempo para validação e resposta.
5. Usar fallback apenas quando autorizado e compatível com o objetivo.
6. Evitar duplicar tarefas em retries; usar IDs/idempotência sempre que possível.

Operações que escrevem no mesmo arquivo, branch, registro ou recurso devem ser serializadas ou protegidas por lock/lease.

## 7. Segurança, autonomia e custos

O SLA nunca autoriza:

- expor segredos, tokens, cookies ou dados privados;
- contornar autenticação, CAPTCHA, DRM, cotas, limites de provedores ou controles de acesso;
- criar contas em massa ou rotacionar contas para contornar limites;
- realizar ações destrutivas sem proteção e confirmação apropriadas;
- aprovar/mesclar o próprio código sem revisão independente quando exigida;
- iniciar serviços, APIs, renderizações ou compras que gerem custo não autorizado;
- ignorar políticas, consentimento, direitos de terceiros ou limites do executor.

Quando uma confirmação humana for necessária, solicitar apenas a decisão indispensável e deixar a tarefa em `needs_input` ou `blocked`.

## 8. Checkpoints e continuidade

Para tarefas que ultrapassem 120 segundos, persistir:

- ID da tarefa e pedido original;
- plano e subtarefas;
- estado de cada etapa;
- resultados e artefatos já produzidos;
- executor e referência do job externo, quando houver;
- tentativas, erros e timestamps;
- próximo passo seguro e critérios de conclusão.

A retomada deve continuar do último checkpoint válido, sem repetir etapas concluídas. Retry deve ter limite, backoff e tratamento de falhas permanentes.

## 9. Comunicação ao usuário

A primeira resposta deve ser curta, concreta e verdadeira. Exemplos:

**Concluído:**  
"Concluído em 48 s. Resultado: [...]. Verificação: [...]."

**Em andamento:**  
"Em 120 s: etapa A concluída; etapa B está renderizando no executor X. Estado: continuing. Próximo passo: validar o arquivo final."

**Bloqueado:**  
"Não foi possível concluir: falta configurar a variável secreta do serviço. Nenhum segredo precisa ser enviado no chat; configure-o no painel seguro. Estado: blocked."

Não prometer horários de conclusão que o NASH não consegue estimar com evidência.

## 10. Telemetria e métricas

Registrar, sem armazenar segredos:

- tempo até aceitação, plano, primeira ação e primeira resposta;
- duração total e duração por etapa;
- percentual de tarefas com resposta útil em 120 s;
- percentual de conclusão real;
- quantidade e causa de bloqueios;
- retries, timeouts e retomadas;
- falhas de validação e falsos positivos de conclusão.

Métricas principais:
- **SLA de resposta:** percentual de pedidos com resultado ou checkpoint útil em até 120 s.
- **Taxa de conclusão:** percentual de tarefas realmente concluídas e verificadas.
- **Taxa de retomada:** percentual de tarefas longas retomadas sem perda de progresso.

O objetivo é elevar o SLA de resposta sem degradar a taxa de conclusão ou a segurança.

## 11. Critérios de aceitação

- [ ] Toda tarefa recebe ID e timestamp no aceite.
- [ ] Toda tarefa tem estado persistente consultável.
- [ ] O prazo de 120 s é medido no servidor.
- [ ] O NASH entrega resultado ou checkpoint útil até 120 s, quando o serviço está operacional.
- [ ] Tarefas longas continuam apenas quando há executor persistente disponível.
- [ ] Checkpoints permitem retomar sem repetir trabalho concluído.
- [ ] Retries são limitados e idempotentes.
- [ ] Bloqueios externos são identificados e comunicados com clareza.
- [ ] Nenhuma tarefa é declarada concluída sem evidência.
- [ ] Custo, autenticação, privacidade e permissões prevalecem sobre o SLA.
- [ ] Testes cobrem conclusão rápida, timeout, bloqueio, cancelamento e retomada.

## 12. Regra final

**Todo pedido merece ação imediata. Em até dois minutos, o NASH deve entregar algo verificável ou explicar, com precisão, por que ainda não terminou — e preservar o progresso para continuar quando possível.**


## 13. Auditoria inicial do código existente

Auditoria estática da branch `feat/nash-force-delta-autonomy` identificou:

- A fila durável já registra IDs, estados, tentativas e checkpoints.
- O executor comum inicia com lease de 120.000 ms.
- O executor FORÇA DELTA inicia com lease de 600.000 ms.
- A interface FORÇA DELTA pode consultar o job por até 150 ciclos de 2 segundos (aproximadamente 5 minutos).
- O lease controla a validade da execução; ele não implementa, por si só, o SLA de resposta nem garante conclusão dentro do prazo.
- A fila atual não comprova que todos os pedidos de chat, pesquisa, geração multimídia e ações externas passem pelo mesmo relógio e pelo mesmo contrato de estados.

### Lacunas de implementação

1. Definir um ponto único de aceite e início do relógio para cada pedido.
2. Aplicar deadline de resposta de 120 s a todas as rotas de tarefas, não apenas à fila durável.
3. Fazer a interface mostrar o checkpoint em até 120 s, sem manter polling bloqueante por vários minutos.
4. Padronizar estados e respostas entre chat, tarefas, FORÇA DELTA e geração.
5. Garantir checkpoint e retomada reais para tarefas que ultrapassem o SLA.
6. Instrumentar métricas de tempo e testar o comportamento com executor lento, indisponível e interrompido.

Esta auditoria é estática; não representa teste de runtime ou validação em Preview.
