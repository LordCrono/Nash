const BOOSTEROID_URL = "https://cloud.boosteroid.com/auth/start";

const connectButton = document.getElementById("bridge-gta-connect");
const closeButton = document.getElementById("bridge-close");
const runtime = document.getElementById("bridge-runtime");
const frameContainer = document.getElementById("boosteroid-frame");
let frame = null;
const globalStatus = document.getElementById("bridge-global-status");
const runtimeStatus = document.getElementById("bridge-runtime-status");

function openBoosteroid() {
  if (!connectButton || !runtime || !frameContainer || !runtimeStatus) return;
  const providerUrl = new URL(BOOSTEROID_URL);
  if (providerUrl.protocol !== "https:" || providerUrl.hostname !== "cloud.boosteroid.com") {
    if (globalStatus) globalStatus.textContent = "O endereço do provedor não passou pela validação de segurança.";
    return;
  }

  runtime.hidden = false;
  frame?.remove();
  frame = document.createElement("iframe");
  frame.title = "Cliente web do Boosteroid";
  frame.setAttribute("sandbox", "allow-forms allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation allow-downloads allow-pointer-lock allow-modals");
  frame.setAttribute("allow", "autoplay; fullscreen; gamepad; pointer-lock; encrypted-media");
  frame.setAttribute("referrerpolicy", "no-referrer");
  frame.allowFullscreen = true;
  frame.src = providerUrl.href;
  frameContainer.replaceChildren(frame);
  runtimeStatus.textContent = "Abrindo o cliente do Boosteroid. O login acontece diretamente no provedor.";
  if (globalStatus) globalStatus.textContent = "Cliente solicitado. Confirme se a tela de login do Boosteroid apareceu abaixo.";
  runtime.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeBoosteroid() {
  frame?.remove();
  frame = null;
  frameContainer?.replaceChildren();
  if (runtime) runtime.hidden = true;
  if (runtimeStatus) runtimeStatus.textContent = "Cliente incorporado encerrado.";
  if (globalStatus) globalStatus.textContent = "Sessão incorporada encerrada pelo usuário.";
}

connectButton?.addEventListener("click", openBoosteroid);
closeButton?.addEventListener("click", closeBoosteroid);
window.addEventListener("pagehide", closeBoosteroid, { once: true });
