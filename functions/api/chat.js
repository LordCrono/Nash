const MAX_MESSAGES = 20;
const MAX_MESSAGE_LENGTH = 12000;

export async function onRequestPost({ request, env }) {
  const json = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });

  if (!env.AI || typeof env.AI.run !== "function") {
    return json({
      error: "O motor de IA ainda não está conectado. Ative Workers AI e vincule a variável AI ao projeto Cloudflare.",
      code: "AI_NOT_CONFIGURED",
    }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Requisição inválida." }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0) {
    return json({ error: "Envie ao menos uma mensagem." }, 400);
  }

  const messages = body.messages.slice(-MAX_MESSAGES).map((item) => {
    if (!item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string") {
      return null;
    }
    const content = item.content.trim().slice(0, MAX_MESSAGE_LENGTH);
    return content ? { role: item.role, content } : null;
  }).filter(Boolean);

  if (!messages.length || messages[messages.length - 1].role !== "user") {
    return json({ error: "A última mensagem precisa ser do usuário." }, 400);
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
      return json({ error: "O motor respondeu sem conteúdo. Tente novamente." }, 502);
    }

    return json({ reply: reply.trim(), model });
  } catch (error) {
    return json({
      error: "Não foi possível concluir a resposta no motor de IA. Verifique a configuração e a disponibilidade do Workers AI.",
      code: "AI_REQUEST_FAILED"
    }, 502);
  }
}

export async function onRequestGet() {
  return new Response(JSON.stringify({ service: "NASH API", status: "online", ai: "binding-required" }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}
