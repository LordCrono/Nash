# NASH Gameverse — Guia de configuração (Black Myth: Wukong)

> **Leia primeiro: sem host, não há transmissão.** O NASH Gameverse é o
> player e o controle. O jogo roda numa máquina hospedeira **sua** — um PC
> Windows com a sua cópia legítima de Black Myth: Wukong. Hoje você não tem
> um PC desses (só o iPhone 13 Mini), então o módulo fica no estado honesto
> **"Nenhum host configurado"** e o botão JOGAR fica desabilitado. Este guia
> explica os dois caminhos reais — que são **sistemas diferentes** — e o que
> ainda não existe.

## O que o jogo exige (requisitos mínimos oficiais)

| Requisito | Mínimo |
|---|---|
| Sistema | Windows 10 64-bit (não há versão para Mac; Steam Deck sem suporte oficial) |
| CPU | Intel Core i5-8400 / AMD Ryzen 5 1600 |
| RAM | 16 GB |
| GPU | NVIDIA GTX 1060 6GB / AMD RX 580 8GB |
| API | DirectX 11 |
| Armazenamento | 130 GB livres |
| Licença | Cópia legítima em Steam, Epic Games Store ou WeGame (o jogo é pago; não existe cópia gratuita legal) |

## Pergunta aberta (Q1): onde está a sua cópia?

Sem resposta, não há sessão real. As possibilidades são:

- **(a)** Só a licença na conta Steam, sem nenhum PC instalado — falta o hardware inteiro.
- **(b)** Instalada em algum PC Windows (de quem? onde? com que GPU? ligado? acessível remotamente?).
- **(c)** Ainda não comprada.

Enquanto a Q1 não tiver resposta, o Gameverse fica corretamente no estado
"biblioteca + controles + testes, aguardando host". Isso é um estado honesto,
não um fracasso escondido.

## Por que nenhuma opção gratuita serve como host

- **Oracle Cloud Always Free:** VMs sem GPU. Sem GPU, sem Windows gamer, sem como rodar o jogo.
- **GitHub Codespaces:** containers Linux, sem GPU, sem Windows, sem Steam, efêmeros.
- **Kaggle T4 / Google Colab T4:** containers Linux para ComfyUI. A T4 é GPU de datacenter **sem saída de vídeo**; não há Windows, cliente Steam, instalação de 130 GB nem host persistente.
- **Aluguel de GPU cloud Windows:** existe, mas é pago por hora — fora de escopo pela regra do usuário (nada pago).

## Caminho A — Jogar no navegador (Safari/Chrome, dentro do app NASH)

**Estado: NÃO É POSSÍVEL HOJE.** Este é o caminho do módulo
`public/nash-wukong.js` + `public/nash-wukong-connection.js` (WebRTC:
DataChannel para entradas, MediaStream para vídeo/áudio). Para funcionar,
falta uma peça que **ainda não existe**:

> **Um agente host WebRTC no PC Windows** — um programa no host que captura
> a tela (DXGI), codifica o vídeo e fala WebRTC com o navegador, atendendo
> a sinalização do Worker (`POST /signal` com `{type, sdp/ice}` e Bearer
> `GAMEVERSE_HOST_TOKEN`).

Sem esse agente, o Worker responde `503` com o motivo verdadeiro e o player
mostra "Nenhum host configurado". **O Sunshine NÃO habilita este caminho:**
o Sunshine fala o protocolo GameStream com os apps Moonlight — a interface
web dele não entrega um stream WebRTC jogável no navegador. Não confunda os
dois caminhos.

### Quando o agente existir (checklist futuro)

1. Instale o agente WebRTC no PC Windows e anote a URL pública dele
   (ex.: `https://<HOST_URL>`) e o token que ele aceitar.
2. Configure os segredos no Worker (ver "Segredos do Worker" abaixo):
   `GAMEVERSE_HOST_URL` e `GAMEVERSE_HOST_TOKEN`.
3. Abra o Gameverse, selecione Wukong e toque em **Jogar**. O navegador
   negocia WebRTC com o host via `/api/gameverse/signal` — o token nunca
   aparece no navegador.
4. Latência e FPS no overlay são **medidos** (RTT do DataChannel e
   timestamps reais de frames). Antes do primeiro frame, o overlay mostra
   "—". Se o número não foi medido, ele não existe.

## Caminho B — Sunshine + Moonlight (apps nativos, funciona com PC)

**Estado: FUNCIONA, desde que exista o PC.** Gratuito e open-source, mas
joga-se **no app Moonlight** (iPhone, Android, PC, TV), **não no Safari**.

1. No PC Windows com GPU (mínimo do jogo acima), instale o
   [Sunshine](https://github.com/LizardByte/Sunshine) e o Steam com
   Black Myth: Wukong instalado.
2. No PC, abra o Sunshine e anote o PIN de pareamento.
3. No iPhone/Android, instale o app **Moonlight** (grátis) e pareie com o PC
   usando o PIN (na mesma rede local; fora de casa, use port-forward ou uma
   VPN mesh como Tailscale/WireGuard — quem configura é você).
4. No Moonlight, abra o Wukong e jogue. Latência baixa, sem fila, sem
   assinatura.

O NASH **não opera** o Sunshine nem o Moonlight: eles são software externo.
O módulo Gameverse apenas documenta este caminho — não o apresenta como
"jogar no navegador".

## Caminho C — Steam Link (app gratuito da Valve)

App gratuito (iPhone, iPad, Android, TVs, PC). O host precisa do Steam
rodando num PC com o jogo. Jogar é no app Steam Link, não no navegador.

## Caminho D — GeForce NOW Free (serviço externo, sem PC)

A **única opção que funciona hoje com zero hardware** — mas não é o NASH
rodando o jogo: é a NVIDIA alugando o computador. Tier gratuito permanente,
sem cartão: sessões de **~1 hora**, anúncios antes da sessão, fila de espera
(típica > 2 min, picos de 20+ min), até **1080p/60fps**. Transmite jogos que
você já possui em lojas vinculadas (Steam, Epic etc.).

- O NASH pode, no máximo, **abrir o link** do serviço — não operá-lo nem
  apresentá-lo como Gameverse.
- **Não prometido:** ainda não foi verificado se Black Myth: Wukong está no
  catálogo suportado do GeForce NOW. Verifique no site da NVIDIA antes de
  contar com este caminho.
- Tiers pagos (Performance, Ultimate) são escolha sua, nunca assumidos.

## Por que não o Parsec no iPhone

O Parsec Personal é grátis para uso pessoal e tem cliente web para Chromium
(Chrome) — mas **não funciona em iOS/iPadOS** (Safari incluído) e o iPhone
não é suportado. Não é o caminho para jogar no iPhone; no Android/PC via
Chrome, é uma alternativa externa válida (com o PC host).

## Segredos do Worker (só para o Caminho A, quando o agente existir)

O Worker guarda o token do host como segredo; o navegador nunca o vê.
Configure via o workflow de preview (`nash-preview.yml`), que lê os segredos
do repositório:

| Segredo | Valor |
|---|---|
| `GAMEVERSE_HOST_URL` | Origem do gateway WebRTC do host, ex.: `https://<HOST_URL>` (sem caminho, sem token na URL) |
| `GAMEVERSE_HOST_TOKEN` | Token Bearer aceito pelo gateway do host |

Regras de rede do Worker (`src/network.js`):

- Host público: a origem precisa estar na allowlist
  `NASH_NETWORK_ALLOWED_HOSTS` (variável do Worker).
- Host privado (LAN, ex.: `192.168.x.x`): precisa de
  `NASH_PRIVATE_NETWORK_ALLOWED_HOSTS` + binding
  (`NASH_PRIVATE_SERVICE` / `NASH_PRIVATE_NETWORK`). Hoje
  `src/compute.js` rejeita hosts privados como endpoint de computação —
  o host de jogo passa pela rota de sinalização, não pelo compute.

**Nunca** coloque URL ou token do host em `public/*.js`, em `localStorage`
ou em mensagens. Sem host configurado, a API responde:

```json
{
  "game": "black-myth-wukong",
  "configured": false,
  "hostConfigured": false,
  "sessionActive": false,
  "reason": "Nenhum host WebRTC configurado para o Gameverse. Conecte um PC hospedeiro seguindo o guia em GAMEVERSE-SETUP.md — sem host, não há transmissão."
}
```

## Controles (o que funciona onde)

- **Toque (iPhone/Android):** analógico virtual + botões de ação na tela —
  ativados automaticamente em dispositivos touch.
- **Teclado (PC):** WASD/setas + espaço capturados quando o player tem foco.
- **Gamepad físico:** via Gamepad API onde o navegador expõe (Chrome no
  Android/PC). **O Safari do iOS não expõe a Gamepad API** — no iPhone, o
  caminho é o toque ou um app nativo; o player mostra isso honestamente.

## Resumo honesto

| Caminho | Precisa de | Joga onde | Estado hoje |
|---|---|---|---|
| A — WebRTC no navegador | PC Windows + agente host WebRTC (não existe) | Safari/Chrome, dentro do NASH | **Não executável** |
| B — Sunshine + Moonlight | PC Windows com GPU + jogo | App Moonlight | Funciona com PC |
| C — Steam Link | PC com Steam + jogo | App Steam Link | Funciona com PC |
| D — GeForce NOW Free | Conta + jogo no catálogo (a verificar) | Navegador/app da NVIDIA | Externo, sem PC |
