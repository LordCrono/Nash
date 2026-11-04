# NASH — Guia de validação do Preview

## Antes do primeiro deploy

- [ ] O repositório permanece privado.
- [ ] A branch de trabalho é `feat/session-auth`.
- [ ] A branch `main` não foi alterada.
- [ ] Os três GitHub Actions secrets foram cadastrados diretamente no GitHub.
- [ ] O token Cloudflare tem somente as permissões necessárias para Worker Preview e recursos associados.
- [ ] Nenhum token ou senha foi colocado em arquivo, commit ou conversa.

## Execução

1. Abra o workflow **NASH preview** em GitHub → Actions.
2. Confirme que a execução da branch `feat/session-auth` terminou em sucesso.
3. Abra o resumo da execução e copie a Preview URL publicada.
4. Não use um endereço antigo de Preview ou de produção para avaliar a versão atual.

## Verificações HTTP e interface

- [ ] A raiz da Preview abre a interface.
- [ ] `GET /api/health` retorna JSON com `status: "online"`.
- [ ] `aiConfigured` e `authConfigured` aparecem como `true`.
- [ ] A tela de login aparece quando não há sessão.
- [ ] Senha errada retorna mensagem de credenciais inválidas.
- [ ] Senha correta abre o chat.
- [ ] Atualizar a página mantém a sessão enquanto o cookie é válido.
- [ ] Uma mensagem recebe resposta do modelo real, não de mock.
- [ ] Logout encerra o acesso no navegador.
- [ ] Abrir novamente a URL exige login.
- [ ] A rota de chat sem sessão é recusada.

## Diagnóstico

| Sintoma | Possível causa |
|---|---|
| Página não abre | Preview URL errada, build/deploy falhou ou assets ausentes |
| `authConfigured=false` | Secrets de runtime não foram aplicados ao Preview |
| `aiConfigured=false` | Binding Workers AI ausente na configuração de Preview |
| Login retorna 503 | Senha/segredo de sessão ou binding do rate limiter não configurado |
| Chat retorna 503 | Workers AI indisponível ou binding ausente |
| Chat retorna 502 | Falha do provedor/modelo ou resposta inválida |
| Login retorna 429 | Limite de tentativas atingido; aguardar a janela |

## Segurança durante o teste

- A função recomendada do token é **Editor** com escopo somente no Worker existente `nash` (ou a permissão legada `Workers Scripts: Edit` com o mesmo escopo). Não conceder Admin para esta publicação.

- Preview URLs são públicas por padrão; o login da aplicação protege a conversa, mas a página e o endpoint de saúde continuam acessíveis.
- Não coloque dados pessoais sensíveis no primeiro teste.
- Não compartilhe senha ou token em capturas de tela.
- Não execute deploy de produção como tentativa de corrigir Preview.
- Um sucesso nos testes automatizados não comprova conectividade real com Workers AI.
- Workers AI e Rate Limiting têm limites e condições de uso; verificar consumo e preços atuais na conta.

## Critério de conclusão

Só considerar o MVP de Preview pronto quando a URL atual abrir, o login funcionar, o endpoint de saúde confirmar os bindings e uma mensagem retornar resposta real do modelo.


## Aceitação da memória entre sessões

1. Entre no NASH e abra a seção **Memória do NASH**.
2. Cole uma frase de teste nova no campo de memória e toque em **Salvar memória**.
3. Aguarde a confirmação do servidor e confira a versão/horário exibidos.
4. Encerre a sessão, feche o app e entre novamente.
5. Inicie uma conversa nova e pergunte sobre a frase salva, sem repeti-la no chat.
6. Confirme no indicador do chat que a memória aparece como **MEMÓRIA CARREGADA · vN**.

**Importante:** pedir ao modelo no chat que “salve” uma informação não grava a memória nesta versão. O chat não possui ferramenta de escrita. A gravação é feita pela seção Memória; o modelo deve confirmar uma gravação somente quando o servidor retornar sucesso. Uma resposta conversacional dizendo “salvei” não é evidência de persistência.
