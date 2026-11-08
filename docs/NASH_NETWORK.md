# NASH NETWORK — Capacidade #82

## Objetivo
Um toque ativa o modo de conectividade inteligente. O NASH observa a conectividade que o sistema operacional já fornece, verifica se a própria aplicação está alcançável e sinaliza se pode prosseguir.

## Implementação inicial
- Botão na tela inicial com estados acessíveis e feedback visual.
- Detecção de online/offline via eventos do navegador.
- Verificação periódica (30 s) do endpoint da própria aplicação usando `HEAD`, sem cache e com timeout.
- Estados: desativado, verificando, pronto, offline e conexão degradada.
- Módulo isolado em `nash-network.js`, com testes automatizados em `tests/nash-network.test.js`.

## Limites importantes
Uma PWA no iOS não pode ativar o rádio Wi-Fi, listar redes próximas, ler senhas nem trocar de rede de forma autônoma. O botão usa a conexão já escolhida pelo iOS (Wi-Fi ou rede móvel). Ele não acessa tráfego de outros aplicativos ou redes de terceiros.

## O que ainda não faz
Este protótipo não escolhe nem chama provedores de IA, não despacha missões e não retoma trabalhos. A interface principal atualmente é um scaffold local e declara que a IA ainda não está conectada. A próxima integração depende de um backend/CORE real e de endpoints de saúde dos provedores autorizados.

## Próximas etapas
1. Integrar estado de rede ao NASH CORE e RESOURCE MANAGER.
2. Implementar health checks server-side dos provedores configurados, sem expor chaves.
3. Selecionar fallback respeitando custo, quotas, privacidade e permissões.
4. Conectar o evento de reconexão à fila de missões persistente com idempotência e checkpoints.
5. Validar em Preview no iPhone, incluindo modo avião, troca Wi-Fi/rede móvel, timeout e recuperação.
