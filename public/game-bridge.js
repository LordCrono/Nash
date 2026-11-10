const status = document.getElementById("bridge-global-status");

const gameNames = {
  "gta-v": "GTA V / Boosteroid",
  "skate-3": "Skate 3 / Xbox Cloud",
};

document.querySelectorAll("[data-game-launch]").forEach(link => {
  link.addEventListener("click", () => {
    const gameName = gameNames[link.dataset.gameLaunch];
    if (status && gameName) {
      status.textContent = `Abrindo ${gameName} em outra aba. A conta, a transmissão e os saves ficam sob controle do provedor.`;
    }
  });
});
