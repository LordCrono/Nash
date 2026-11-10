const BOOSTEROID_URL = "https://cloud.boosteroid.com/";

const connectButton = document.getElementById("bridge-gta-connect");
const closeButton = document.getElementById("bridge-close");
const runtime = document.getElementById("bridge-runtime");
const frame = document.getElementById("boosteroid-frame");
const globalStatus = document.getElementById("bridge-global-status");
const runtimeStatus = document.getElementById("bridge-runtime-status");

function openBoosteroid() {
  if (!connectButton || !runtime || !frame || !runtimeStatus) return;
  const providerUrl = new URL(BOOSTEROID_URL);
  if (providerUrl.protocol !== "https:" || providerUrl.hostname !== "cloud.boosteroid.com") {
    if (globalStatus) globalStatus.textContent = "O endereço do provedor não passou pela validação de segurança.";
    return;
  }

  runtime.hidden = false;
  frame.dataset.active = "true";
  frame.src = providerUrl.href;
  runtimeStatus.textContent = "Abrindo o cliente do Boosteroid. O login acontece diretamente no provedor.";
  if (globalStatus) globalStatus.textContent = "Cliente solicitado. Confirme se a tela de login do Boosteroid apareceu abaixo.";
  runtime.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeBoosteroid() {
  if (frame) {
    frame.dataset.active = "false";
    frame.src = "about:blank";
  }
  if (runtime) runtime.hidden = true;
  if (runtimeStatus) runtimeStatus.textContent = "Cliente incorporado encerrado.";
  if (globalStatus) globalStatus.textContent = "Sessão incorporada encerrada pelo usuário.";
}

connectButton?.addEventListener("click", openBoosteroid);
closeButton?.addEventListener("click", closeBoosteroid);
window.addEventListener("pagehide", closeBoosteroid, { once: true });
