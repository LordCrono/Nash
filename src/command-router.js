const RULES = [
  { intent: "network_fetch", patterns: [/\b(?:acesse|abra|leia|consulte|baixe)\b.*https?:\/\//i, /https?:\/\/\S+/i] },
  { intent: "image_generation", patterns: [/\b(crie|ger(e|ar)|faça|produza|desenhe)\b.*\b(imagem|foto|arte|ilustra[cç][aã]o)\b/i, /\b(imagem|foto|arte)\b.*\b(com|de|mostrando)\b/i] },
  { intent: "gmail_search", patterns: [/\b(gmail|e-mails?|correios)\b/i] },
  { intent: "drive_search", patterns: [/\b(google drive|drive|meus arquivos)\b/i] },
  { intent: "web_search", patterns: [/\b(pesquise|pesquisar|procure|buscar|busque|pesquisa na internet|na web)\b/i] },
  { intent: "comfyui_generation", patterns: [/\b(comfyui|comfy ui)\b/i] },
  { intent: "video_generation", patterns: [/\b(v[ií]deo|videoclipe|clipe)\b.*\b(crie|gere|produza|faça)\b/i, /\b(crie|gere|produza|faça)\b.*\b(v[ií]deo|videoclipe|clipe)\b/i] },
  { intent: "task_management", patterns: [/\b(tarefa|tarefas|lembrete|fila|agende)\b/i] },
  { intent: "browser_control", patterns: [/\b(ab(a|r)a|acesse|clique|navegue|preencha)\b.*\b(site|navegador|p[aá]gina|aplicativo|app)\b/i] },
];

export function classifyCommand(value) {
  const command = typeof value === "string" ? value.trim() : "";
  if (!command || command.length > 4000) return { intent: "invalid", command: "" };
  for (const rule of RULES) {
    if (rule.patterns.some(pattern => pattern.test(command))) return { intent: rule.intent, command };
  }
  return { intent: "conversation", command };
}

export function getCommandCapability(intent, env = {}) {
  const configured = key => typeof env[key] === "string" && env[key].length > 0;
  const privateBinding = env.NASH_PRIVATE_SERVICE || env.NASH_PRIVATE_NETWORK;
  const states = {
    network_fetch: {
      available: Boolean((typeof env.NASH_NETWORK_ALLOWED_HOSTS === "string" && env.NASH_NETWORK_ALLOWED_HOSTS.trim()) ||
        (privateBinding && typeof privateBinding.fetch === "function")),
      route: "/api/tools/execute",
    },
    image_generation: { available: Boolean(env.AI), route: "/api/images/generate" },
    web_search: { available: configured("GEMINI_API_KEY"), route: "/api/chat" },
    gmail_search: { available: configured("GOOGLE_CLIENT_ID") && configured("GOOGLE_CLIENT_SECRET"), route: "/api/google/gmail" },
    drive_search: { available: configured("GOOGLE_CLIENT_ID") && configured("GOOGLE_CLIENT_SECRET"), route: "/api/google/drive" },
    comfyui_generation: { available: configured("COMFYUI_BASE_URL") && configured("COMFYUI_API_TOKEN") && configured("COMFYUI_CHECKPOINT"), route: "/api/comfyui/generate" },
    video_generation: { available: configured("COMFYUI_BASE_URL") && configured("COMFYUI_API_TOKEN"), route: "/api/comfyui/generate" },
    task_management: { available: Boolean(env.NASH_MEMORY), route: "/api/jobs" },
    browser_control: { available: false, route: null },
    conversation: { available: Boolean(env.AI), route: "/api/chat" },
  };
  return states[intent] || { available: false, route: null };
}
