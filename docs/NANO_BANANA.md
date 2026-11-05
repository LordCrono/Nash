# Nano Banana 2 — integração direta Google Gemini

Verificado em: 05/11/2026.

## Rota

- Provedor: Google Gemini Developer API.
- Modelo: `gemini-3.1-flash-image` (Nano Banana 2).
- Endpoint: `POST https://generativelanguage.googleapis.com/v1/models/gemini-3.1-flash-image:generateContent`.
- Autenticação: secret `GEMINI_API_KEY` no Worker/Preview. A chave nunca é enviada ao navegador nem incluída em logs ou resultados.
- Entrada inicial: prompt textual, proporção e resolução. Referências de imagem ainda não fazem parte deste adaptador.

## Custo estimado por imagem (Standard)

| Resolução | Saída da imagem |
|---|---:|
| 1K | US$ 0,067 |
| 2K | US$ 0,101 |
| 4K | US$ 0,151 |

A tabela oficial informa que o nível gratuito não está disponível para este modelo. Os valores acima cobrem a saída da imagem; tokens de entrada, câmbio e tributos podem variar. O NASH exige confirmação explícita a cada geração e não repete automaticamente chamadas pagas após falhas.

## Segurança e execução

- Ferramenta manual: `image.generate.gemini`.
- Exige `confirmed: true`, prompt limitado a 2.048 caracteres e proporção/resolução permitidas.
- Não pertence à allowlist autônoma nem à allowlist de `mission.run`.
- A resposta só é aceita se contiver imagem inline com assinatura PNG, JPEG ou WebP reconhecida.
- Erros do provedor são sanitizados; corpos de erro e credenciais não são devolvidos.
- O resultado é entregue à sessão do navegador para visualização/download. Persistência permanente do arquivo depende da integração R2, que é uma capacidade separada.

## Estado

O adaptador, a seleção do Studio, a confirmação de custo, o registro da ferramenta e testes unitários foram adicionados na branch `feat/nash-nano-banana-direct-google`. O catálogo marca a rota como `backend_in_progress`, não como funcional.

Ainda é necessário:
1. CI verde para o commit atual.
2. Secret autorizado `GEMINI_API_KEY` configurado no Preview.
3. Uma geração real confirmada pelo usuário no Preview, com custo apresentado antes da chamada.
4. Conferência do arquivo, proporção, resolução, download e histórico.
5. Atualização do catálogo somente depois dessas evidências.

Nenhuma geração paga foi executada durante a implementação e nenhuma publicação de produção foi realizada.

## Fontes oficiais

- API de geração de imagens: https://ai.google.dev/gemini-api/docs/generate-content/image-generation
- Preços: https://ai.google.dev/gemini-api/docs/pricing
