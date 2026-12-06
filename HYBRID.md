# NASH 0.1 — Roteador híbrido — v3 (redundância local máxima)

Roteador gratuito que usa o máximo de IAs gratuitas viáveis, com redundância local máxima — para o Nash nunca parar por depender de um só provedor, local ou de nuvem.

> Não existe plano gratuito de nuvem verdadeiramente ilimitado. O “praticamente ilimitado” aqui vem de combinar: vários locais sem contador + vários gratuitos de nuvem com fallback automático. Se um falha, o próximo assume — local ou nuvem.

## O que mudou na v3

- Cadeia local ampliada de 1 para 6: Ollama, LM Studio, Jan, llama.cpp, GPT4All e WebLLM.
- **Local primeiro por padrão** (`localFirst: true`): tenta todos os locais em ordem e só depois vai para a nuvem gratuita. Pode ser desligado em `setConfig({ localFirst: false })` para voltar ao roteamento por força com local misturado à nuvem.
- Kaggle Notebooks entra como segunda GPU gratuita sob demanda, além do Colab — ambos desativados por padrão.
- Contagem de uso e cooldown de 10 minutos após 429 passam a cobrir todos os 16 provedores (6 locais + 9 de nuvem + Colab/Kaggle).
- `NashRouter.probeLocals()` sonda os servidores locais e a WebGPU.

## Como o equilíbrio funciona agora, passo a passo

1. **Classifica a mensagem:** simples, código, rápida, longa, RAG, grande ou pesada — por tamanho, contexto e palavras como “código”, “pesquise”, “documento”, “arquitetura”, “planeje”.
2. **Tenta os locais em ordem fixa, um por vez, sem loop infinito:**
   Ollama → LM Studio → Jan → llama.cpp → GPT4All → WebLLM.
3. **Se nenhum local responder, vai para a nuvem gratuita** na ordem por força da tarefa: código → Mistral/Groq, longo → Gemini, RAG → Cohere, grande → NVIDIA, rápido → Cloudflare/Groq, pesada → Colab/Kaggle (só se ligados) e depois Gemini/NVIDIA/Groq.
4. **Em erro 429/limite, 5xx ou rede, registra e passa para o próximo.** Após um 429, o provedor fica 10 minutos em pausa.
5. **Conta uso em `localStorage`:** por dia, por provedor — pedidos, tokens estimados e erros. Nada disso sai do navegador.
6. **Se tudo falhar:** volta o texto local original do `App.js`, sem travar a interface.

## Pilha local completa — para que serve cada um

| Local | Porta padrão | Melhor para | Limite de hardware |
|---|---|---|---|
| Ollama | `http://localhost:11434` | Dia a dia, API para scripts, o padrão da cadeia | Modelo precisa caber na RAM/VRAM. 7–8B: ~4–6 GB; 13–14B: ~8–10 GB. |
| LM Studio | `http://localhost:1234` | Quem prefere interface gráfica: baixar modelo com clique, aba Developer, Start Server | Mesmo que Ollama; GUI facilita trocar de modelo. |
| Jan | `http://localhost:1337` | Alternativa ao LM Studio, interface limpa, API local | Mesmo que Ollama; habilite Local API Server nas Settings. |
| llama.cpp (`llama-server`) | `http://localhost:8080` (configurável) | Controle máximo de desempenho, modelos GGUF, CPU ou GPU | O mais leve em CPU; ideal quando não há GPU. Quantização Q4_K_M recomendada. |
| GPT4All | `http://localhost:4891` | CPU sem GPU: chat local sem complicação, API local | Feito para rodar bem só com CPU; modelos pequenos (1–8B) são os mais fluidos. |
| WebLLM | Sem servidor | Último fallback local: roda no navegador via WebGPU, sem instalar nada | Exige navegador com WebGPU e modelo pequeno (ex.: 3B). O modelo baixa para o navegador na primeira vez e fica em cache. Sem WebGPU, é pulado. |

Regra prática: se só um local estiver instalado, a cadeia pula os outros em milissegundos e segue. Ter dois ou mais instalados é o que garante que o Nash não pare por causa de um só.

## Nuvem gratuita — ordem depois dos locais

| Provedor | Melhor para | Limite típico do gratuito |
|---|---|---|
| Gemini free (AI Studio) | Contexto longo, qualidade | Cota do plano gratuito, mostrada no AI Studio. Não é ilimitado. |
| Groq free | Resposta rápida | 30 pedidos/min, 1.000 pedidos/dia, 200 mil tokens/dia (modelo gpt-oss-120b). |
| OpenRouter free | Reserva, variedade | Modelos `:free`, 20 pedidos/min, 50 pedidos/dia no gratuito. |
| Mistral Free mode | Código e volume | Cerca de 1 bilhão de tokens/mês no modo free (ver painel). Sem cartão. |
| Cloudflare Workers AI | Rápido/edge | 10.000 Neurons/dia, 300 pedidos/min, reinicia às 00:00 UTC. Precisa de Account ID. |
| NVIDIA API catalog | Modelos grandes | Com limite de taxa por modelo; limites não publicados. Sem cartão. |
| Cohere trial key | RAG / chat com base em documentos | Chave trial: 20 pedidos/min, 1.000 chamadas de API/mês. Não é para produção. |
| SambaNova Cloud | Modelos grandes open-weight | 20 pedidos/min, 20 pedidos/dia, 200 mil tokens/dia. |
| Colab sob demanda | Tarefa pesada, sob demanda | **Desativado por padrão.** T4 16 GB quando disponível, sessão de até ~12h, sem persistência. Não é servidor 24h. |
| Kaggle sob demanda | Segunda GPU pesada, sob demanda | **Desativado por padrão.** Cerca de 30 GPU-horas/semana em T4, sessões de até 12h, sem persistência. Não é servidor 24h. |

## Não incluídos como gratuitos

| Excluído | Motivo |
|---|---|
| Cerebras | Agora exige cartão. |
| GitHub Models | Aposentado em julho de 2026. |
| Hugging Face Inference | Usuário free sem créditos mensais. |

## Chaves — segurança

- Nenhuma chave vai no código ou no repositório.
- Locais não precisam de chave. Nuvem: o usuário digita a chave na interface; ela fica só no `localStorage` (`nash:key:<provedor>`).
- Exemplo sem valores reais: veja `nash-config.example.js`.
- Cloudflare precisa também do Account ID na URL. Colab e Kaggle continuam desativados por padrão.

## Arquivos nesta pasta (trabalho, ainda não enviados ao GitHub)

- `nash-router.js` — roteador v3, cadeia local primeiro, fallback e contagem de uso.
- `App.js` — cópia integrada da v1/v2, sem alteração na v3: já funciona com o roteador v3.
- `nash-config.example.js` — exemplo de config v3, sem chaves reais.
- `HYBRID.md` — este documento.

Para usar no repo, o `index.html` precisa carregar `nash-router.js` antes do `App.js`.

## O que ainda falta decidir (usuário)

- Quais servidores locais vai instalar: Ollama é o mínimo recomendado; LM Studio, Jan, llama.cpp, GPT4All e WebLLM são redundância — quanto mais, menor a chance de parar.
- Qual modelo local em cada servidor (ex.: `llama3.2` no Ollama) e se o computador tem RAM/VRAM para ele.
- Quais chaves gratuitas de nuvem vai criar: Gemini, Groq, OpenRouter, Mistral, Cloudflare, NVIDIA, Cohere e/ou SambaNova.
- Nomes exatos dos modelos gratuitos atuais (confirmar no painel de cada provedor — mudam com frequência).
- Account ID da Cloudflare, se for usar Workers AI.
- Se liga Colab e/ou Kaggle e qual URL do endpoint — desativados por padrão.

## Como desbloquear Groq e OpenRouter (pelo iPhone)

- **Groq (`signup_blocked`)**: o cadastro recusa a conta quando ela não pertence a nenhuma organização. Tente criar a conta pelo iPhone, em console.groq.com, ou com outro e-mail; se pedir convite de organização, só um administrador da organização resolve.
- **OpenRouter (Turnstile)**: a verificação humana do Cloudflare trava no navegador da nuvem. Conclua o cadastro no navegador do próprio iPhone, em openrouter.ai, e crie a chave gratuita lá.
- Sem esses dois, o Nash continua funcionando com Gemini e Mistral — eles são reserva, não bloqueio.
