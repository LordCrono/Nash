/**
 * NASH 0.1 — Exemplo de configuração (SEM valores reais) — v3
 * -------------------------------------------------------------
 * COMO USAR:
 * 1. Copie este arquivo para `nash-config.js` APENAS no seu computador,
 *    se quiser. NÃO commite `nash-config.js` no repositório.
 * 2. Melhor ainda: não use arquivo de config com chave. Digite a chave
 *    na interface do Nash — ela fica só no localStorage do navegador.
 *    Exemplo no console do navegador:
 *      NashRouter.setKey('gemini', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('groq', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('openrouter', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('mistral', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('cloudflare', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('nvidia', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('cohere', 'SUA_CHAVE_AQUI');
 *      NashRouter.setKey('sambanova', 'SUA_CHAVE_AQUI');
 * 3. NUNCA coloque uma chave real neste arquivo de exemplo, nem no
 *    repositório, nem em print, nem em mensagem.
 *
 * LOCAIS (sem chave — só precisam estar rodando no seu computador):
 * - Ollama: http://localhost:11434 — `ollama run llama3.2`
 * - LM Studio: http://localhost:1234 — aba Developer, Start Server
 * - Jan: http://localhost:1337 — Settings, habilite Local API Server
 * - llama.cpp llama-server: http://localhost:8080 — `llama-server -m modelo.gguf`
 * - GPT4All: http://localhost:4891 — habilite Local API Server (bom para CPU sem GPU)
 * - WebLLM: sem servidor — roda no navegador via WebGPU, se o navegador
 *   tiver suporte. O modelo baixa para o navegador na primeira vez.
 * - Colab: sem chave por padrão — precisa da URL do endpoint, que muda
 *   a cada sessão. Deixe desativado até você ligar manualmente.
 * - Kaggle: sem chave por padrão — segunda GPU sob demanda, URL do
 *   endpoint informada por você. Desativado por padrão.
 *
 * NUVEM GRATUITA (crie conta no provedor, sem cartão):
 * - Gemini: Google AI Studio (https://aistudio.google.com)
 * - Groq: Groq Console (https://console.groq.com)
 * - OpenRouter: OpenRouter (https://openrouter.ai) — modelos :free
 * - Mistral: Mistral AI Console, Free mode (https://console.mistral.ai)
 * - Cloudflare Workers AI: Cloudflare dashboard — precisa do Account ID
 *   na URL e de um token de API. Sem cartão.
 * - NVIDIA: NVIDIA API catalog (https://build.nvidia.com) — sem cartão.
 * - Cohere: Cohere dashboard — trial key (https://dashboard.cohere.com)
 * - SambaNova: SambaNova Cloud (https://cloud.sambanova.ai)
 *
 * NÃO incluídos como gratuitos: Cerebras (agora exige cartão),
 * GitHub Models (aposentado em julho de 2026), Hugging Face Inference
 * (usuário free sem créditos mensais).
 */

// Exemplo — TODOS os valores abaixo são FALSOS / vazios de propósito.
window.NASH_CONFIG_EXAMPLE = {
  localFirst: true, // v3: locais primeiro, depois nuvem gratuita
  ollama: {
    enabled: true,
    baseUrl: 'http://localhost:11434',
    model: 'llama3.2'
  },
  lmstudio: {
    enabled: true,
    baseUrl: 'http://localhost:1234',
    model: 'local-model'
    // sem chave — servidor local, sem autenticação
  },
  jan: {
    enabled: true,
    baseUrl: 'http://localhost:1337',
    model: 'local-model'
    // sem chave — servidor local, sem autenticação
  },
  llamacpp: {
    enabled: true,
    baseUrl: 'http://localhost:8080',
    model: 'local-model'
    // sem chave — servidor local, sem autenticação
  },
  gpt4all: {
    enabled: true,
    baseUrl: 'http://localhost:4891',
    model: 'local-model'
    // sem chave — servidor local, sem autenticação. Bom para CPU sem GPU.
  },
  webllm: {
    enabled: true,
    model: 'Llama-3.2-3B-Instruct-q4f32_1-MLC'
    // sem servidor e sem chave — roda no navegador via WebGPU
  },
  gemini: {
    enabled: true,
    model: 'gemini-2.5-flash'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('gemini', 'SUA_CHAVE_AQUI')
    // A chave é enviada como ?key= na URL (não no header x-goog-api-key):
    // chaves novas do AI Studio (formato 'AQ.') devolvem 404 de corpo
    // vazio quando vão só no header. Ver FIX-DIAGNOSTICO.md.
  },
  groq: {
    enabled: true,
    baseUrl: 'https://api.groq.com/openai/v1',
    model: 'openai/gpt-oss-120b'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('groq', 'SUA_CHAVE_AQUI')
  },
  openrouter: {
    enabled: true,
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'meta-llama/llama-3.3-70b-instruct:free'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('openrouter', 'SUA_CHAVE_AQUI')
  },
  mistral: {
    enabled: true,
    baseUrl: 'https://api.mistral.ai/v1',
    model: 'mistral-small-latest'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('mistral', 'SUA_CHAVE_AQUI')
  },
  cloudflare: {
    enabled: true,
    baseUrl: '', // ex.: https://api.cloudflare.com/client/v4/accounts/SEU_ACCOUNT_ID/ai/v1
    model: '@cf/meta/llama-3-8b-instruct'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('cloudflare', 'SUA_CHAVE_AQUI')
  },
  nvidia: {
    enabled: true,
    baseUrl: 'https://integrate.api.nvidia.com/v1',
    model: 'meta/llama-3.3-70b-instruct'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('nvidia', 'SUA_CHAVE_AQUI')
  },
  cohere: {
    enabled: true,
    baseUrl: 'https://api.cohere.com/compatibility/v1',
    model: 'command-a-03-2025'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('cohere', 'SUA_CHAVE_AQUI')
  },
  sambanova: {
    enabled: true,
    baseUrl: 'https://api.sambanova.ai/v1',
    model: 'Meta-Llama-3.3-70b-Instruct'
    // chave: NÃO colocar aqui. Use NashRouter.setKey('sambanova', 'SUA_CHAVE_AQUI')
  },
  colab: {
    enabled: false, // desativado por padrão
    baseUrl: '', // ex.: https://SEU-ENDERECO.ngrok-free.app/v1 — só o usuário preenche
    model: 'llama3.2'
  },
  kaggle: {
    enabled: false, // desativado por padrão — segunda GPU sob demanda
    baseUrl: '', // ex.: https://SEU-ENDPOINT-kaggle/v1 — só o usuário preenche
    model: 'local-model'
  }
};
