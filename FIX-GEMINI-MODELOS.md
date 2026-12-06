# NASH — Correção: fallback de modelos do Gemini

Data: 06/12/2026. Arquivo alterado: `nash-router.js`.

## Causa

Com a chave salva e válida (diagnóstico mostrava "Gemini ● salva"), o
chat caía no modo local e o "Testar conexão" falhava com abort:

- `gemini-2.5-flash` (modelo padrão/fallback antigo) responde
  **HTTP 404** — não está mais disponível para usuários novos.
- A descoberta (`GET /v1beta/models`) devolve uma lista longa e o
  `pickGeminiModel` escolhia **um** modelo só: o flash não-lite mais
  novo (`gemini-3.8-flash`), que está sobrecarregado (**HTTP 503** /
  trava até o timeout). Falhou ele, acabou — modo local.
- Na mesma lista, `gemini-3.5-flash-lite` responde na hora.

## Correção

1. `pickGeminiModels(models)` (nova, exportada): devolve a **lista
   ordenada** de candidatos — só flash, sem exp/preview, só
   `generateContent`, sem modelos de áudio (`tts`) nem de imagem,
   não-lite primeiro (geração mais nova primeiro), lite depois.
   `pickGeminiModel` continua existindo e devolve o 1º da lista.
2. `discoverGeminiModel`/`resolveGeminiModel` resolvem também a
   lista (`models`). O cache de 7 dias vale como 1º candidato; se ele
   for o único candidato e falhar, a chamada força uma nova descoberta.
3. `callGemini` tenta os candidatos em ordem — até 3 não-lite + até 2
   lite (a lista real é longa; sem isso o lite nunca é alcançado).
   Erro HTTP, de rede ou abort/timeout passa ao próximo. Sucesso
   salva no cache o modelo que funcionou. Se todos falharem, rejeita
   com o último erro.
4. Fallback padrão trocado: `gemini-2.5-flash` →
   `gemini-3.5-flash-lite` (config padrão e fallbacks da descoberta).

## Testes

- `node --check` em todos os JS: OK.
- Simulado (fetch mock, sem rede/chave): **8 PASS, 0 FAIL** — inclui o
  cenário "1º modelo 503, 2º 404, lite responde 200" e a conferência
  de que a chave não vaza nos resultados.
- Real (Node, chave do usuário, fora do repositório): o chat
  respondeu pelo **Gemini, modelo `gemini-3.5-flash-lite`**, após as
  falhas dos candidatos anteriores — texto: "Oi! A minha função é
  ajudar você a encontrar respostas, criar conteúdos e resolver
  problemas de forma rápida e eficiente."

Nenhuma chave real neste arquivo ou no código.
