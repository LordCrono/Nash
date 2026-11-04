const MEMORY_KEY = "nash:owner-memory:v1";
const STUDY_KEY = "nash:study-journal:v1";
const MAX_STUDY_ENTRIES = 30;
const MAX_STUDY_ENTRY_CHARS = 6000;
const MAX_MEMORY_CHARS = 8000;
const MAX_BODY_BYTES = 34000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

const emptyRecord = () => ({ content: "", version: 0, updatedAt: null });

export class NashMemory {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const isStudy = url.pathname === "/study";
    if (url.pathname !== "/memory" && !isStudy) return json({ error: "Rota interna não encontrada." }, 404);
    if (isStudy && !["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Método não permitido." }, 405);
    if (!isStudy && !["GET", "PUT", "DELETE"].includes(request.method)) {
      return json({ error: "Método não permitido." }, 405);
    }

    try {
      if (isStudy) {
        if (request.method === "GET") {
          return json(await this.ctx.storage.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null });
        }
        const length = Number(request.headers.get("content-length") || 0);
        if (!Number.isSafeInteger(length) || length > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        const raw = await request.text();
        if (new TextEncoder().encode(raw).byteLength > 9000) return json({ error: "A solicitação excede o limite permitido." }, 413);
        let body;
        try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
        if (!body || typeof body !== "object" || Array.isArray(body) ||
            !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
          return json({ error: "Versão esperada inválida." }, 400);
        }
        let entry = null;
        if (request.method === "POST") {
          if (!body.entry || typeof body.entry !== "object" || Array.isArray(body.entry) ||
              typeof body.entry.title !== "string" || !body.entry.title.trim() || body.entry.title.length > 120 ||
              typeof body.entry.content !== "string" || !body.entry.content.trim() ||
              body.entry.content.length > MAX_STUDY_ENTRY_CHARS ||
              typeof body.entry.source !== "string" || !["study-engine", "operator"].includes(body.entry.source)) {
            return json({ error: "Registro de estudo inválido ou acima do limite." }, 400);
          }
          entry = {
            id: crypto.randomUUID(),
            title: body.entry.title.trim(),
            content: body.entry.content.trim(),
            source: body.entry.source,
            createdAt: new Date().toISOString(),
          };
        }
        const outcome = await this.ctx.storage.transaction(async transaction => {
          const current = await transaction.get(STUDY_KEY) || { entries: [], version: 0, updatedAt: null };
          if (body.expectedVersion !== current.version) return { conflict: true, version: current.version };
          const next = {
            entries: request.method === "DELETE" ? [] : [...current.entries, entry].slice(-MAX_STUDY_ENTRIES),
            version: current.version + 1,
            updatedAt: new Date().toISOString(),
          };
          await transaction.put(STUDY_KEY, next);
          return { record: next };
        });
        if (outcome.conflict) return json({ error: "O diário foi atualizado em outra solicitação. Recarregue antes de salvar.", version: outcome.version }, 409);
        return json(outcome.record);
      }
      if (request.method === "GET") {
        const current = await this.ctx.storage.get(MEMORY_KEY) || emptyRecord();
        return json(current);
      }

      const length = Number(request.headers.get("content-length") || 0);
      if (!Number.isSafeInteger(length) || length > MAX_BODY_BYTES) {
        return json({ error: "A solicitação excede o limite permitido." }, 413);
      }
      const raw = await request.text();
      if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
        return json({ error: "A solicitação excede o limite permitido." }, 413);
      }
      let body;
      try { body = JSON.parse(raw); } catch { return json({ error: "JSON inválido." }, 400); }
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0) {
        return json({ error: "Versão esperada inválida." }, 400);
      }

      let content = "";
      if (request.method === "PUT") {
        if (typeof body.content !== "string") return json({ error: "O conteúdo da memória deve ser texto." }, 400);
        content = body.content.trim();
        if (!content || content.length > MAX_MEMORY_CHARS) {
          return json({ error: "A memória deve conter entre 1 e 8.000 caracteres." }, 400);
        }
      }

      // Version check and write must be one SQLite transaction. Without this,
      // two concurrent requests can both read the same version and overwrite
      // each other while both appear to have succeeded.
      const outcome = await this.ctx.storage.transaction(async transaction => {
        const current = await transaction.get(MEMORY_KEY) || emptyRecord();
        if (body.expectedVersion !== current.version) {
          return { conflict: true, version: current.version };
        }
        const next = {
          content,
          version: current.version + 1,
          updatedAt: new Date().toISOString(),
        };
        await transaction.put(MEMORY_KEY, next);
        return { record: next };
      });

      if (outcome.conflict) {
        return json({
          error: "A memória foi atualizada em outra solicitação. Recarregue antes de salvar.",
          version: outcome.version,
        }, 409);
      }
      return json(outcome.record);
    } catch (error) {
      console.error("NASH memory storage failed:", error);
      return json({ error: "Não foi possível acessar a memória persistente." }, 500);
    }
  }
}
