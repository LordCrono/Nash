(() => {
  const nativeFetch = window.fetch.bind(window);
  let cachedToken = null;
  let tokenExpiresAt = 0;

  function tokenExpiry(token) {
    try {
      const payload = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const normalized = payload + "=".repeat((4 - payload.length % 4) % 4);
      const claims = JSON.parse(atob(normalized));
      return Number.isSafeInteger(claims.exp) ? claims.exp * 1000 : 0;
    } catch { return 0; }
  }

  async function getToken() {
    if (cachedToken && tokenExpiresAt > Date.now() + 60000) return cachedToken;
    try {
      const response = await nativeFetch("/api/auth/token", {
        method: "GET", credentials: "same-origin", cache: "no-store",
        headers: { accept: "application/json" },
      });
      if (!response.ok) {
        cachedToken = null;
        tokenExpiresAt = 0;
        return null;
      }
      const result = await response.json();
      if (typeof result.token !== "string" || result.token.split(".").length !== 3) {
        cachedToken = null;
        tokenExpiresAt = 0;
        return null;
      }
      cachedToken = result.token;
      tokenExpiresAt = tokenExpiry(cachedToken);
      return cachedToken;
    } catch {
      cachedToken = null;
      tokenExpiresAt = 0;
      return null;
    }
  }

  window.nashAuth = {
    async sendCode(email) {
      const response = await nativeFetch("/api/auth/email-otp/send-verification-otp", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ email, type: "sign-in" }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || "Não foi possível enviar o código.");
      return data;
    },
    async verifyCode(email, otp) {
      const response = await nativeFetch("/api/auth/sign-in/email-otp", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ email, otp }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || "Código inválido ou expirado.");
      cachedToken = null;
      tokenExpiresAt = 0;
      const token = await getToken();
      if (!token) throw new Error("O código foi aceito, mas a sessão segura não foi confirmada. Solicite um novo código.");
      return data;
    },
    async getToken() {
      return getToken();
    },
    async signOut() {
      try {
        await nativeFetch("/api/auth/sign-out", {
          method: "POST", credentials: "same-origin",
          headers: { accept: "application/json" },
        });
      } finally {
        cachedToken = null;
        tokenExpiresAt = 0;
      }
    },
  };

  window.fetch = async (input, init = {}) => {
    let url;
    try {
      url = new URL(typeof input === "string" ? input : input.url, window.location.href);
    } catch {
      return nativeFetch(input, init);
    }
    if (url.origin === window.location.origin &&
        url.pathname.startsWith("/api/") &&
        !url.pathname.startsWith("/api/auth/") &&
        url.pathname !== "/api/health") {
      const token = await getToken();
      if (token) {
        const headers = new Headers(init.headers || (input instanceof Request ? input.headers : undefined));
        headers.set("authorization", "Bearer " + token);
        init = { ...init, headers, credentials: "same-origin" };
      }
    }
    return nativeFetch(input, init);
  };
})();
