# NASH — Correção do Gemini + diagnóstico de conexão

## O problema

Com as chaves do Gemini e do Mistral salvas no painel “Configurar”, o
Nash continuava respondendo só o texto fixo de modo local. O roteador
tentava os provedores, todos falhavam e ele caía no fallback local.

## A causa (Gemini)

As chaves novas do Google AI Studio começam com `AQ.`. Com esse tipo
de chave, o `POST .../v1beta/models/<modelo>:generateContent` devolve
**HTTP 404 de corpo vazio** quando a chave é enviada só no cabeçalho
`x-goog-api-key` — era exatamente o que o `callGemini` do roteador
fazia. O 404 sem corpo não diz nada, então o roteador só sabia que
tinha falhado e passava para o próximo provedor, até cair no local.

Fonte da pesquisa (05/12/2026): chatoverflow.dev, 14/11/2026 — chaves
novas no formato `AQ.` dão 404 vazio com o header e funcionam com a
chave como parâmetro de URL.

## A correção

Em `nash-router.js`, o `callGemini` agora envia a chave como parâmetro
de consulta na URL:

```
POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=<chave>
```

O cabeçalho `x-goog-api-key` **não é mais enviado** (só o parâmetro,
conforme a fonte — enviar os dois juntos não foi testado). O modelo
continua `gemini-2.5-flash`. Nada muda para os outros provedores.

## O diagnóstico (“Testar conexão”)

Para ninguém mais ficar no escuro quando um provedor falha, o roteador
ganhou duas funções:

- `NashRouter.testProvider(nome)` — testa um provedor com o prompt
  mínimo “diga oi” e resolve `{ provider, label, ok: true, ms }` ou
  `{ provider, label, ok: false, error, ms }`. O `error` traz o status
  HTTP quando existe um (ex.: `HTTP 404`) ou a mensagem do erro
  (ex.: erro de CORS). Provedor sem chave não é chamado: volta como
  `sem chave`.
- `NashRouter.testAll()` — testa todos os provedores de nuvem e de
  GPU sob demanda do painel (Gemini, Groq, OpenRouter, Mistral,
  Cloudflare, NVIDIA, Cohere, SambaNova, Colab, Kaggle) e resolve um
  array com um resultado por provedor, na mesma forma.

Nenhum resultado ou log inclui valores de chave.

No painel “Configurar” há agora o botão **Testar conexão**, que roda
`testAll()` e mostra uma linha por provedor dentro do painel:

```
Gemini: OK
Mistral: OK
Groq: falhou — sem chave
```

## Como usar

1. Cole a chave no painel “Configurar” e toque em **Salvar**.
2. Toque em **Testar conexão** e leia as linhas:
   - `OK` — o provedor respondeu com a chave salva.
   - `falhou — HTTP 401/403` — chave inválida ou sem permissão; gere
     outra chave no painel do provedor.
   - `falhou — HTTP 404` — modelo ou endpoint errado; verifique o
     modelo configurado.
   - `falhou — HTTP 429` — limite gratuito atingido; aguarde ou use
     outro provedor.
   - `falhou — Failed to fetch` — bloqueio de rede/CORS ou sem
     internet; tente de novo.
   - `falhou — sem chave` — nenhum teste feito; cole a chave e salve.
3. Se um provedor falhar no teste, ele também vai falhar no chat —
   o roteador pula para o próximo e, sem nenhum funcionando, responde
   o texto de modo local.

## Arquivos alterados

- `nash-router.js` — `callGemini` com `?key=`; `testProvider()` e
  `testAll()`; exportados na API.
- `App.js` — botão “Testar conexão” no painel, com as linhas de
  resultado (só `textContent`, sem HTML).
- `index.html` — campo “Diagnóstico” com o botão e a área de
  resultados dentro do painel.
- `style.css` — estilos do botão e das linhas de resultado.
- `nash-config.example.js` — comentário no bloco Gemini explicando o
  `?key=`.

## Testes

- `node --check` em todos os arquivos JS: OK.
- Teste com fetch simulado (`/tmp/nash-router-fix-test.js`): o mock
  devolve 404 de corpo vazio para a chamada antiga (chave no header)
  e 200 com texto para a chamada nova (`?key=`); o roteador corrigido
  responde via Gemini. `testProvider`/`testAll` devolvem `ok`/`error`
  com o status HTTP, e nenhuma saída contém o valor da chave.
- Nenhuma chave real no código (busca por padrões de chave).
