# NASH MCP — configuração OAuth (Preview)

O endpoint MCP usa OAuth 2.1 fornecido por um provedor de identidade estabelecido. Não implemente autenticação OAuth artesanal no Worker.

## Variáveis do Worker Preview

Configure somente no ambiente Preview:

- `NASH_MCP_PUBLIC_URL`: URL HTTPS canônica do Worker Preview, sem barra final. Deve ser a mesma URL usada como recurso OAuth.
- `NASH_MCP_AUDIENCE`: o mesmo endereço HTTPS canônico de `NASH_MCP_PUBLIC_URL`; use esse valor também como Identifier/Audience da API no Auth0. O perfil de compatibilidade do parâmetro `resource` deve fazer o token refletir essa audiência.
- `NASH_OAUTH_ISSUER`: URL Issuer do tenant Auth0, incluindo a barra final quando exibida no discovery document.

Essas variáveis não são segredos. Nunca coloque Client Secret, senha, token ou chave privada no repositório ou em mensagens de chat.

## Configuração Auth0

1. Crie uma API para o NASH.
2. Defina o Identifier exatamente igual a `NASH_MCP_AUDIENCE`.
3. Crie as permissões `nash:read` e `nash:write`. Solicite ambas somente para o cliente pessoal autorizado.
4. Configure um método de identificação de cliente OAuth aceito pelo ChatGPT. Prefira Client ID Metadata Documents (CIMD) quando suportado pelo tenant; habilite Dynamic Client Registration (DCR) se o fluxo de conexão escolhido exigir registro dinâmico.
5. Ative Resource Parameter Compatibility Profile para que o parâmetro OAuth `resource` enviado pelo ChatGPT seja convertido na audiência do token.
6. Confirme que o discovery OIDC publica endpoints de autorização/token e suporte a PKCE S256.
7. Confirme que o JWKS do issuer publica as chaves de assinatura RS256.
8. Habilite emissão e renovação de refresh tokens. Para OpenID Connect, inclua `offline_access` em `scopes_supported` no discovery e confirme que o fluxo de autorização realmente emite refresh tokens.
9. Restrinja a API e o tenant ao uso pessoal necessário. `nash:write` permite somente salvar a memória com controle de versão; gerar propostas de evolução é uma operação de leitura e não aplica alterações. Não há execução de comandos, escrita direta no GitHub ou deploy.
10. Ao criar a conexão no ChatGPT, copie exatamente a Redirect URI exibida na configuração da conexão para a lista de callback URLs permitidas no Auth0. Não adivinhe nem reutilize uma URI de outro modo de conexão.

## Contrato de segurança implementado

- O Worker publica `/.well-known/oauth-protected-resource`.
- O MCP aceita tokens JWT RS256 assinados pelo issuer configurado.
- Cada chamada exige issuer, audience, expiração e escopo OAuth válido: `nash:read` para consultas e propostas não aplicadas; `nash:write` somente para salvar a memória.
- Ferramentas de leitura: saúde, leitura da memória e inspeção do repositório.
- Ferramenta de escrita limitada: salvar memória com `expectedVersion` e proteção contra credenciais. A proposta de evolução é somente leitura e nunca é aplicada automaticamente.
- Não há execução arbitrária de comandos, acesso a segredos, escrita direta em arquivos do GitHub, merge ou deploy de produção via MCP.
- O token Bearer de desenvolvimento permanece apenas como fallback de ambiente de teste quando OAuth não está configurado. Não o use para conectar o ChatGPT.
- O workflow `NASH Preview` publica automaticamente apenas o Worker isolado `nash-preview-mcp` quando `NASH_PREVIEW_ENABLED=true`; o Worker de produção `nash` não é alterado.

## Antes de conectar o ChatGPT

1. Revisar os testes do branch.
2. Configurar a API e o discovery do Auth0.
3. Configurar as três variáveis somente no Worker Preview.
4. Publicar somente no Worker Preview isolado.
5. Verificar o documento de metadados e a assinatura de um token emitido pelo Auth0.
6. Conectar pelo ChatGPT na web somente em um workspace Business ou Enterprise/Edu com permissão para MCP personalizado. O plano Pro pode conectar servidores personalizados apenas com leitura/recuperação; Free não tem conexão MCP personalizada. A conexão MCP personalizada não funciona no aplicativo móvel do ChatGPT: é somente na web. Portanto, o app NASH instalado no iPhone será usado diretamente, e o conector ChatGPT será utilizável em um navegador/ambiente elegível. Use a Redirect URI mostrada pela própria interface.
7. Testar as ferramentas de leitura e confirmar a recuperação da memória de teste `SMOKE-7429`.

A URL canônica do Preview precisa ser confirmada no deploy; não use uma URL de deployment efêmera como audience permanente. O ChatGPT pode perder acesso se o provedor não emitir refresh tokens ou não anunciar `offline_access` (ou mecanismo equivalente) em seus metadados.


## Estado real da integração

A implementação do endpoint e dos testes OAuth não representa uma conexão ativa com o ChatGPT. O handshake OAuth depende de um tenant/provedor real, variáveis do Worker Preview, callback URI e autorização em um plano/workspace elegível. Não declarar o plugin conectado antes de concluir um handshake real e executar initialize, tools/list e chamadas de ferramentas no ChatGPT.
