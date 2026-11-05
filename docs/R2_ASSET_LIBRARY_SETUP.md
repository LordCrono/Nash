# Biblioteca permanente do NASH (Cloudflare R2)

O Worker inclui rotas autenticadas para upload, listagem, leitura e exclusão de arquivos. A integração fica deliberadamente em estado indisponível até que o proprietário crie e conecte um bucket R2.

## Configuração no Cloudflare

1. No painel Cloudflare, abra **Armazenamento e bancos de dados → R2 Object Storage**.
2. Crie um bucket privado, por exemplo `nash-assets-preview`. Não habilite acesso público.
3. Abra **Workers e Pages → nash → Configurações → Vinculações (Bindings)**.
4. Adicione uma vinculação **R2 bucket** com o nome de variável **NASH_R2** e selecione o bucket criado.
5. Salve e publique o Worker de Preview.
6. Entre no NASH e abra **Biblioteca permanente**. O painel de capacidades deve mostrar o binding R2 disponível.

> Os nomes dos menus podem variar conforme o idioma/versão do painel Cloudflare. Não crie um domínio público para o bucket.

## API

- `GET /api/assets`: lista até 100 arquivos e retorna cursor quando houver mais.
- `POST /api/assets?name=arquivo.png`: recebe o arquivo binário no corpo; exige MIME permitido e tamanho até 25 MB.
- `GET /api/assets/{uuid}`: entrega o arquivo com cabeçalhos privados.
- `DELETE /api/assets/{uuid}`: remove o arquivo.

Tipos aceitos: JPEG, PNG, WebP, MP4, WebM, MPEG audio, MP4 audio, WAV e PDF.

Todas as rotas exigem sessão NASH. Escritas exigem same-origin e rate limit. O nome do arquivo é normalizado, o identificador é um UUID gerado no servidor e o bucket permanece privado.

## Estado e validação

- Código e testes automatizados: implementados.
- Sem binding R2: endpoint responde HTTP 503 e não simula persistência.
- Com binding R2: o teste de integração deve executar upload/listagem/leitura/exclusão no Preview com um arquivo de teste.
- Não marque a capacidade como `verified_preview` antes do round-trip real no bucket do usuário.
