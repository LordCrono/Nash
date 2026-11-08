# Wukong Remote Bridge — arquitetura para controle entre celular e PC

Status: proposta técnica; não implementa streaming, conexão remota ou envio de comandos. Não habilita os controles da interface.

## Objetivo do próximo marco

Permitir que o usuário abra o NASH no Android ou iPhone e controle manualmente uma cópia legítima de Black Myth: Wukong executada em um PC Windows que ele possui ou administra. O jogo continua rodando no PC. O celular recebe vídeo e envia somente comandos de controle explicitamente autorizados pelo usuário.

A ponte não deve transformar Colab, Workers ou um serviço de cloud gaming em uma máquina Windows improvisada. Também não deve permitir que a IA jogue sozinha.

## Arquitetura recomendada

Separar sinalização, mídia e comandos:

1. **NASH PWA (celular/PC):** interface autenticada, pareamento, visualização do estado, controles manuais e botão de parada.
2. **NASH Worker + Durable Object de sessão:** sinalização WebRTC, criação de sala efêmera, autorização e coordenação do ciclo de vida. O Worker não deve transportar vídeo bruto.
3. **Companion Windows:** processo local iniciado pelo usuário no PC que executa o jogo. Mantém conexão de saída com o serviço de sinalização; não abre porta pública nem exige port forwarding.
4. **WebRTC:** conexão peer-to-peer entre navegador e Companion. Usar uma faixa de vídeo para a imagem do jogo e um DataChannel separado para mensagens de controle.
5. **STUN/TURN:** STUN tenta descobrir caminhos diretos através de NAT. TURN é fallback quando a conexão direta falha; requer serviço de relay e pode gerar custos/limites. Não prometer conectividade universal nem custo zero sem medir e testar o provedor escolhido.

### Por que não fazer proxy de vídeo pelo Worker

Vídeo interativo exige largura de banda contínua e baixa latência. Encaminhar cada frame pelo Worker adicionaria custo, consumo de tráfego e latência. O Worker/DO deve cuidar apenas de sinalização, autorização e metadados mínimos; mídia e DataChannel devem usar WebRTC.

## Fluxo de pareamento

1. O usuário inicia o Companion no PC e escolhe **Permitir conexão remota**.
2. O Companion cria um código aleatório de uso único, com validade curta, exibido localmente.
3. O usuário entra no NASH autenticado no celular e digita/escaneia esse código.
4. O serviço valida o código, vincula celular e Companion a uma sala efêmera e consome o código.
5. Os pares trocam offer/answer e ICE candidates via sinalização autenticada.
6. O Companion exibe que existe uma sessão remota ativa; o usuário confirma **Iniciar transmissão** no PC.
7. O celular mostra o vídeo e habilita controles apenas após handshake completo e confirmação explícita.
8. **Encerrar sessão** em qualquer ponta revoga a sessão, fecha DataChannels/peer connection, para a captura e libera todos os botões/teclas pressionados.

Códigos de pareamento nunca devem ser reutilizáveis. Não usar credenciais de loja, senhas ou tokens permanentes para parear.

## Protocolo mínimo

Mensagens de controle em JSON estrito, versionadas e pequenas. Exemplo conceitual:

- `protocol`: versão fixa e validada.
- `sessionId`: identificador aleatório da sessão atual.
- `sequence`: contador monotônico para rejeitar replay e duplicatas.
- `expiresAt`: prazo curto; mensagens vencidas são descartadas.
- `action`: enumeração fechada (ex.: `move_forward`, `move_back`, `move_left`, `move_right`, `attack`, `dodge`, `jump`, `interact`).
- `phase`: `down` ou `up` para controles contínuos, quando aplicável.

Não aceitar texto arbitrário, shell, comandos de sistema, atalhos globais, scripts, macros ou payloads que selecionem teclas arbitrárias. Validar no Companion, mesmo que o Worker também valide.

## Segurança obrigatória

- Companion escuta apenas em loopback para administração local; conexão remota é sempre iniciada de saída pelo Companion.
- TLS para sinalização; WebRTC fornece DTLS-SRTP/DTLS para mídia e DataChannel.
- Pareamento de uso único, expiração curta, autorização por sessão e revogação imediata.
- Limites de tamanho, frequência, duração de botão pressionado e número de mensagens.
- Verificar foco da janela do jogo antes de encaminhar input; nunca enviar input se o jogo perder foco.
- Ao perder heartbeat, fechar conexão, cancelar fila e enviar release para todos os botões/teclas mantidos.
- Botão de emergência sempre visível no celular e no PC.
- Captura limitada à janela do jogo quando o sistema permitir; indicador visível; nenhuma gravação ou upload persistente por padrão.
- Não registrar frames, teclas ou credenciais em logs.
- Não expor endpoint de controle público, não abrir porta no roteador e não usar túnel genérico para publicar o Companion.
- Modo autônomo da IA permanece fora do escopo e desabilitado.

## Limites reais de custo e conectividade

- WebRTC direto pode funcionar sem relay em algumas redes, mas não em todas.
- STUN não substitui TURN. Redes corporativas, CGNAT e NATs restritivos podem impedir conexão direta.
- Um TURN gratuito público não é uma dependência confiável para produto; cotas, disponibilidade, privacidade e limites podem mudar.
- Portanto, a primeira versão deve mostrar estados distintos: **pareado**, **conectando**, **conectado direto**, **conectado via relay**, **bloqueado pela rede** e **desconectado**.
- Se não houver rota WebRTC válida, falhar com mensagem clara. Não simular vídeo nem habilitar botões.
- O modo local no mesmo PC continua sendo o caminho de menor complexidade; o remoto é uma camada opcional posterior.

## Compatibilidade a verificar antes de implementar

- Windows 10/11 e API de captura de janela suportada.
- Captura de janela com consentimento e comportamento com jogo em fullscreen/borderless.
- Navegadores Android Chrome e iOS Safari/PWA: WebRTC, DataChannel, reprodução de vídeo e reconexão.
- Latência de ida e volta, taxa de quadros, resolução adaptativa, consumo de dados móveis e aquecimento do telefone.
- Controle de gamepad virtual versus input de teclado: escolher somente após teste real e revisão das regras aplicáveis ao jogo. Não usar injeção no processo, leitura de memória ou bypass de anti-cheat.
- Regras do jogo, launcher e eventuais serviços intermediários sobre input remoto. Se proibido, limitar a experiência a vídeo/guia sem encaminhamento de input.

## Plano de implementação incremental

1. **Sinalização sem controle:** criar sala efêmera e parear dois navegadores de teste; nenhum acesso ao jogo.
2. **WebRTC data-only:** testar conexão direta, reconexão, expiração, replay e encerramento entre Companion e navegador.
3. **Vídeo de teste:** transmitir uma fonte de teste/desktop autorizado; medir latência e consumo; não capturar o jogo ainda.
4. **Captura do jogo:** adicionar captura de janela com indicador e consentimento local.
5. **Input manual limitado:** implementar allowlist, foco, limites, release automático e emergência; testar primeiro em aplicativo de teste, nunca diretamente em Wukong.
6. **Integração com Wukong:** somente após compatibilidade e permissões verificadas, e teste físico no Windows.
7. **Android/iOS:** validar em aparelhos reais e redes Wi-Fi/móvel distintas.

Cada etapa precisa de testes negativos e evidência de execução real. Build verde ou teste unitário isolado não comprova streaming nem jogabilidade.

## Critérios de aceite para a primeira demonstração remota

- Celular e PC pareiam com código único e expiração.
- A sessão é encerrada e revogada de ambos os lados.
- Conexão direta e falha de conectividade são exibidas corretamente.
- Vídeo de teste chega ao navegador sem passar pelo Worker.
- Nenhum comando é aceito antes da autorização explícita.
- Perda de conexão libera todos os controles e bloqueia novos inputs.
- Não há porta pública, port forwarding, credenciais de loja ou gravação oculta.
- Controles Wukong permanecem desabilitados até a integração real ser aprovada.

## Estado atual

O Companion existente é apenas health-check local em `127.0.0.1:43127`. Ele não faz pareamento, WebRTC, captura ou input. O painel NASH continua fail-closed. Esta especificação define o próximo desenho, não afirma que o jogo já pode ser jogado pelo celular.


## Atualização — protocolo de controle manual (2026-11-08)

Foi adicionado um validador independente em `src/wukong-protocol.js` e testes em `tests/wukong-protocol.test.js`.

O contrato atual:
- Aceita somente oito ações enumeradas de movimento/combate; não aceita comandos arbitrários.
- Vincula cada mensagem a um identificador de sessão.
- Exige sequência monotônica para rejeitar duplicatas/replay.
- Rejeita timestamps vencidos ou excessivamente futuros.
- Limita payload a 1 KiB e duração por ação (movimento até 500 ms; ações pontuais até 180 ms).
- Exige fase explícita `down/up`; liberações de movimento têm duração zero.
- Rejeita campos adicionais, JSON inválido e ações não reconhecidas.

### Evidência de teste
- A suíte específica do protocolo foi executada isoladamente em Node.js no ambiente de trabalho: **6 testes passaram, 0 falharam**.
- Os workflows GitHub Actions para o commit `8ff2e89` terminaram em falha com `steps=[]`; nenhum comando de CI foi executado. Isso não confirma nem reprova o restante da suíte do repositório.
- O validador ainda não está conectado a um transporte WebRTC nem ao Companion; portanto, não envia inputs e não habilita os controles.

Próximo marco: implementar sinalização/pareamento efêmero e testar WebRTC entre dois clientes de demonstração, sem captura de tela ou integração com o jogo.


## Atualização — interface alinhada ao jogo manual (2026-11-08)

- A interface removeu a opção **IA jogar sozinha** e a substituiu por **Dicas da IA**.
- O botão de pausa da IA foi substituído por **Encerrar sessão**.
- O texto do painel deixa explícito que o usuário controla o jogo e a IA é apenas assistência opcional.
- O protocolo inclui também a ação manual `special`, compatível com o botão ESPECIAL do painel.
- Cache PWA atualizado para `nash-shell-v38` e script `wukong-manual-coach-1`.

### Validação adicional
- A suíte isolada do protocolo foi repetida após incluir `special`: **6/6 passaram**.
- GitHub Actions para o commit `81bd21c` voltou a encerrar com falha e sem etapas reportadas (`steps=null` no job; nenhum comando de teste observável). A suíte completa segue sem validação CI.
- A mudança de interface está no branch da PR; não há evidência de Preview atualizado para este HEAD.


## Atualização — contrato de sinalização WebRTC (2026-11-08)

Foi criado `src/wukong-signaling.js` com validação estrita das mensagens de sinalização, acompanhada por `tests/wukong-signaling.test.js`.

- Protocolo versionado `nash-wukong-signal-v1`.
- Somente mensagens de descrição WebRTC (`offer/answer`) e candidatos ICE.
- Sessão e papel do remetente vinculados ao contexto esperado; sequência monotônica contra replay.
- Validação de timestamps, expiração, tamanho máximo de 16 KiB, SDP máximo de 12 KiB e candidato máximo de 2 KiB.
- Campos extras, tipos não permitidos, JSON inválido e payloads fora do contrato são rejeitados.

**Limite importante:** isso é apenas o contrato/validador e seus testes. Ainda não existe Durable Object de sinalização, pareamento por código, sala persistente, WebSocket, WebRTC conectado ou transporte de vídeo. Naquele checkpoint, o `wrangler.jsonc` declarava somente `NASH_MEMORY`. Esse estado foi superado pela atualização posterior de registro e proxy descrita ao final deste documento. A classe ainda depende de provisionamento e validação em Preview; os controles continuam bloqueados.


## Atualização — Durable Object de sala de sinalização (2026-11-08)

Implementado em `src/wukong-signaling-room.js`, com cobertura em `tests/wukong-signaling-room.test.js`.

- Inicialização de sala efêmera com UUID, token do navegador, código secreto de pareamento e expiração máxima de 30 minutos.
- Código de pareamento de uso único; cinco tentativas inválidas bloqueiam novas tentativas.
- O código e os tokens são armazenados como hashes SHA-256, não em texto puro.
- O token do navegador e o token do Companion definem papéis distintos.
- Mensagens são validadas pelo contrato de sinalização, com sequência crescente por remetente, fila limitada, descarte por expiração e entrega apenas ao outro par.
- Atualizações críticas de pareamento, sequência e fila usam transações do armazenamento do Durable Object.
- O navegador é o único papel autorizado a encerrar a sala.

**Ainda não conectado ao Worker:** não foi alterado `wrangler.jsonc`, não foi criada binding/export/migration, e nenhuma rota pública chama essa classe. Isso é intencional: o arquivo atual não registra histórico de migrations para o Durable Object existente `NASH_MEMORY`; introduzir uma migration sem confirmar o estado Cloudflare poderia quebrar o deploy. A classe e os testes estão no branch, mas não são um serviço ativo.

**Transporte atual:** a sala usa endpoints autenticados de envio/consulta (`/send` e `/poll`) como etapa de sinalização; não é streaming WebRTC, não transporta vídeo e não envia comandos ao jogo. A próxima etapa é verificar o histórico de migrations/namespace e, só então, ligar a classe ao Worker com uma migration compatível.


### Segurança e expiração — complemento

A sala agenda um Durable Object alarm para o vencimento e apaga o armazenamento efêmero ao expirar. O encerramento pelo navegador também limpa a fila e cancela o alarm. Os testes de sala incluem o caminho de limpeza automática.


## Atualização — registro e proxy da sala no Worker (2026-11-08)

A classe `WukongSignalingRoom` foi registrada como Durable Object SQLite em `wrangler.jsonc`, com binding `NASH_WUKONG_SIGNALING` tanto na configuração principal quanto em Preview. A declaração existente de `NashMemory` foi preservada sem alteração.

O Worker agora exporta a classe e encaminha os endpoints abaixo para uma sala determinística por UUID:
- `/api/wukong/signaling/:sessionId/initialize`
- `/api/wukong/signaling/:sessionId/pair`
- `/api/wukong/signaling/:sessionId/status`
- `/api/wukong/signaling/:sessionId/send`
- `/api/wukong/signaling/:sessionId/poll`
- `/api/wukong/signaling/:sessionId/close`

A inicialização exige sessão NASH válida, POST, mesma origem e correspondência entre o UUID da rota e o UUID do corpo. Os demais endpoints continuam sujeitos aos tokens de papel e às regras de pareamento da sala. Se o binding não estiver provisionado, o Worker responde 503 e não simula conexão.

Foi adicionado `tests/wukong-worker-config.test.js` para conferir exportação, binding em Preview/produção, preservação de `NASH_MEMORY` e os controles de autenticação/roteamento.

**Estado de validação:** código e configuração registrados na branch; ainda sem evidência de deploy Preview, provisionamento real do namespace, execução dos novos testes ou pareamento entre dispositivos. Nenhum deploy de produção ou merge foi realizado.


## Atualização — integração local de pareamento e relay (2026-11-08)

O Companion agora recebe `POST /pair` com UUID e código de uso único, gera o token de papel Companion localmente e o mantém apenas em memória. O token não é devolvido ao navegador nem persistido. A origem do navegador e a origem HTTPS do Worker são configuradas separadamente.

Foram adicionados:
- `GET /session`: estado resumido do pareamento, sem segredos.
- `GET /messages`: polling da fila de sinalização como papel Companion.
- `POST /signal`: envio de mensagens como papel Companion.
- A interface NASH cria a sala com autenticação de sessão e tenta parear o Companion local no mesmo dispositivo.
- Após parear, a interface executa um teste de ida e volta com candidatos ICE fictícios, confirmando a fila e autenticação de ambos os papéis.

**Limites:** este checkpoint cobre somente sinalização via polling para teste no mesmo dispositivo. Não há WebRTC PeerConnection, SDP, ICE gathering real, streaming, captura de tela, input de jogo nem transporte celular-PC. O botão não habilita controles. O teste depende de Preview com o Durable Object provisionado e Companion executando no mesmo PC.
