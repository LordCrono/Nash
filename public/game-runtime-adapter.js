/* NASH Vice City runtime adapter.
 * The game owns its keyboard/touch controls and OPFS data on its own origin.
 * This adapter deliberately does not inject input into a cross-origin iframe.
 */
document.addEventListener("DOMContentLoaded", () => {
  const cards = document.querySelectorAll('[data-nash-game="vice-city"]');
  const frame = document.getElementById("nash-game-frame");
  const status = document.getElementById("nash-game-active-status");
  const open = document.getElementById("nash-game-open");
  const touchStatus = document.getElementById("nash-touch-status");
  const touchButtons = document.querySelectorAll("[data-nash-input]");
  const viceCityUrl = "https://joncodeofficial.github.io/gta-vice-city-wasm/";

  function presentNativeRuntime() {
    if (!open || !open.href.startsWith(viceCityUrl)) return;
    open.textContent = "Abrir GTA Vice City (recomendado) ↗";
    if (status) {
      status.textContent = "Para melhor compatibilidade com OPFS, Service Worker e controles touch, abra o jogo na própria página. Importe seus arquivos legítimos lá.";
    }
    if (touchStatus) touchStatus.textContent = "USE OS CONTROLES NATIVOS DO JOGO";
    touchButtons.forEach(button => { button.disabled = true; });
  }

  cards.forEach(card => card.addEventListener("click", presentNativeRuntime));
  if (frame) frame.addEventListener("load", () => {
    if (open?.href.startsWith(viceCityUrl)) presentNativeRuntime();
  });
});
