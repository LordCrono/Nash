/**
 * NASH — emissor gratuito de códigos de recuperação via Gmail.
 * Implantar como Web App: executar como "Eu"; acesso "Qualquer pessoa".
 * Configure NASH_MAILER_SECRET e NASH_RECOVERY_EMAIL em Propriedades do script.
 * Nunca coloque o segredo no código-fonte nem no navegador.
 */
const SECRET_PROPERTY = "NASH_MAILER_SECRET";
const EMAIL_PROPERTY = "NASH_RECOVERY_EMAIL";
const WINDOW_MS = 10 * 60 * 1000;
const MAX_SENDS_PER_WINDOW = 3;

function doGet() {
  return json_({ service: "NASH recovery mailer", status: "ready" });
}

function doPost(e) {
  try {
    const props = PropertiesService.getScriptProperties();
    const expected = props.getProperty(SECRET_PROPERTY) || "";
    const recipient = (props.getProperty(EMAIL_PROPERTY) || "").trim().toLowerCase();
    if (expected.length < 32 || !recipient) return json_({ ok: false, error: "not_configured" });

    const raw = e && e.postData && e.postData.contents ? e.postData.contents : "";
    if (raw.length > 3000) return json_({ ok: false, error: "invalid_request" });
    const body = JSON.parse(raw);
    if (!body || typeof body.secret !== "string" || !constantTimeEqual_(body.secret, expected)) {
      return json_({ ok: false, error: "unauthorized" });
    }

    // O destinatário é fixo nas Script Properties; nunca vem do pedido HTTP.
    const code = typeof body.code === "string" ? body.code : "";
    if (!/^\d{6}$/.test(code)) return json_({ ok: false, error: "invalid_request" });

    const lock = LockService.getScriptLock();
    lock.waitLock(5000);
    try {
      const cache = CacheService.getScriptCache();
      const key = "nash_mail_window";
      const now = Date.now();
      let state = {};
      try { state = JSON.parse(cache.get(key) || "{}"); } catch (_) {}
      if (!state.startedAt || now - state.startedAt >= WINDOW_MS) state = { startedAt: now, count: 0 };
      if (state.count >= MAX_SENDS_PER_WINDOW) return json_({ ok: false, error: "rate_limited" });
      state.count++;
      cache.put(key, JSON.stringify(state), 600);
    } finally {
      lock.releaseLock();
    }

    MailApp.sendEmail({
      to: recipient,
      subject: "Código de recuperação do NASH",
      body: "Seu código de recuperação do NASH é: " + code + "\n\nEle expira em 15 minutos. Se você não solicitou este código, ignore esta mensagem.",
      name: "NASH"
    });
    return json_({ ok: true });
  } catch (err) {
    // Não registrar corpo, código, endereço ou segredo.
    return json_({ ok: false, error: "delivery_failed" });
  }
}

function constantTimeEqual_(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value))
    .setMimeType(ContentService.MimeType.JSON);
}
