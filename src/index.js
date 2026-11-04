const MODEL = "@cf/meta/llama-3.2-3b-instruct";
const MAX_MESSAGES = 10;
const MAX_MESSAGE_LENGTH = 4000;
const MAX_TOTAL_LENGTH = 12000;
const MAX_BODY_BYTES = 20000;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || left.length !== right.length) {
    return false;
  }

  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function isAllowedOrigin(request, url) {
  const origin = request.headers.get("Origin");
  return !origin || origin === url.origin;
}

async function readLimitedBody(request) {
  const contentLength = request.headers.get("content-length");

  if (contentLength !== null) {
    if (!/^[0-9]+$/.test(contentLength)) {
      return { error: true };
    }

    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength)) {
      return { error: true };
    }
    if (declaredLength > MAX_BODY_BYTES) {
      return { tooLarge: true };
    }
  }

  if (!request.body) {
    return { text: "" };
  }

  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let totalBytes = 0;
  let text = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;
      if (totalBytes > MAX_BODY_BYTES) {
        await reader.cancel();
        return { tooLarge: true };
      }

      text += decoder.decode(value, { stream: true });
    }

    text += decoder.decode();
    return { text };
  } catch {
    try {
      await reader.cancel();
    } catch {
      // The stream may already be closed or cancelled.
    }
    return { error: true };
  } finally {
    reader.releaseLock();
  }
}

function validateMessages(value) {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_MESSAGES) {
    return null;
  }

  let totalLength = 0;
  const messages = [];

  for (const item of value) {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
      return null;
    }

    const content = item.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) {
      return null;
    }

    totalLength += content.length;
    if (totalLength > MAX_TOTAL_LENGTH) {
      return null;
    }

    messages.push({ role: item.role, content });
  }

  if (messages[messages.length - 1].role !== "user") {
    return null;
  }

  return messages;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith("/api/")) {
      if (!isAllowedOrigin(request, url)) {
        return json({ error: "Origem não autorizada." }, 403);
      }

      if (url.pathname === "/api/health") {
        return request.method === "GET"
          ? json({ status: "online", aiConfigured: Boolean(env.AI), accessConfigured: Boolean(env.NASH_ACCESS_TOKEN) })
          : json({ error: "Método não permitido." }, 405);
      }

      if (url.pathname !== "/api/chat") {
        return json({ error: "Rota não encontrada." }, 404);
      }

      if (request.method !== "POST") {
        return json({ error: "Método não permitido." }, 405);
      }

      if (!env.NASH_ACCESS_TOKEN) {
        return json({ error: "Backend ainda não configurado. Falta definir o segredo NASH_ACCESS_TOKEN no Cloudflare." }, 503);
      }

      const authorization = request.headers.get("Authorization") || "";
      const suppliedToken = authorization.startsWith("Bearer ")
        ? authorization.slice(7)
        : "";

      if (!safeEqual(suppliedToken, env.NASH_ACCESS_TOKEN)) {
        return json({ error: "Acesso não autorizado." }, 401);
      }

      if (!env.AI) {
        return json({ error: "A conexão com Workers AI ainda não está configurada." }, 503);
      }

      const contentType = request.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return json({ error: "Envie os dados no formato JSON." }, 415);
      }

      const bodyResult = await readLimitedBody(request);
      if (bodyResult.tooLarge) {
        return json({ error: "A mensagem excede o limite permitido." }, 413);
      }
      if (bodyResult.error) {
        return json({ error: "Corpo da solicitação inválido." }, 400);
      }

      let body;
      try {
        body = JSON.parse(bodyResult.text);
      } catch {
        return json({ error: "Corpo da solicitação inválido." }, 400);
      }

      const messages = validateMessages(body?.messages);
      if (!messages) {
        return json({ error: "Histórico inválido ou muito longo. Envie até 10 mensagens recentes." }, 400);
      }

      try {
        const result = await env.AI.run(MODEL, {
          messages: [
            {
              role: "system",
              content: "Você é NASH, uma inteligência artificial pessoal em desenvolvimento. Responda em português brasileiro por padrão. Seja útil, honesto e claro. Não afirme possuir memória persistente, ferramentas ou capacidades que não estejam conectadas. Se não souber algo, diga isso.",
            },
            ...messages,
          ],
          max_tokens: 700,
        });

        const answer = typeof result?.response === "string" ? result.response.trim() : "";
        if (!answer) {
          return json({ error: "O modelo não retornou uma resposta válida. Tente novamente." }, 502);
        }

        return json({ reply: answer, model: MODEL });
      } catch (error) {
        console.error("NASH AI request failed:", error);
        return json({ error: "Não foi possível obter uma resposta da IA agora. Verifique a configuração e tente novamente." }, 502);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response("NASH assets are not configured.", { status: 503 });
  },
};
