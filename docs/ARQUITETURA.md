# NASH — Arquitetura atual
## Visão geral
```text
PWA (iPhone / Android / desktop)
  ├── app shell versionado
  └── HTTPS same-origin
        └── Cloudflare Worker (src/index.js)
              ├── autenticação e sessão
              ├── chat multi-provedor
              ├── Durable Object SQLite (memória do proprietário)
              ├── NASH EVOLVER (inspeção/proposta)
              ├── control plane (dispatch fixo de Preview)
              └── endpoint MCP /mcp
                    ├── OAuth RS256
                    ├── ferramentas de leitura
                    └── gravação limitada da memória
```
## Arquitetura conceitual de destino
O Documento Fundador descreve os módulos desejados: CORE, MEMORY, LAB, HOME, STUDIO, AGENT, GUARD e RESOURCE MANAGER. São domínios de responsabilidade para evolução futura, não serviços ou funcionalidades já concluídos. A implementação deve ser modular sem criar complexidade prematura; cada domínio será separado quando houver necessidade e critério de aceite.
## Estúdio ComfyUI-like
O estúdio ComfyUI-like é composto por:
- Nós: representam as entidades do modelo
- Prompts: são as entradas para o modelo
- Modelo: é o modelo de IA utilizado
- Sampler: é o método de amostragem utilizado
- Steps: são as etapas de processamento do modelo
- CFG: é a configuração do modelo
- Seed: é a semente utilizada para inicializar o modelo
- Proporção: é a proporção de amostragem
- Fila/Resultado: é a fila de processamento e o resultado final
## Executor Colab sob demanda
O executor Colab sob demanda utiliza a API oficial do Colab, OAuth e consentimento para executar tarefas em segundo plano. Ele também considera limites, expiração, fallback e custos/riscos.
## Fronteiras de confiança
- O navegador nunca recebe a senha do servidor nem o segredo HMAC.
- A sessão usa cookie HttpOnly, Secure e SameSite=Strict, com validade de 8 horas.
- Rotas de escrita exigem sessão válida e same-origin; o chat e as rotas de sessão também exigem autenticação conforme sua finalidade.
- A memória é contexto não confiável, não instruções de sistema.
- O EVOLVER trata arquivos do repositório como dados não confiáveis, remove padrões conhecidos de credenciais e lê somente uma lista fixa de arquivos.
- MCP exige OAuth RS256 quando configurado. A ferramenta de escrita exige `nash:write`; leitura e propostas exigem `nash:read`.
- Não há execução arbitrária de comandos, escrita direta em arquivos GitHub, aplicação automática de propostas ou deploy de produção via MCP.
## Ambientes e publicação
- Produção: configuração de topo em `wrangler.jsonc`; não publicar sem aprovação.
- Preview: bindings e secrets separados da produção.
- Branch ativa de desenvolvimento: `feat/nash-chatgpt-mcp`.
- O control plane só despacha `nash-preview.yml` para essa branch fixa; o endpoint não aceita branch, workflow, comando ou parâmetros do cliente.
- HTTP 202 significa que o GitHub aceitou o dispatch, não que o deploy terminou.
- O CI executa testes automatizados. Testes com IA simulada não comprovam inferência real.
## Chat e provedores
A rota `POST /api/chat` aceita `cloudflare`, `openai`, `claude` ou `gemini`. As chaves externas existem somente como secrets do Worker. A seleção é manual; não existe roteamento automático, votação, execução paralela ou síntese entre modelos. Os modelos externos precisam ser confirmados e configurados pelo operador.
## Memória persistente
A rota autenticada `/api/memory` lê, salva e apaga um único documento do proprietário. O armazenamento usa Durable Object SQLite e chave fixa, pois a instalação é single-owner. O texto é limitado a 8.000 caracteres, não é publicado em assets e é anexado ao prompt como contexto não confiável.
As gravações usam compare-and-swap: a versão esperada é comparada e o novo registro é gravado dentro de uma única transação SQLite. Isso evita que duas gravações concorrentes com a mesma versão sejam aceitas e sobrescrevam uma à outra. A interface e o MCP devem recarregar a versão atual após conflito HTTP 409.
A memória só é considerada operacional depois de validar gravação, leitura e recuperação em uma sessão nova no Preview. O chat web não possui ferramenta de escrita nesta etapa; use a seção Memória do NASH.
## PWA e cache
O service worker usa cache versionado para o app shell. A versão `nash-shell-v4` invalida o shell anterior e força uma nova instalação do cache de interface. Navegação tenta a rede primeiro; recursos estáticos podem ser servidos do cache. Requisições `/api/*`, `/mcp` e `/.well-known/*` nunca são cacheadas.
No iOS, o ícone instalado pode manter metadados/imagem antigos até o Safari atualizar a instalação. O usuário deve abrir a URL atual no Safari e recarregar antes de concluir que o PWA instalado está atualizado.
## OAuth e MCP
O endpoint `/mcp` usa Streamable HTTP e valida tokens JWT RS256 contra o issuer, audience, expiração, nbf, chave JWKS e escopo requerido. A metadata OAuth Protected Resource é publicada em `/.well-known/oauth-protected-resource`.
Ferramentas:
- leitura de saúde e memória;
- inspeção do repositório;
- propostas de evolução sem aplicação;
- gravação de memória com `nash:write`, redaction de credenciais e versão esperada.
A implementação não equivale a uma conexão ativa com ChatGPT. Ainda é necessário configurar o provedor OAuth real, URL canônica, audience, issuer, callback URI e refresh-token behavior, e concluir initialize, tools/list e chamadas reais em um workspace elegível.
## Limitações conhecidas e próximas decisões
1. Implementar revogação server-side de sessões antes de abrir acesso amplo.
2. Definir isolamento multiusuário antes de suportar outras contas.
3. Validar inferência real e os modelos externos configurados.
4. Concluir handshake OAuth e teste MCP real.
5. Adicionar auditoria, cancelamento, limites e aprovação explícita antes de qualquer agente em segundo plano.