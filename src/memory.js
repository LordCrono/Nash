const MEMORY_KEY = "nash:owner-memory:v1";
const MAX_MEMORY_CHARS = 8000;
const MAX_BODY_BYTES = 34000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export class NashMemory {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname !== "/memory") return json({ error: "Rota interna não encontrada." }, 404);
    if (!["GET", "PUT", "DELETE"].includes(request.method)) {
      return json({ error: "Método não permitido." }, 405);
    }

    try {
      const current = await this.ctx.storage.get(MEMORY_KEY) || {
        content: "",
        version: 0,
        updatedAt: null,
      };
      if (request.method === "GET") return json(current);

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
      if (body.expectedVersion !== current.version) {
        return json({ error: "A memória foi atualizada em outra solicitação. Recarregue antes de salvar.", version: current.version }, 409);
      }

      let content = "";
      if (request.method === "PUT") {
        if (typeof body.content !== "string") return json({ error: "O conteúdo da memória deve ser texto." }, 400);
        content = body.content.trim();
        if (!content || content.length > MAX_MEMORY_CHARS) {
          return json({ error: "A memória deve conter entre 1 e 8.000 caracteres." }, 400);
        }
      }

      const next = {
        content,
        version: current.version + 1,
        updatedAt: new Date().toISOString(),
      };
      await this.ctx.storage.put(MEMORY_KEY, next);
      return json(next);
    } catch (error) {
      console.error("NASH memory storage failed:", error);
      return json({ error: "Não foi possível acessar a memória persistente." }, 500);
    }
  }
}
