# NASH MCP — configuração OAuth (Preview)

O endpoint MCP usa OAuth 2.1 fornecido por um provedor de identidade estabelecido. Não implemente autenticação OAuth artesanal no Worker.

## Variáveis do Worker Preview

Configure somente no ambiente Preview:

- `NASH_MCP_PUBLIC_URL`: URL HTTPS canônica do Worker Preview, sem barra final. Deve ser a mesma URL usada como recurso OAuth.
- `NASH_MCP_AUDIENCE`: exatamente o mesmo identificador configurado como Audience/Identifier da API no Auth0.
- `NASH_OAUTH_ISSUER`: URL Issuer do tenant Auth0, incluindo a barra final quando exibida no discovery document.

Essas variáveis não são segredos. Nunca coloque Client Secret, senha, token ou chave privada no repositório.

## Configuração Auth0

1. Crie uma API para o NASH.
2. Defina o Identifier exatamente igual a `NASH_MCP_AUDIENCE`.
3. Crie a permissão `nash:read`.
4. Ative Dynamic Client Registration (DCR) nas configurações avançadas do tenant.
5. Ative Resource Parameter Compatibility Profile para que o parâmetro OAuth `resource` enviado pelo ChatGPT seja convertido na audiência do token.
6. Confirme que o discovery OIDC do tenant publica endpoints de autorização/token e suporte a PKCE S256.
7. Confirme que o JWKS do issuer publica as chaves de assinatura RS256.
8. Restrinja a API e o tenant ao uso pessoal necessário; não habilite permissões de escrita para esta primeira conexão.

## Contrato de segurança implementado

- O Worker publica `/.well-known/oauth-protected-resource`.
- O MCP aceita tokens JWT RS256 assinados pelo issuer configurado.
- Cada chamada exige issuer, audience, expiração e escopo `nash:read` válidos.
- As ferramentas disponíveis são somente leitura: saúde, leitura da memória e inspeção do repositório.
- O token Bearer de desenvolvimento anterior permanece apenas como fallback de ambiente de teste quando OAuth não está configurado. Não o use para conectar o ChatGPT.
- Não há deploy Preview automático nesta etapa.

## Antes de conectar o ChatGPT

1. Revisar os testes do branch.
2. Configurar as três variáveis no Preview e a API no Auth0.
3. Publicar somente no Worker Preview isolado.
4. Verificar o documento de metadados e a assinatura de um token emitido pelo Auth0.
5. Conectar pelo ChatGPT na web, em um plano que permita MCP personalizado.

A URL canônica do Preview precisa ser confirmada no deploy; não use uma URL de deployment efêmera como audience permanente.
