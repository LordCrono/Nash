# Wukong Game Manager — decisão de arquitetura Sunshine + Moonlight

Status: decisão técnica para a PR #116. Esta especificação substitui WebRTC próprio como caminho principal de streaming; não declara integração executável concluída.

## Decisão

Usar **Sunshine** como host de streaming no PC autorizado que executa Black Myth: Wukong e **Moonlight** como cliente nativo nos dispositivos de jogo. O NASH será o gerenciador/orquestrador da experiência (instruções, pré-verificações, checklist de segurança e estado declarado pelo usuário), não um substituto do protocolo de streaming.

Fontes oficiais consultadas em 2026-11-08:
- Sunshine descreve-se como host self-hosted para Moonlight, com codificação de hardware AMD/Intel/NVIDIA e opção de codificação por software: https://docs.lizardbyte.dev/projects/sunshine/latest/index.html
- A documentação Moonlight lista clientes oficiais para Android, iOS e PC e explica que não existe cliente Moonlight puramente web; o protocolo depende de sockets TCP/UDP não disponíveis a páginas web comuns: https://github.com/moonlight-stream/moonlight-docs/wiki/Frequently-Asked-Questions
- Guia Moonlight de configuração descreve requisitos do host e a configuração do Sunshine: https://github.com/moonlight-stream/moonlight-docs/wiki/Setup-Guide

## Consequência importante para a UX

- O jogo é renderizado no PC host; o telefone/notebook recebe o stream e envia controles através do Moonlight.
- Android, iPhone e PC usam o aplicativo Moonlight nativo correspondente. Não prometer jogar dentro de uma aba do NASH/PWA: não há cliente Moonlight web oficial.
- O usuário faz o pareamento do cliente Moonlight com o host Sunshine pelo mecanismo suportado pelo próprio projeto.
- O NASH pode abrir/mostrar instruções e acompanhar um checklist, mas não deve capturar credenciais Sunshine, armazenar PINs, contornar o pareamento ou retransmitir vídeo pelo Worker.
- Não presumir que o botão de controle HTML do NASH consegue controlar uma sessão Moonlight externa. A entrada de jogo é responsabilidade do Moonlight e do sistema operacional.
- A conexão remota pela internet depende de rede/roteamento compatível e configuração segura. Não instruir exposição indiscriminada da interface administrativa Sunshine nem port-forwarding sem avaliação.

## Limites e requisitos do host

- É obrigatório haver um PC físico ou VM gamer autorizada com GPU/CPU, sistema operacional e cópia legítima do jogo compatíveis.
- Sunshine é software gratuito, mas não fornece hardware, energia, banda de internet ou GPU gratuita.
- O PC precisa permanecer ligado durante a sessão. A disponibilidade não é ilimitada se o host desligar, hibernar ou perder rede.
- A codificação por hardware depende da GPU/driver. Codificação por software pode existir, mas não torna hardware fraco capaz de renderizar Wukong.
- Google Colab, Workers e telefones não devem ser tratados como substitutos automáticos de um PC gamer Windows persistente.

## Escopo de implementação no NASH

### Fase A — gerenciador sem acesso privilegiado
1. Criar seção Game Manager com explicação explícita host/cliente.
2. Checklist local do host: Windows suportado, Sunshine instalado, jogo instalado e iniciado localmente, rede e Moonlight disponível no dispositivo cliente.
3. Exibir links oficiais de instalação/documentação e instruções por plataforma.
4. Permitir ao usuário marcar verificações como concluídas; rotular como autodeclaradas, não como telemetria verificada.
5. Estados honestos: host_not_configured, host_ready_user_confirmed, client_not_paired, playing_via_moonlight_user_confirmed, disconnected.
6. Manter controles internos do NASH desabilitados; o usuário controla o jogo pelo Moonlight.

### Fase B — descoberta local opcional
1. Avaliar se existe API local/documentada e estável do Sunshine que permita health-check sem credenciais administrativas no browser.
2. Se não houver mecanismo seguro e suportado, manter descoberta manual.
3. Nunca expor a Web UI do Sunshine à internet nem encaminhar suas credenciais pelo Worker.
4. Não instalar, iniciar, encerrar ou alterar configurações do Sunshine sem consentimento explícito do usuário no PC.

### Fase C — teste real
1. Obter acesso autorizado a um PC host com hardware compatível e jogo instalado.
2. Validar Sunshine localmente no host.
3. Parear Moonlight em Android e PC; validar iPhone separadamente.
4. Medir latência, estabilidade, resolução e comportamento do controle.
5. Documentar limites observados por rede/dispositivo.
6. Só marcar capacidade como concluída após evidência reproduzível, não apenas teste unitário ou checklist.

## Tratamento do trabalho WebRTC existente

O Worker/DO de sinalização e o Companion de pareamento customizado não devem ser ampliados para duplicar o stream de vídeo ou os controles já fornecidos pelo Sunshine/Moonlight. Preservar o código e os commits existentes nesta PR como checkpoint, mas classificar essa trilha como experimental/alternativa até comparação técnica. Não remover nem migrar esses componentes neste documento.

## Critérios de aceite do Game Manager

- [ ] A interface explica claramente que é necessário um PC host gamer; o NASH não gera GPU gratuita.
- [ ] Links oficiais para Sunshine e Moonlight por plataforma estão disponíveis.
- [ ] A PWA não promete stream Moonlight dentro do navegador.
- [ ] O usuário consegue seguir o checklist sem fornecer senha, PIN ou token Sunshine ao NASH.
- [ ] O NASH não expõe a interface administrativa Sunshine nem cria encaminhamento público.
- [ ] Estado marcado pelo usuário é identificado como autodeclarado.
- [ ] Não existe alegação de que Wukong está jogável até o teste físico em host autorizado.
- [ ] Android, iOS e PC são validados separadamente antes de declarar suporte multiplataforma.

## Situação atual

Ainda não há PC gamer host confirmado. Portanto, não há como provar jogabilidade real ou sessão ilimitada hoje. A rota Sunshine/Moonlight elimina a necessidade de o NASH inventar um protocolo de streaming, mas não resolve a falta de hardware. O próximo bloqueio material é obter acesso autorizado a um PC compatível.