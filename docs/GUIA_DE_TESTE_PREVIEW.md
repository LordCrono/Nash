# NASH — Guia de validação do Preview

## Referência de desenvolvimento

- Repositório privado: `LordCrono/Nash`.
- Branch ativa: `feat/nash-chatgpt-mcp`.
- Pull request #2 permanece draft; não fazer merge sem autorização.
- Não usar a branch antiga `feat/session-auth` ou `feat/nash-evolver-foundation` para validar a versão atual.
- Não executar deploy de produção durante estes testes.

## Abrir o Preview correto

1. Abra o PR #2 ou GitHub Actions → NASH Preview.
2. Use a URL associada ao commit mais recente da branch `feat/nash-chatgpt-mcp`.
3. Confirme que o commit exibido corresponde ao head atual do PR.
4. Não use links de deployments antigos ou URLs efêmeras de commits anteriores.

## Teste de instalação limpa no iPhone

1. Abra a URL atual diretamente no Safari.
2. Recarregue a página para receber o app shell mais recente.
3. Faça login.
4. Confirme que a interface exibe **NASH CORE · VERSÃO 1.0** e **NASH 1.0**.
5. Se quiser instalar, use Compartilhar → Adicionar à Tela de Início.
6. Abra o ícone recém-adicionado e confirme a mesma versão.

A atualização do Preview não prova, sozinha, que um ícone PWA antigo já recebeu o app shell novo. O cache atual foi incrementado para `nash-shell-v4`.

## Testes funcionais

- [ ] `GET /api/health` retorna `status: "online"`.
- [ ] `aiConfigured`, `authConfigured` e `memoryConfigured` aparecem como `true`.
- [ ] Login errado é recusado; login correto abre a interface.
- [ ] Atualizar a página mantém a sessão enquanto o cookie é válido.
- [ ] Uma mensagem recebe resposta do modelo real.
- [ ] A seção Memória carrega conteúdo e versão.
- [ ] Salvar memória confirma sucesso do servidor e incrementa a versão.
- [ ] Encerrar sessão, fechar/reabrir e iniciar nova conversa recupera a frase salva.
- [ ] Indicador do chat exibe `MEMÓRIA CARREGADA · vN`.
- [ ] Duas gravações concorrentes com a mesma versão: uma vence e outra recebe conflito 409.
- [ ] Logout encerra o acesso no navegador.

## MCP / ChatGPT

A conexão ainda depende de OAuth real e de um workspace ChatGPT elegível. Não considerar conectado só porque `/mcp` responde ou o endpoint de metadata existe.

Depois de configurar o provedor OAuth no Preview:
- [ ] Metadata OAuth Protected Resource válida.
- [ ] Issuer, audience, JWKS, expiração e escopos verificados.
- [ ] Handshake OAuth concluído usando a Redirect URI exibida pelo cliente.
- [ ] `initialize` e `tools/list` funcionam.
- [ ] Ferramentas de leitura funcionam com `nash:read`.
- [ ] `nash_memory_save` exige `nash:write` e versão esperada.
- [ ] Gravação MCP é confirmada pelo servidor e recuperada no PWA.

## Segurança

- Não colocar dados altamente sensíveis, senhas, tokens ou chaves na memória.
- Não compartilhar senha nem secrets em capturas de tela.
- Preview URLs são públicas por padrão; a interface exige login, mas página e health podem estar acessíveis.
- Testes automatizados com IA simulada não comprovam inferência real.
- Não confundir HTTP 202 do control plane com deploy concluído.
