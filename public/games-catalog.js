const games = [
  {
    id: "street-session",
    title: "Street Session",
    kind: "game",
    genre: "Skate · Arcade",
    developer: "NASH Game Lab",
    status: "playable",
    statusLabel: "JOGÁVEL NO NASH",
    access: "internal",
    url: "/arcade.html",
    summary: "Arcade original de skate, com teclado e toque, pausa e checkpoint salvo no navegador.",
    requirements: "Abre diretamente no NASH. O recorde e o checkpoint ficam neste aparelho.",
    tags: ["skate", "arcade", "original", "mobile", "offline"]
  },
  {
    id: "generalsx-web",
    title: "GeneralsX Web · Zero Hour",
    kind: "game",
    genre: "Estratégia · RTS",
    developer: "GeneralsX contributors / comunidade GeneralsXWeb",
    status: "experimental",
    statusLabel: "PORT WEB EXPERIMENTAL",
    access: "embedded",
    url: "https://generals.wasm.ltd/",
    summary: "Port comunitário em WebAssembly + WebGPU. A tela inicial foi validada dentro do quadro do NASH; a partida completa ainda não foi testada.",
    requirements: "Exige arquivos de uma cópia legítima de Command & Conquer: Generals / Zero Hour. Os arquivos do jogo não vêm incluídos nem são enviados ao NASH.",
    tags: ["indie", "comunidade", "wasm", "webgpu", "strategy", "zero hour"]
  },
  {
    id: "gta-v",
    title: "Grand Theft Auto V",
    kind: "game",
    genre: "Ação · Mundo aberto",
    developer: "Rockstar Games",
    status: "cloud",
    statusLabel: "CLOUD GAMING",
    access: "bridge",
    url: "/game-bridge.html#gta-title",
    summary: "Acesso por streaming através do Boosteroid. O NASH abre o serviço oficial; não executa nem hospeda o jogo.",
    requirements: "Assinatura Boosteroid e cópia de PC compatível vinculada à loja suportada.",
    tags: ["gta", "ação", "streaming", "cloud", "rockstar"]
  },
  {
    id: "skate-3",
    title: "Skate 3",
    kind: "game",
    genre: "Skate · Esporte",
    developer: "Electronic Arts",
    status: "cloud",
    statusLabel: "CLOUD GAMING",
    access: "bridge",
    url: "/game-bridge.html#skate-title",
    summary: "Acesso pelo Xbox Cloud Gaming. O Xbox bloqueia iframe, então o jogo abre em página própria do serviço.",
    requirements: "Xbox Game Pass Ultimate e compra/licença de Skate 3 na conta Xbox, conforme disponibilidade regional.",
    tags: ["skate", "esporte", "xbox", "cloud", "ea"]
  },
  {
    id: "black-myth-wukong",
    title: "Black Myth: Wukong",
    kind: "game",
    genre: "Ação · Aventura",
    developer: "Game Science",
    status: "planned",
    statusLabel: "ALVO PRIORITÁRIO · RUNTIME PENDENTE",
    access: "planned",
    url: "",
    summary: "Mantido como alvo prioritário da arquitetura de navegador/controle do NASH. Ainda não existe uma sessão de jogo conectada.",
    requirements: "Precisa de uma fonte de execução autorizada ou de um runtime compatível. O painel de controle, sozinho, não executa o jogo.",
    tags: ["wukong", "ação", "aventura", "runtime", "prioridade"]
  }
];

const packs = [
  {
    id: "nash-browser-pack-01",
    title: "NASH Browser Pack 01",
    developer: "NASH Game Lab · curadoria",
    status: "Coleção inicial",
    gameNames: ["Street Session", "GeneralsX Web · Zero Hour"],
    description: "Primeira coleção de jogos de navegador: um título original pronto para jogar e um port comunitário experimental que requer arquivos próprios.",
    access: "Coleção NASH",
    url: ""
  },
  {
    id: "arcade-starter-kit",
    title: "Arcade Starter Kit · 3 HTML5 Games",
    developer: "NullKornett · itch.io",
    status: "Pack externo · licença a adquirir",
    gameNames: ["Dash Runner", "Neon Arena", "Brick Storm"],
    description: "Três demos jogáveis no navegador. O kit-fonte é vendido separadamente; a página informa código MIT e sons royalty-free. A licença permite usar o código, mas proíbe revender ou redistribuir o kit como está.",
    access: "Abrir página do criador",
    url: "https://nullkornett.itch.io/arcade-starter-kit"
  },
  {
    id: "complete-collection-12",
    title: "Complete Collection · 12 Games",
    developer: "cyberlab · itch.io",
    status: "Pack externo pago · não integrado",
    gameNames: ["Sector-9", "Nexus Defense", "Hush", "Descent", "Night Shift", "Route 9", "Foglight", "Static", "Chess", "Solitaire", "3D Checkers", "Breaker"],
    description: "Coleção comercial anunciada com 12 jogos independentes, executáveis offline em uma aba do navegador. É um download externo; os direitos de hospedagem e incorporação precisam ser confirmados antes de integrar ao NASH.",
    access: "Ver coleção externa",
    url: "https://cyberlab.itch.io/complete-collection"
  }
];

const gameGrid = document.getElementById("catalog-game-grid");
const packGrid = document.getElementById("catalog-pack-grid");
const gamesSection = document.getElementById("catalog-games-section");
const packsSection = document.getElementById("catalog-packs-section");
const searchInput = document.getElementById("catalog-search");
const statusLine = document.getElementById("catalog-status");
const visibleGames = document.getElementById("catalog-visible-games");
const visiblePacks = document.getElementById("catalog-visible-packs");
const player = document.getElementById("catalog-player");
const playerFrame = document.getElementById("catalog-game-frame");
const playerStatus = document.getElementById("catalog-player-status");
let activeFilter = "all";

const create = (tag, className, text) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
};

function createGameCard(game) {
  const card = create("article", "game-catalog-card");
  card.dataset.status = game.status;
  const top = create("div", "game-catalog-card-top");
  top.append(create("span", "game-catalog-status-pill status-" + game.status, game.statusLabel));
  top.append(create("span", "game-catalog-genre", game.genre));
  card.append(top);
  card.append(create("h3", "game-catalog-card-title", game.title));
  card.append(create("p", "game-catalog-developer", game.developer));
  card.append(create("p", "game-catalog-card-summary", game.summary));
  card.append(create("p", "game-catalog-requirements", game.requirements));
  const tags = create("div", "game-catalog-tags");
  game.tags.slice(0, 4).forEach(tag => tags.append(create("span", "", tag)));
  card.append(tags);

  const actions = create("div", "game-catalog-actions");
  if (game.access === "internal" || game.access === "bridge") {
    const link = create("a", "game-catalog-primary", game.access === "internal" ? "Jogar no NASH" : "Abrir Game Bridge");
    link.href = game.url;
    actions.append(link);
  } else if (game.access === "embedded") {
    const button = create("button", "game-catalog-primary", "Abrir no NASH");
    button.type = "button";
    button.dataset.catalogLaunch = game.id;
    actions.append(button);
    const external = create("a", "game-catalog-secondary", "Abrir fonte original");
    external.href = game.url;
    external.target = "_blank";
    external.rel = "noopener noreferrer";
    actions.append(external);
  } else {
    const pending = create("span", "game-catalog-pending", "Runtime ainda não conectado");
    actions.append(pending);
  }
  card.append(actions);
  return card;
}

function createPackCard(pack) {
  const card = create("article", "game-catalog-card game-catalog-pack-card");
  card.append(create("span", "game-catalog-status-pill status-pack", pack.status));
  card.append(create("h3", "game-catalog-card-title", pack.title));
  card.append(create("p", "game-catalog-developer", pack.developer));
  card.append(create("p", "game-catalog-card-summary", pack.description));
  const details = create("details", "game-catalog-pack-details");
  const summary = create("summary", "", "Ver os " + pack.gameNames.length + " jogos do pack");
  details.append(summary);
  const list = create("ul", "game-catalog-pack-list");
  pack.gameNames.forEach(name => list.append(create("li", "", name)));
  details.append(list);
  card.append(details);
  const actions = create("div", "game-catalog-actions");
  if (pack.url) {
    const link = create("a", "game-catalog-secondary", pack.access);
    link.href = pack.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    actions.append(link);
  } else {
    actions.append(create("span", "game-catalog-pending", pack.access));
  }
  card.append(actions);
  return card;
}

function render() {
  const query = (searchInput?.value || "").trim().toLocaleLowerCase("pt-BR");
  const filteredGames = games.filter(game => {
    const searchable = [game.title, game.genre, game.developer, game.summary, game.requirements, ...game.tags].join(" ").toLocaleLowerCase("pt-BR");
    const matchesQuery = !query || searchable.includes(query);
    const matchesFilter = activeFilter === "all" || activeFilter === "playable" && game.status === "playable" ||
      activeFilter === "cloud" && game.status === "cloud" ||
      activeFilter === "experimental" && ["experimental", "planned"].includes(game.status);
    return matchesQuery && matchesFilter;
  });
  const filteredPacks = packs.filter(pack => {
    const searchable = [pack.title, pack.developer, pack.status, pack.description, ...pack.gameNames].join(" ").toLocaleLowerCase("pt-BR");
    return (activeFilter === "all" || activeFilter === "packs") && (!query || searchable.includes(query));
  });

  gameGrid.replaceChildren(...filteredGames.map(createGameCard));
  packGrid.replaceChildren(...filteredPacks.map(createPackCard));
  gamesSection.hidden = activeFilter === "packs";
  packsSection.hidden = !filteredPacks.length;
  if (activeFilter !== "all" && activeFilter !== "packs") packsSection.hidden = true;
  visibleGames.textContent = filteredGames.length + (filteredGames.length === 1 ? " título" : " títulos");
  visiblePacks.textContent = filteredPacks.length + (filteredPacks.length === 1 ? " pack" : " packs");
  statusLine.textContent = filteredGames.length + " jogos e " + filteredPacks.length + " packs encontrados.";
}

function openGeneralsX() {
  if (!player || !playerFrame || !playerStatus) return;
  const trustedUrl = new URL("https://generals.wasm.ltd/");
  if (trustedUrl.protocol !== "https:" || trustedUrl.hostname !== "generals.wasm.ltd") {
    statusLine.textContent = "O endereço do runtime não passou pela validação.";
    return;
  }
  player.hidden = false;
  playerFrame.src = trustedUrl.href;
  playerStatus.textContent = "Carregando a tela inicial do GeneralsX Web. A partida e os arquivos próprios ainda precisam ser validados.";
  player.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closePlayer() {
  if (playerFrame) playerFrame.src = "about:blank";
  if (player) player.hidden = true;
  if (playerStatus) playerStatus.textContent = "Quadro de jogo fechado.";
}

document.querySelectorAll("[data-catalog-filter]").forEach(button => {
  button.addEventListener("click", () => {
    activeFilter = button.dataset.catalogFilter;
    document.querySelectorAll("[data-catalog-filter]").forEach(item => {
      item.setAttribute("aria-pressed", String(item === button));
    });
    render();
  });
});

searchInput?.addEventListener("input", render);
gameGrid?.addEventListener("click", event => {
  const button = event.target.closest("[data-catalog-launch]");
  if (button?.dataset.catalogLaunch === "generalsx-web") openGeneralsX();
});
document.getElementById("catalog-player-close")?.addEventListener("click", closePlayer);
window.addEventListener("pagehide", closePlayer, { once: true });

document.getElementById("catalog-game-count").textContent = String(games.length);
document.getElementById("catalog-pack-count").textContent = String(packs.length);
render();
