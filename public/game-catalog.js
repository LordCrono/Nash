const GAMES = [
  {
    id: "street-session",
    title: "Street Session",
    description: "Jogo arcade original de skate do NASH. Pule obstáculos, acumule pontos e salve seu checkpoint neste aparelho.",
    genre: "Skate",
    platform: "NASH · navegador",
    pack: "browser",
    launch: "internal",
    url: "/arcade.html",
    source: "NASH Game Lab",
    sourceUrl: "/arcade.html",
    license: "Original NASH",
    badge: "Jogo próprio",
  },
  {
    id: "labyrinth",
    title: "Labyrinth",
    description: "Encontre a saída em labirintos com níveis de dificuldade e controles por toque, teclado ou gamepad.",
    genre: "Puzzle",
    platform: "Web · OpenGames",
    pack: "browser",
    launch: "embed",
    url: "https://opengames-dev.github.io/labyrinth/index.html",
    source: "OpenGames",
    sourceUrl: "https://opengames-dev.github.io/",
    license: "MIT",
    badge: "Open source",
  },
  {
    id: "snake",
    title: "Snake",
    description: "A clássica cobrinha com pontuação, recorde, dificuldade, pausa e controles para celular.",
    genre: "Arcade",
    platform: "Web · OpenGames",
    pack: "browser",
    launch: "embed",
    url: "https://opengames-dev.github.io/snake/index.html",
    source: "OpenGames",
    sourceUrl: "https://opengames-dev.github.io/",
    license: "MIT",
    badge: "Open source",
  },
  {
    id: "memory",
    title: "Memory",
    description: "Encontre os pares de cartas, acompanhe movimentos e tempo e escolha a dificuldade.",
    genre: "Puzzle",
    platform: "Web · OpenGames",
    pack: "browser",
    launch: "embed",
    url: "https://opengames-dev.github.io/memory/index.html",
    source: "OpenGames",
    sourceUrl: "https://opengames-dev.github.io/",
    license: "MIT",
    badge: "Open source",
  },
  {
    id: "whac-a-mole",
    title: "Whac-A-Mole",
    description: "Acerte os alvos antes do tempo acabar. Pode jogar por toque ou teclado.",
    genre: "Arcade",
    platform: "Web · OpenGames",
    pack: "browser",
    launch: "embed",
    url: "https://opengames-dev.github.io/whac-a-mole/index.html",
    source: "OpenGames",
    sourceUrl: "https://opengames-dev.github.io/",
    license: "MIT",
    badge: "Open source",
  },
  {
    id: "flap",
    title: "Flap",
    description: "Controle a subida e a descida, desvie dos obstáculos e tente bater seu recorde.",
    genre: "Arcade",
    platform: "Web · OpenGames",
    pack: "browser",
    launch: "embed",
    url: "https://opengames-dev.github.io/flap/index.html",
    source: "OpenGames",
    sourceUrl: "https://opengames-dev.github.io/",
    license: "MIT",
    badge: "Open source",
  },
  {
    id: "blocks",
    title: "Blocks",
    description: "Encaixe as peças, complete linhas e tente alcançar a maior pontuação.",
    genre: "Puzzle",
    platform: "Web · OpenGames",
    pack: "browser",
    launch: "embed",
    url: "https://opengames-dev.github.io/blocks/index.html",
    source: "OpenGames",
    sourceUrl: "https://opengames-dev.github.io/",
    license: "MIT",
    badge: "Open source",
  },
  {
    id: "gta-v",
    title: "Grand Theft Auto V",
    description: "Acesso por streaming via Boosteroid. Requer assinatura ativa e cópia de PC do jogo em uma loja compatível.",
    genre: "Mundo aberto",
    platform: "PC · cloud",
    pack: "streaming",
    launch: "bridge",
    url: "/game-bridge.html#gta-title",
    source: "Boosteroid",
    sourceUrl: "https://cloud.boosteroid.com/auth/start",
    license: "Licença comercial necessária",
    badge: "Streaming externo",
  },
  {
    id: "skate-3",
    title: "Skate 3",
    description: "Acesso pelo Xbox Cloud Gaming. Requer Game Pass Ultimate e compra/licença do jogo na conta Xbox.",
    genre: "Esportes",
    platform: "Xbox · cloud",
    pack: "streaming",
    launch: "bridge",
    url: "/game-bridge.html#skate-title",
    source: "Xbox Cloud",
    sourceUrl: "https://www.xbox.com/pt-BR/play/games/skate-3/BNKDKQXMXRR2",
    license: "Licença comercial necessária",
    badge: "Streaming externo",
  },
];

const grid = document.getElementById("game-catalog-grid");
const searchInput = document.getElementById("game-catalog-search");
const genreSelect = document.getElementById("game-catalog-genre");
const filterForm = document.getElementById("game-catalog-filters");
const status = document.getElementById("game-catalog-status");
const count = document.getElementById("game-catalog-count");
const empty = document.getElementById("game-catalog-empty");
const clearButton = document.getElementById("game-catalog-clear");
const player = document.getElementById("game-player");
const playerTitle = document.getElementById("game-player-title");
const playerDescription = document.getElementById("game-player-description");
const playerStatus = document.getElementById("game-player-status");
const playerFrame = document.getElementById("game-player-frame");
const playerSource = document.getElementById("game-player-source");
const playerClose = document.getElementById("game-player-close");
let activePack = "all";

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function launchEmbeddedGame(game) {
  if (!player || !playerFrame || !playerTitle || !playerSource) return;
  const url = new URL(game.url);
  if (url.protocol !== "https:" || url.hostname !== "opengames-dev.github.io") {
    if (playerStatus) playerStatus.textContent = "A origem do jogo não passou pela validação de segurança.";
    return;
  }
  playerTitle.textContent = game.title;
  playerDescription.textContent = game.description;
  playerSource.href = game.sourceUrl;
  playerStatus.textContent = "Abrindo o jogo no navegador. Se o quadro não carregar, use a fonte original.";
  player.hidden = false;
  playerFrame.src = url.href;
  player.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closePlayer() {
  if (playerFrame) playerFrame.src = "about:blank";
  if (player) player.hidden = true;
  if (playerStatus) playerStatus.textContent = "Player fechado.";
}

function createGameCard(game) {
  const card = element("article", "game-catalog-card");
  const top = element("div", "game-catalog-card-top");
  top.append(element("span", "game-catalog-badge", game.badge));
  top.append(element("span", "game-catalog-license", game.license));
  card.append(top);

  card.append(element("h3", "game-catalog-card-title", game.title));
  card.append(element("p", "game-catalog-card-description", game.description));

  const meta = element("div", "game-catalog-card-meta");
  meta.append(element("span", "", game.genre));
  meta.append(element("span", "", game.platform));
  card.append(meta);

  const actions = element("div", "game-catalog-card-actions");
  if (game.launch === "embed") {
    const play = element("button", "game-catalog-play", "Jogar no NASH");
    play.type = "button";
    play.addEventListener("click", () => launchEmbeddedGame(game));
    actions.append(play);
  } else {
    const play = element("a", "game-catalog-play", game.launch === "internal" ? "Jogar agora" : "Abrir Game Bridge");
    play.href = game.url;
    actions.append(play);
  }

  const source = element("a", "game-catalog-source", "Origem: " + game.source + " ↗");
  source.href = game.sourceUrl;
  source.target = "_blank";
  source.rel = "noopener noreferrer";
  actions.append(source);
  card.append(actions);
  return card;
}

function renderCatalog() {
  if (!grid) return;
  const query = (searchInput?.value || "").trim().toLocaleLowerCase("pt-BR");
  const genre = genreSelect?.value || "";
  const filtered = GAMES.filter(game => {
    const matchesPack = activePack === "all" || game.pack === activePack;
    const searchable = [game.title, game.description, game.genre, game.platform, game.source].join(" ").toLocaleLowerCase("pt-BR");
    return matchesPack && (!query || searchable.includes(query)) && (!genre || game.genre === genre);
  });

  grid.replaceChildren(...filtered.map(createGameCard));
  if (count) count.textContent = String(filtered.length);
  if (status) status.textContent = filtered.length + " de " + GAMES.length + " jogos exibidos.";
  if (empty) empty.hidden = filtered.length > 0;
}

filterForm?.addEventListener("submit", event => event.preventDefault());
searchInput?.addEventListener("input", renderCatalog);
genreSelect?.addEventListener("change", renderCatalog);
clearButton?.addEventListener("click", () => {
  if (searchInput) searchInput.value = "";
  if (genreSelect) genreSelect.value = "";
  activePack = "all";
  document.querySelectorAll("[data-pack-filter]").forEach(button => button.classList.toggle("is-active", button.dataset.packFilter === "all"));
  renderCatalog();
});
document.querySelectorAll("[data-pack-filter]").forEach(button => {
  button.addEventListener("click", () => {
    activePack = button.dataset.packFilter || "all";
    document.querySelectorAll("[data-pack-filter]").forEach(item => item.classList.toggle("is-active", item === button));
    renderCatalog();
  });
});
playerClose?.addEventListener("click", closePlayer);
window.addEventListener("pagehide", closePlayer, { once: true });
renderCatalog();
