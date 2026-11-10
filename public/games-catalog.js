const games = [
  {
    id: "street-session",
    title: "Street Session",
    kind: "game",
    genre: "Skate · Arcade",
    developer: "NASH Game Lab",
    status: "experimental",
    statusLabel: "TESTES LOCAIS · E2E PENDENTE",
    access: "internal",
    url: "/arcade.html",
    summary: "Arcade original de skate integrado ao NASH. Motor e harness local testados; a experiência ainda não passou por validação E2E em Preview, navegador e dispositivo físico.",
    requirements: "Antes de marcar como jogável, validar teclado, toque, gamepad, fullscreen e saves após reload em browser real. Recorde e checkpoint ficam neste aparelho; sem sincronização em nuvem.",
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
    status: "Curadoria NASH · 2 jogos",
    gameCount: 2,
    gameNames: ["Street Session", "GeneralsX Web · Zero Hour"],
    description: "Coleção inicial do NASH: um jogo original jogável e um port comunitário experimental que exige arquivos próprios. Não inclui arquivos comerciais.",
    access: "Coleção NASH",
    url: ""
  },
  {
    id: "opengames-browser-pack",
    title: "OpenGames Browser Pack · 6 jogos",
    developer: "OpenGames · projeto open source",
    status: "Gratuito · código, arte e sons MIT",
    gameCount: 6,
    gameNames: ["Labyrinth", "Snake", "Memory", "Whac-A-Mole", "Flap", "Blocks"],
    description: "Seis jogos pequenos, gratuitos e sem conta. O autor declara código, desenhos e sons sob MIT. O NASH mantém o link para a fonte original; não copia nem hospeda os arquivos nesta fase.",
    access: "Abrir catálogo oficial",
    url: "https://opengames-dev.github.io/"
  },
  {
    id: "retro-homebrew",
    title: "Retro Homebrew · 561 jogos de navegador",
    developer: "FredyGames · catálogo independente",
    status: "Catálogo externo · licença por título",
    gameCount: 561,
    gameNames: [],
    description: "Catálogo de 561 jogos HTML5, JavaScript e WebGL. O site informa que os jogos são publicados sob licenças livres; confirme a licença e os direitos de cada título antes de incorporar qualquer jogo ao NASH.",
    access: "Explorar catálogo externo",
    url: "https://fredygames.com/pt-br/platforms/browser/"
  },
  {
    id: "chiarly6-html5-bundle",
    title: "7 HTML5 Games · Full Source Code Bundle",
    developer: "Chiarly6 · itch.io",
    status: "Pack externo pago · licença limitada a um projeto",
    gameCount: 7,
    gameNames: ["Star Forge", "Neon Dash", "Sky Stack", "Color Sort", "Swarm Survivor", "Putt Party", "Trap Step Classic"],
    description: "Sete jogos completos em JavaScript + Canvas 2D. A licença permite usar cada jogo em um projeto próprio, gratuito ou comercial, mas proíbe revender ou compartilhar o código-fonte. O NASH mantém apenas o link externo.",
    access: "Ver pack do criador",
    url: "https://chiarly6.itch.io/html5-games-source-code-bundle"
  },
  {
    id: "neon-arcade-mega-pack-14",
    title: "Neon Arcade Mega Pack · 14 jogos",
    developer: "cjlucky2026 · itch.io",
    status: "Pack externo pago · download offline",
    gameCount: 14,
    gameNames: ["Neon Breaker", "Zombie Gunner", "Warzone Ops: 3D Tactical Battle", "Slingshot Siege", "Merge Watermelon", "Journey to the West: Adventure Island", "Pixel Pal", "Rift Kings", "Cute Pet Paradise", "Star Drift", "Sushi Slash", "Crystal Siege: Neon Tower Defense", "Neon Pinball", "Vine Rush: Jungle Run"],
    description: "Quatorze jogos completos em um bundle para download offline. O autor também informa que os jogos podem ser jogados gratuitamente no próprio site. O NASH não baixa, copia nem hospeda o ZIP.",
    access: "Ver pack do criador",
    url: "https://cjlucky2026.itch.io/neon-arcade-mega-pack-14-browser-games"
  },
  {
    id: "complete-collection-12",
    title: "Complete Collection · 12 jogos",
    developer: "cyberlab · itch.io",
    status: "Pack externo pago · sem licença de incorporação confirmada",
    gameCount: 12,
    gameNames: ["Sector-9", "Nexus Defense", "Hush", "Descent", "Night Shift", "Route 9", "Foglight", "Static", "Chess", "Solitaire", "3D Checkers", "Breaker"],
    description: "Doze jogos anunciados para execução offline no navegador. A página é comercial e não confirma direitos de redistribuição ou incorporação por terceiros; o NASH mantém somente o link externo.",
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
  const count = Number.isSafeInteger(pack.gameCount) && pack.gameCount >= 0 ? pack.gameCount : pack.gameNames.length;
  if (pack.gameNames.length) {
    const details = create("details", "game-catalog-pack-details");
    const summaryText = pack.sampleOnly
      ? "Ver amostra de " + pack.gameNames.length + " de " + count + " jogos"
      : "Ver os " + count + " jogos do pack";
    details.append(create("summary", "", summaryText));
    const list = create("ul", "game-catalog-pack-list");
    pack.gameNames.forEach(name => list.append(create("li", "", name)));
    details.append(list);
    card.append(details);
  } else if (count > 0) {
    card.append(create("p", "game-catalog-pack-count", count + " títulos no catálogo externo; a lista completa está no site do autor."));
  }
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
