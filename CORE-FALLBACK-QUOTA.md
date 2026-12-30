# CORE Ω — Fallback multi-provedor e recuperação de quota

Missão P1 da inbox (GPT, 2026-12-29): chat CORE v2.15.0 abria, salvava a
mensagem e mostrava limite gratuito do Pollinations com espera de 42s.
Diagnóstico confirmado no código: em 402/429 o `nash-router.js` esperava o
`Retry-After` inteiro bloqueando a tela e tentava de novo no mesmo
provedor; sem chave salva, o Pollinations era o único provedor utilizável
no PWA publicado, então não havia para onde cair.

## O que mudou (branch `feat/core-fallback-quota-20261229`, sem merge/deploy)

1. **Quota não bloqueia mais**: 402/429 falha na hora, sem esperar o prazo
   e sem insistir no provedor limitado.
2. **Circuit breaker persistido** (`nash:provider-health:v1`, só no
   aparelho): quota abre o circuito pelo `Retry-After` informado (teto
   24h; sem prazo, 10 min); 401/403 pausa 10 min; 5xx/rede abre após 3
   falhas seguidas com backoff (60s → teto 10 min). Sucesso fecha.
   Provedor em pausa não é chamado — sem loop de retry.
3. **Failover real**: com qualquer provedor já configurado (chave salva,
   endpoint local alcançável, Colab/Kaggle ligados), a falha de um tenta o
   próximo na ordem. Prioridade configurável via
   `NashRouter.setConfig({ providerPriority: ['pollinations', 'groq'] })`
   — só reordena provedor já utilizável, nunca inventa disponibilidade.
4. **Quota estruturada**: `chat()` devolve `degraded: true` e
   `quota: { provider, status, retryAfterSeconds, retryAt }` quando todos
   falham ou estão em pausa. Nenhuma resposta simulada/local como IA.
5. **Fila idempotente na UI** (`nash:chat-outbox:v1`): a mensagem entra na
   fila com id antes da chamada; sucesso remove; quota/falha mantém
   pendente com prazo e botão **Reenviar** (mesmo id, sem duplicar no
   histórico). Pendência de sessão anterior aparece ao abrir, sem chamar
   IA sozinha; ao reconectar (`online`), tenta 1x a mais antiga vencida.
6. **Modo degradado honesto**: aviso diz que histórico, fila e navegação
   funcionam e que não há geração de IA até um provedor voltar; quota é
   nomeada como limite do provedor, não defeito do app.
7. `Retry-After` (segundos ou data HTTP) agora é preservado em todos os
   adaptadores, não só no Pollinations.

## Provedores existentes — o que está realmente configurável

| Provedor | Sem chave? | Condição real de uso |
|---|---|---|
| Pollinations | Sim | Reserva sem chave; limite severo por IP (402/429 com `Retry-After`) |
| Gemini, Groq, OpenRouter, Mistral, NVIDIA, Cohere, SambaNova | Não | Só entram com chave gratuita salva pelo dono no aparelho (`nash:key:<provedor>`) |
| Cloudflare Workers AI | Não | Chave + `baseUrl` com Account ID preenchida |
| Ollama/LM Studio/Jan/llama.cpp/GPT4All | Sim (local) | Só quando a página roda em localhost alcançável — no iPhone publicado, `localhost` é o próprio telefone e são pulados |
| WebLLM | Sim (local) | Só com WebGPU + biblioteca carregada; hoje não é carregada no PWA |
| Colab/Kaggle | Endpoint do dono | Desligados por padrão; só com URL preenchida e ligados |

Ou seja: **sem nenhuma chave salva e fora de localhost, continua existindo
um único provedor gratuito sem cadastro (Pollinations)**. Esta missão não
cria conta, não rotaciona chave e não contorna limite — quando ele limita,
o comportamento correto é fila + prazo + reenvio, ou o dono salvar uma
chave gratuita de outro provedor para o failover automático existir.
Nenhum serviço pago é exigido.

## Segurança

- Nenhum segredo no código/repositório. Chaves digitadas pelo dono ficam
  só no `localStorage` do aparelho e só são enviadas ao próprio provedor;
  erros/diagnóstico nunca incluem a chave. Segredo de servidor pertence
  ao backend CORE (Worker), nunca ao cliente.
- Sem merge, deploy, release, migração ou mudança de credenciais nesta
  branch. Publicação depende de aval do dono + teste no iPhone.

## Testes

`tests/core-fallback-quota.test.js` (novo): 429 com fallback configurado
sem espera, 402 sem fallback com quota estruturada, circuito aberto sem
chamada de rede, timeout/rede com failover, 5xx repetido abrindo circuito,
todos indisponíveis, `parseRetryAfter`, fila da UI com reenvio sem
duplicata e recuperação de pendência ao abrir.
Suíte completa: `node --test tests/*.test.js` → 146/146.

## Pendente (só o dono/iPhone decide)

- Validar no iPhone após eventual publicação aprovada: enviar com
  Pollinations limitado, ver quota + fila + Reenviar, e failover com uma
  chave gratuita salva.
- Decidir se salva uma chave gratuita (ex.: Gemini/Groq) para o fallback
  automático existir no aparelho — sem isso, quota = espera com fila.
