// NASH Tool Registry — catálogo central de ferramentas.
// Regra dura: ACTIVE só com integração + teste comprovados (evidence).
// IMPLEMENTADO != VALIDADO != ATIVO.

export const STATUSES = [
  'DISCOVERED', 'AUDITED', 'APPROVED', 'IMPLEMENTED',
  'VALIDATED', 'ACTIVE', 'DEPRECATED', 'BLOCKED',
];

// Transições permitidas (promoção exige evidência crescente).
const TRANSITIONS = {
  DISCOVERED: ['AUDITED', 'BLOCKED', 'DEPRECATED'],
  AUDITED: ['APPROVED', 'BLOCKED', 'DEPRECATED'],
  APPROVED: ['IMPLEMENTED', 'BLOCKED', 'DEPRECATED'],
  IMPLEMENTED: ['VALIDATED', 'BLOCKED', 'DEPRECATED'],
  VALIDATED: ['ACTIVE', 'BLOCKED', 'DEPRECATED'],
  ACTIVE: ['DEPRECATED', 'BLOCKED'],
  BLOCKED: ['DISCOVERED', 'AUDITED', 'DEPRECATED'],
  DEPRECATED: [],
};

const REQUIRED_FIELDS = [
  'name', 'category', 'description', 'status', 'docs_url',
  'credentials_required', 'permissions', 'limits', 'cost',
  'version', 'dependencies', 'tests', 'last_verified',
];

export function validateTool(tool) {
  const errors = [];
  if (!tool || typeof tool !== 'object') return ['tool deve ser objeto'];
  for (const f of REQUIRED_FIELDS) {
    if (tool[f] === undefined || tool[f] === null || tool[f] === '') {
      errors.push(`campo obrigatório ausente: ${f}`);
    }
  }
  if (tool.status && !STATUSES.includes(tool.status)) {
    errors.push(`status inválido: ${tool.status}`);
  }
  // ACTIVE exige integração e teste comprovados.
  if (tool.status === 'ACTIVE') {
    if (!tool.evidence?.integration) errors.push('ACTIVE exige evidence.integration');
    if (!tool.evidence?.test) errors.push('ACTIVE exige evidence.test');
  }
  if (tool.status === 'VALIDATED' && !tool.evidence?.test) {
    errors.push('VALIDATED exige evidence.test');
  }
  if (tool.status === 'IMPLEMENTED' && !tool.evidence?.integration) {
    errors.push('IMPLEMENTED exige evidence.integration');
  }
  // Segredos nunca no catálogo: só o NOME da credencial/secret.
  const serialized = JSON.stringify(tool);
  if (/(sk-[A-Za-z0-9]{10,}|sb_secret_|service_role\s*[:=]\s*\S+|ghp_[A-Za-z0-9]{10,})/.test(serialized)) {
    errors.push('possível segredo embutido no registro — proibido');
  }
  return errors;
}

export class ToolRegistry {
  constructor(tools = []) {
    this.tools = new Map();
    for (const t of tools) this.register(t);
  }

  register(tool) {
    const errors = validateTool(tool);
    if (errors.length) throw new Error(`registro inválido (${tool?.name}): ${errors.join('; ')}`);
    if (this.tools.has(tool.name)) throw new Error(`ferramenta duplicada: ${tool.name}`);
    this.tools.set(tool.name, { ...tool });
    return this.tools.get(tool.name);
  }

  get(name) { return this.tools.get(name) ?? null; }
  list() { return [...this.tools.values()]; }

  byCategory(category) { return this.list().filter((t) => t.category === category); }
  byStatus(status) { return this.list().filter((t) => t.status === status); }

  // Busca por capacidade: capabilities[] contém o termo (case-insensitive).
  byCapability(capability) {
    const q = capability.toLowerCase();
    return this.list().filter((t) =>
      (t.capabilities ?? []).some((c) => c.toLowerCase().includes(q)) ||
      t.description.toLowerCase().includes(q));
  }

  freeOnly() {
    return this.list().filter((t) => t.cost?.free_route === true && t.status !== 'BLOCKED');
  }

  transition(name, nextStatus, evidencePatch = {}) {
    const tool = this.get(name);
    if (!tool) throw new Error(`ferramenta desconhecida: ${name}`);
    const allowed = TRANSITIONS[tool.status] ?? [];
    if (!allowed.includes(nextStatus)) {
      throw new Error(`transição proibida: ${tool.status} -> ${nextStatus} (${name})`);
    }
    const candidate = {
      ...tool,
      status: nextStatus,
      evidence: { ...(tool.evidence ?? {}), ...evidencePatch },
      last_verified: new Date().toISOString().slice(0, 10),
    };
    const errors = validateTool(candidate);
    if (errors.length) throw new Error(`transição inválida (${name}): ${errors.join('; ')}`);
    this.tools.set(name, candidate);
    return candidate;
  }

  summary() {
    const counts = Object.fromEntries(STATUSES.map((s) => [s, 0]));
    for (const t of this.tools.values()) counts[t.status]++;
    return counts;
  }
}
