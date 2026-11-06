/**
 * NASH NETWORK #82
 * Detecta conectividade do navegador e disponibilidade do próprio app.
 * Não controla o rádio Wi-Fi nem enumera redes: isso não é permitido a uma PWA.
 */
export function createNashNetwork({
  navigatorRef = globalThis.navigator,
  windowRef = globalThis.window,
  fetchImpl = globalThis.fetch,
  endpoint = "/",
  timeoutMs = 5000
} = {}) {
  let enabled = false;
  let timer = null;
  let state = "off";
  const listeners = new Set();

  function publish(next, details = {}) {
    state = next;
    const snapshot = { enabled, state, online: Boolean(navigatorRef?.onLine), ...details };
    listeners.forEach((listener) => listener(snapshot));
    windowRef?.dispatchEvent?.(new CustomEvent("nash:network", { detail: snapshot }));
    return snapshot;
  }

  async function diagnose() {
    if (!enabled) return publish("off");
    if (!navigatorRef?.onLine) return publish("offline", { reason: "O aparelho está sem conexão com a internet." });

    publish("checking");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(endpoint, {
        method: "HEAD",
        cache: "no-store",
        credentials: "same-origin",
        signal: controller.signal
      });
      if (!response.ok) {
        return publish("degraded", { reason: `O app respondeu com HTTP ${response.status}.` });
      }
      return publish("ready", { reason: "Internet disponível e aplicação acessível." });
    } catch (error) {
      const reason = error?.name === "AbortError"
        ? "A verificação excedeu o tempo limite."
        : "Não foi possível alcançar a aplicação.";
      return publish("degraded", { reason });
    } finally {
      clearTimeout(timeout);
    }
  }

  function onConnectionChange() {
    if (enabled) diagnose();
  }

  function start() {
    if (enabled) return diagnose();
    enabled = true;
    navigatorRef?.addEventListener?.("online", onConnectionChange);
    navigatorRef?.addEventListener?.("offline", onConnectionChange);
    diagnose();
    timer = setInterval(diagnose, 30000);
    return publish(navigatorRef?.onLine ? "checking" : "offline");
  }

  function stop() {
    enabled = false;
    clearInterval(timer);
    timer = null;
    navigatorRef?.removeEventListener?.("online", onConnectionChange);
    navigatorRef?.removeEventListener?.("offline", onConnectionChange);
    return publish("off");
  }

  function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  return {
    start,
    stop,
    diagnose,
    subscribe,
    getSnapshot: () => ({ enabled, state, online: Boolean(navigatorRef?.onLine) })
  };
}

export function mountNashNetwork({
  button = document.querySelector("#nash-network-toggle"),
  status = document.querySelector("#nash-network-status"),
  details = document.querySelector("#nash-network-details"),
  ...options
} = {}) {
  if (!button || !status) return null;
  const network = createNashNetwork(options);

  const render = (snapshot) => {
    const labels = {
      off: "Desativado",
      checking: "Verificando conexão…",
      ready: "Conectado · pronto",
      offline: "Sem internet",
      degraded: "Conexão instável"
    };
    status.textContent = labels[snapshot.state] || "Estado desconhecido";
    button.setAttribute("aria-pressed", String(snapshot.enabled));
    button.dataset.state = snapshot.state;
    button.classList.toggle("is-active", snapshot.enabled);
    if (details) details.textContent = snapshot.reason || (
      snapshot.enabled ? "Monitorando a conexão automaticamente." : "Toque para ativar a conectividade inteligente."
    );
  };

  network.subscribe(render);
  button.addEventListener("click", () => {
    if (network.getSnapshot().enabled) network.stop();
    else network.start();
  });
  render(network.getSnapshot());
  return network;
}

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", () => mountNashNetwork());
}
