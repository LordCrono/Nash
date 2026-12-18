// Priorização reproduzível da Operação Aquisição Total (0–100).
// Critérios: evidência 25 + custo zero real 25 + compatibilidade com o
// ecossistema gratuito do dono 20 + segurança/licença 15 + valor Nash/Studio 15.
// Score NÃO promove status: descoberta continua descoberta até auditoria.

const STATUS_POINTS = {
  ACTIVE: 25, VALIDATED: 22, IMPLEMENTED: 20, APPROVED: 16,
  AUDITED: 14, DISCOVERED: 5, BLOCKED: 0, DEPRECATED: 0,
};

const CATEGORY_VALUE = {
  'produção musical/processamento de áudio': 15,
  'separação de stems': 15,
  'mixagem/masterização assistidas': 15,
  'agentes autônomos/multiagentes': 14,
  'memória de curto/longo prazo': 14,
  'modelos de linguagem': 14,
  'transcrição automática': 13,
  'reconhecimento/síntese de voz': 13,
  'geração de imagens': 13,
  'geração de vídeos': 12,
  'RAG e busca semântica': 12,
  'bancos SQL/NoSQL': 12,
  'pesquisa/navegação web': 12,
  'automação de navegadores': 11,
  'programação autônoma': 11,
  'inferência local': 11,
  'orquestração de workflows': 11,
  'automação de tarefas': 10,
};

function plain(value) {
  return String(value ?? '')
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function priorityScore(tool) {
  const breakdown = {};
  breakdown.evidencia = STATUS_POINTS[tool.status] ?? 0;

  const cost = tool.cost ?? {};
  if (tool.status === 'BLOCKED' || cost.free_route === false) breakdown.custo_zero = 0;
  else if (cost.free_route === true) breakdown.custo_zero = 25;
  else if (typeof cost.free_route === 'string' && cost.free_route
      && !plain(cost.free_route).includes('nao verificado')) breakdown.custo_zero = 18;
  else breakdown.custo_zero = 5;
  if (cost.credit_card_required === true) breakdown.custo_zero = 0;
  else if (cost.credit_card_required == null && breakdown.custo_zero > 10) breakdown.custo_zero -= 4;

  const compatText = plain([
    tool.self_hosting, tool.architecture_compatibility, tool.limits, tool.description,
  ].join(' '));
  let compat = 6;
  for (const [kw, pts] of [
    ['workers', 4], ['github actions', 4], ['actions', 3], ['colab', 3],
    ['kaggle', 3], ['navegador', 3], ['wasm', 3], ['sqlite', 3],
    ['iphone', 3], ['cpu', 2], ['efemero', 2], ['sob demanda', 2],
  ]) if (compatText.includes(kw)) compat += pts;
  for (const [kw, pts] of [
    ['vps', -5], ['host continuo', -4], ['servidor permanente', -4],
    ['gpu continua', -5], ['exige servidor', -3], ['host gratuito permanente', -2],
  ]) if (compatText.includes(kw)) compat += pts;
  breakdown.compatibilidade = Math.max(0, Math.min(20, compat));

  const license = plain(tool.license);
  let security;
  if (/\b(mit|apache|bsd|isc|unlicense|postgresql license)\b/.test(license)) security = 12;
  else if (/\b(gpl|agpl|lgpl|mpl|epl)\b/.test(license)) security = 8;
  else if (!license || license.includes('nao verificado')) security = 2;
  else security = 6;
  const risks = plain([
    tool.license, tool.security_risks, cost.real_cost, tool.limits,
  ].join(' '));
  if (risks.includes('billing') || risks.includes('excedente')) security -= 3;
  if (risks.includes('nao-comercial') || risks.includes('non-commercial')) security -= 3;
  if (risks.includes('sunset') || risks.includes('arquivad')) security -= 4;
  breakdown.seguranca_licenca = Math.max(0, Math.min(15, security));

  let value = CATEGORY_VALUE[tool.acquisition_category] ?? 9;
  if ((tool.capabilities ?? []).length >= 4) value = Math.min(15, value + 1);
  breakdown.valor_nash_studio = value;

  const score = Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { score, breakdown };
}

// Fila de aquisição: ainda não adquiridas e não bloqueadas.
// ACTIVE/IMPLEMENTED já estão no arsenal; BLOCKED não entra sem rota gratuita.
// Gates de elegibilidade: trial-only, pesos só não-comerciais/pesquisa e
// não-ferramentas (formatos/técnicas/famílias de modelos) não entram na
// fila de aquisição, mesmo com score alto. FLUX.1 fica: schnell é Apache-2.0.
const NON_TOOL_NAMES = new Set([
  'gguf', 'gptq', 'awq', 'dreambooth', 'textual inversion', 'web audio api',
  'opfs', 'vamp plugins',
]);
export function acquisitionEligible(tool) {
  const name = plain(tool.name);
  if (NON_TOOL_NAMES.has(name)) return false;
  if (/\(modelos abertos\)/.test(name)) return false;
  const text = plain([tool.license, tool.limits, tool.cost?.real_cost].join(' '));
  if (tool.name !== 'FLUX.1'
      && /(so pesquisa|only research|nao-comercial|non-commercial|trial key|nao producao|not production)/.test(text)
      && !/apache|mit/.test(plain(tool.license).split(';')[0])) return false;
  if (['Cohere', 'NVIDIA NIM', 'Jina AI Reader/Search', 'InsightFace', 'InstantID'].includes(tool.name)) return false;
  return true;
}

export function acquisitionQueue(tools) {
  return tools
    .filter((t) => ['AUDITED', 'APPROVED', 'DISCOVERED'].includes(t.status))
    .filter(acquisitionEligible)
    .map((t) => ({ tool: t, ...priorityScore(t) }))
    .sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
}

export function topPriorities(tools, limit = 100, perCategoryCap = 8) {
  const queue = acquisitionQueue(tools);
  const picked = [];
  const perCategory = new Map();
  for (const item of queue) {
    if (picked.length >= limit) break;
    const cat = item.tool.acquisition_category ?? item.tool.category;
    if ((perCategory.get(cat) ?? 0) >= perCategoryCap) continue;
    perCategory.set(cat, (perCategory.get(cat) ?? 0) + 1);
    picked.push(item);
  }
  // Se o teto por categoria impedir fechar a lista, completa por score.
  if (picked.length < limit) {
    for (const item of queue) {
      if (picked.length >= limit) break;
      if (!picked.includes(item)) picked.push(item);
    }
  }
  return picked.map(({ tool, score, breakdown }, i) => ({
    rank: i + 1,
    name: tool.name,
    score,
    breakdown,
    status: tool.status,
    category: tool.acquisition_category ?? tool.category,
  }));
}

// Validação profunda: só quem já passou por auditoria documental.
export function topForValidation(tools, limit = 30) {
  return acquisitionQueue(tools)
    .filter(({ tool }) => ['AUDITED', 'APPROVED'].includes(tool.status))
    .slice(0, limit)
    .map(({ tool, score }, i) => ({
      rank: i + 1,
      name: tool.name,
      score,
      status: tool.status,
      category: tool.acquisition_category ?? tool.category,
    }));
}
