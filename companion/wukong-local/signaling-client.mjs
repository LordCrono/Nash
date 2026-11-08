import { randomBytes } from "node:crypto";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const TOKEN_BYTES = 32;

export async function pairWithNash({
  workerOrigin,
  sessionId,
  pairingCode,
  fetchImpl = fetch,
}) {
  let origin;
  try { origin = new URL(workerOrigin); } catch { throw new Error("invalid_worker_origin"); }
  if (origin.protocol !== "https:" || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("worker_origin_must_be_https_origin");
  }
  if (typeof sessionId !== "string" || !UUID.test(sessionId)) throw new Error("invalid_session_id");
  if (typeof pairingCode !== "string" || pairingCode.length < 32 || pairingCode.length > 128) {
    throw new Error("invalid_pairing_code");
  }

  const companionToken = randomBytes(TOKEN_BYTES).toString("base64url");
  const endpoint = new URL(`/api/wukong/signaling/${sessionId}/pair`, origin);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json", "accept": "application/json" },
    body: JSON.stringify({ pairingCode, companionToken }),
    signal: AbortSignal.timeout(10000),
    redirect: "error",
  });
  let result;
  try { result = await response.json(); } catch { throw new Error("invalid_worker_response"); }
  if (!response.ok || result?.ok !== true || result?.role !== "companion") {
    const error = typeof result?.error === "string" ? result.error : "pairing_failed";
    throw new Error(error);
  }
  return Object.freeze({
    companionToken,
    expiresAt: result.expiresAt,
    sessionId,
    workerOrigin: origin.origin,
  });
}
