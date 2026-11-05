# NASH

Assistente pessoal modular, com foco em autonomia controlada, baixo custo e evolução incremental.

## Estado atual — versão 0.2

- Interface web responsiva em HTML/CSS/JavaScript puro.
- Chat conectado ao endpoint `/api/chat`.
- Histórico local de conversa no navegador.
- Ação para iniciar uma nova conversa.
- Endpoint server-side preparado para Cloudflare Workers AI.
- Tratamento explícito para motor de IA ainda não configurado.

## Publicação no Cloudflare

Este repositório é uma aplicação estática com Cloudflare Pages Functions.

1. Configure o projeto como **Cloudflare Pages**, conectado ao repositório `LordCrono/Nash`.
2. Framework preset: **None / Nenhum**.
3. Build command: deixe vazio.
4. Build output directory: `/` ou `.` (diretório raiz do repositório, conforme o campo aceitar).
5. Salve e publique.

A pasta `functions/api/chat.js` cria a rota `/api/chat`.

## Conectar o motor de IA

No projeto Cloudflare Pages, abra **Settings → Bindings → Add → Workers AI** (a nomenclatura pode variar conforme o painel) e adicione um binding **Workers AI** com o nome exato:

`AI`

O endpoint usa por padrão o modelo ativo `@cf/meta/llama-3.1-8b-instruct-fast`. Modelos e preços podem mudar; confira o catálogo antes de aumentar o uso. Opcionalmente, configure a variável `NASH_MODEL` para outro modelo disponível na sua conta.

Depois de adicionar ou alterar bindings, faça um novo deploy.

## Segurança antes de liberar acesso público

- Proteja o site com Cloudflare Access ou autenticação equivalente antes de habilitar inferência para visitantes.
- Não coloque tokens ou chaves de provedores no JavaScript do navegador.
- O endpoint não recebe nem expõe credenciais de provedores; o binding Workers AI é server-side.
- Configure limites de uso e monitore consumo no painel Cloudflare antes de compartilhar o endereço publicamente.

## Limitações conhecidas

- O binding Workers AI ainda precisa ser ativado no painel Cloudflare. As chamadas de inferência podem gerar cobrança conforme a tabela vigente; monitore o consumo e os limites antes de liberar o acesso.
- Login próprio, múltiplas conversas persistentes em nuvem, memória de longo prazo, voz, automações e integrações externas ainda não estão implementados.
- O histórico atual fica somente no navegador/dispositivo e pode ser apagado pelo usuário.
- A publicação e o teste real dependem da configuração Cloudflare descrita acima.

## Estrutura

```
index.html
style.css
App.js
functions/
  api/
    chat.js
```
