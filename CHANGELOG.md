# CHANGELOG — NASH

Todas as mudanças notáveis do app instalável (PWA) são registradas aqui.
Formato: [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/) + [SemVer](https://semver.org/lang/pt-BR/).
Uma versão só existe quando há tag (`vX.Y.Z`) + GitHub Release + entrada neste arquivo.

## [2.0.1] — 2026-12-11

Correções da Central de Atualizações e do service worker (revisão da Fase 2), sem mudança de funcionalidade para o usuário além de a atualização ficar confiável.

### Corrigido
- Versão mista (HTML novo com JS/CSS antigos): a navegação passa a servir o shell da versão instalada (cache-first coerente); a versão nova só entra pelo ciclo do service worker com consentimento.
- Corrida no ATUALIZAR NASH: o app aguarda o service worker novo ficar em "waiting" antes de ativar; sem SW pronto, avisa e permite tentar de novo em vez de recarregar às cegas e perder o banner.
- Confirmação honesta: sem resposta do service worker, a Central não afirma "Atualizado" — mostra erro com botão de tentar de novo e mantém o alvo para confirmar na próxima abertura.
- "Deixar para depois" dispensa o banner só na sessão (volta na próxima abertura), como prometido; dispensas permanentes gravadas pela 2.0.0 são limpas.
- O `activate` apaga só caches `nash-*` (a origem do GitHub Pages é compartilhada com outros projetos).
- Shell crítico incompleto não instala: se um arquivo essencial falhar, o service worker novo não assume e a versão anterior íntegra continua no controle.
- Manifesto de versões inválido vira erro de verificação, não "você está na versão mais recente".
- Botão "Tentar de novo", re-verificação ao abrir a Central e ao retomar o app (visibilitychange), foco/Esc no diálogo, barra de progresso acessível.
- Instruções exatas de instalação no iPhone em `INSTALACAO-IPHONE.md`.

### Notas
- Tag/Release `v2.0.1` só depois do merge autorizado desta correção (merge = deploy no GitHub Pages).

## [2.0.0] — 2026-12-10

Primeira versão instalável no iPhone (Fase 2 — Opção A, PWA-first/iOS-first).

### Adicionado
- Central de Atualizações v1: mostra a versão instalada e a mais recente, notas da versão, botão ATUALIZAR NASH e "deixar para depois".
- Detecção de nova versão: o app verifica `updates.json` na abertura e avisa por banner quando há versão nova compatível.
- `updates.json` na raiz do repo (servido pelo GitHub Pages): fonte única de verdade das versões, canal `stable`.
- Service worker com atualização controlada: o SW novo só ativa com consentimento do usuário (mensagem `SKIP_WAITING` após o toque em ATUALIZAR NASH); o cache da versão anterior é mantido durante a transição e só é apagado depois da confirmação.
- Navegação network-first com fallback offline no service worker (adaptado da consolidação): o app abre a versão nova quando há rede e continua abrindo offline quando não há.
- `apple-touch-icon.png` 180×180 (canônico do iOS, cherry-pick da consolidação).
- Splash screens iOS (`apple-touch-startup-image`) para iPhone 13 Mini e demais tamanhos.
- Campo `id` no `manifest.json`.
- Versionamento SemVer a partir de 2.0.0 (tags + Releases + este CHANGELOG); `VERSION` com a versão vigente.

### Corrigido
- Usuário não fica mais preso numa versão antiga por cache: a versão passa a ser derivada de `updates.json` (não mais `SHELL_VERSION` manual) e o app avisa quando há versão nova. O caso que já aconteceu (página nova carregou com o `App.js` antigo, sem o botão "Testar conexão") não se repete sem aviso.
- Ícone do iPhone passa a ser o 180×180 canônico (antes apontava para o 192×192).

### Notas
- A interface passa a exibir "NASH CORE · VERSÃO 2.0.0" (antes "VERSÃO 0.1").
- Push (Web Push + VAPID) e Central v2 ficam para a Fase 3. A validação no iPhone real do dono é a Fase 4.
- Tag e Release `v2.0.0` criadas em 2026-12-11 sobre o merge da PR #245: https://github.com/LordCrono/Nash/releases/tag/v2.0.0
