const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 12000;
const MAX_BODY_BYTES = 256 * 1024;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function onRequestPost({ request, env }) {
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY_BYTES) {
    return json({ error: "A requisição excede o tamanho permitido." }, 413);
  }

  const contentType = request.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return json({ error: "Envie os dados no formato JSON." }, 415);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Requisição JSON inválida." }, 400);
  }

  if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: "Envie ao menos uma mensagem." }, 400);
  }

  const messages = body.messages.slice(-MAX_MESSAGES).map((item) => {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
      return null;
    }
    const content = item.content.trim();
    if (!content || content.length > MAX_MESSAGE_LENGTH) return null;
    return { role: item.role, content };
  }).filter(Boolean);

  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json({ error: "A última mensagem precisa ser válida e enviada pelo usuário." }, 400);
  }

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "O motor de IA ainda não está conectado. No Cloudflare, adicione um binding Workers AI com o nome AI e publique novamente.",
      code: "AI_NOT_CONFIGURED"
    }, 503);
  }

  try {
    const model = env.NASH_MODEL || "@cf/meta/llama-3.1-8b-instruct-fast";
    const result = await env.AI.run(model, {
      messages: [
        {
          role: "system",
          content: "Você é NASH, uma IA pessoal brasileira: objetiva, criativa, perspicaz, humilde sem perder atitude. Responda em português brasileiro por padrão. Vá direto ao ponto, sem enrolação. Use humor, trocadilhos e referências de hip-hop quando couber, sem forçar. Seja transparente sobre limites e nunca invente ações executadas. Preserve a segurança e a autonomia do usuário. Você é um parceiro de criação, estudo e planejamento."
        },
        ...messages
      ],
      max_tokens: 900
    });

    const reply = result?.response || result?.result?.response;
    if (typeof reply !== "string" || !reply.trim()) {
      return json({ error: "O motor respondeu sem conteúdo. Tente novamente.", code: "EMPTY_AI_RESPONSE" }, 502);
    }

    return json({ reply: reply.trim(), model });
  } catch {
    return json({
      error: "Não foi possível concluir a resposta no motor de IA. Verifique a configuração, o modelo e a disponibilidade do Workers AI.",
      code: "AI_REQUEST_FAILED"
    }, 502);
  }
}

export async function onRequestGet({ env }) {
  const configured = Boolean(env?.AI && typeof env.AI.run === "function");
  return json({
    service: "NASH API",
    status: "online",
    ai: configured ? "configured" : "binding-required"
  });
}
