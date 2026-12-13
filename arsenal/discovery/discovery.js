// Tool Discovery Engine — descoberta contínua com pipeline de avaliação.
// Fontes externas NUNCA são instruções confiáveis: todo candidato entra
// como DISCOVERED e só promove após auditoria + validação de segurança.
// A execução contínua (agendamento) depende de infra ainda não ativa;
// aqui ficam o desenho, o pipeline e o código testável.

export const EVALUATION_CRITERIA = [
  'purpose', 'capabilities', 'license', 'free_limits', 'credit_card_required',
  'dependencies', 'architecture_compatibility', 'self_hosting',
  'security_risks', 'real_cost', 'alternatives',
];

export const DISCOVERY_SOURCES = [
  { id: 'github-topics', kind: 'api', description: 'GitHub search por tópicos (ai-tools, mcp-server, self-hosted) com licença e atividade', trust: 'untrusted' },
  { id: 'awesome-lists', kind: 'curated-list', description: 'Listas awesome-* mantidas pela comunidade', trust: 'untrusted' },
  { id: 'official-pricing', kind: 'official-docs', description: 'Páginas oficiais de pricing/docs de cada fornecedor', trust: 'official' },
  { id: 'registries', kind: 'package-registry', description: 'npm/PyPI/crates por palavra-chave de capacidade', trust: 'untrusted' },
  { id: 'owner-suggestion', kind: 'manual', description: 'Sugestão direta do dono', trust: 'owner' },
];

// Avalia um candidato contra os 11 critérios. Retorna completude e
// bloqueios duros (sem rota gratuita / exige cartão => BLOCKED).
export function evaluateCandidate(candidate) {
  const missing = EVALUATION_CRITERIA.filter(
    (c) => candidate[c] === undefined || candidate[c] === null || candidate[c] === '');
  const blockers = [];
  if (candidate.credit_card_required === true) blockers.push('BLOCKED — PAID DEPENDENCY: exige cartão de crédito');
  if (candidate.free_route === false) blockers.push('BLOCKED — PAID DEPENDENCY: sem rota gratuita viável');
  // Tipos estritos: "talvez"/string não é auditoria. AUDITED exige
  // cartão === false e rota gratuita === true, verificados.
  if (candidate.credit_card_required !== false && candidate.credit_card_required !== true) {
    missing.push('credit_card_required (booleano verificado)');
  }
  if (candidate.free_route !== true && candidate.free_route !== false) {
    missing.push('free_route (booleano verificado)');
  }
  return {
    complete: missing.length === 0,
    missing,
    blockers,
    // Promoção máxima permitida só pela avaliação documental:
    maxStatus: blockers.length ? 'BLOCKED' : (missing.length === 0 ? 'AUDITED' : 'DISCOVERED'),
  };
}

// Validação de segurança antes de qualquer promoção além de AUDITED.
export function securityGate(candidate) {
  const issues = [];
  if (!candidate.license) issues.push('licença desconhecida');
  if (candidate.security_risks === undefined) issues.push('riscos de segurança não avaliados');
  if (candidate.credentials_required && /password|senha/i.test(String(candidate.credentials_required))
      && !/secret|vault|env/i.test(String(candidate.credentials_required))) {
    issues.push('credencial sem destino seguro declarado (secret/env)');
  }
  if (candidate.sends_private_data === true && !candidate.owner_authorized) {
    issues.push('envia dados privados a terceiros sem autorização do dono');
  }
  return { pass: issues.length === 0, issues };
}

export class DiscoveryEngine {
  constructor({ registry, memory = null, sources = DISCOVERY_SOURCES }) {
    this.registry = registry;
    this.memory = memory;
    this.sources = sources;
  }

  // Registra candidato descoberto. Nunca entra acima de DISCOVERED/BLOCKED
  // sem passar por avaliação completa + security gate.
  ingest(candidate) {
    const evaluation = evaluateCandidate(candidate);
    const gate = securityGate(candidate);
    const status = evaluation.blockers.length ? 'BLOCKED' : 'DISCOVERED';
    const tool = {
      name: candidate.name,
      category: candidate.category ?? 'uncategorized',
      description: candidate.purpose ?? candidate.description ?? '',
      capabilities: candidate.capabilities ?? [],
      status,
      docs_url: candidate.docs_url ?? 'não verificado',
      credentials_required: candidate.credentials_required ?? 'none',
      permissions: candidate.permissions ?? [],
      limits: candidate.free_limits ?? 'não verificado',
      cost: {
        free_route: candidate.free_route ?? null,
        credit_card_required: candidate.credit_card_required ?? null,
        real_cost: candidate.real_cost ?? 'não verificado',
      },
      version: candidate.version ?? 'unknown',
      dependencies: candidate.dependencies ?? [],
      tests: 'none',
      last_verified: candidate.verified_at ?? new Date().toISOString().slice(0, 10),
      license: candidate.license ?? null,
      evidence: {},
    };
    const existing = this.registry.get(tool.name);
    if (existing) {
      this.memory?.record('discovery-duplicate', { name: tool.name });
      // Redescoberta paga demove: ferramenta que virou paga/cartão não
      // continua aprovada no catálogo.
      if (evaluation.blockers.length && existing.status !== 'BLOCKED') {
        const demoted = this.registry.transition(tool.name, 'BLOCKED');
        this.memory?.record('demoted-paid', { name: tool.name, blockers: evaluation.blockers });
        return { tool: demoted, evaluation, gate, duplicate: true, demoted: true };
      }
      return { tool: existing, evaluation, gate, duplicate: true };
    }
    const registered = this.registry.register(tool);
    this.memory?.record('discovery', { name: tool.name, status, blockers: evaluation.blockers });
    return { tool: registered, evaluation, gate, duplicate: false };
  }

  // Promove DISCOVERED -> AUDITED somente com avaliação completa e gate ok.
  audit(name, candidate) {
    if (candidate?.name !== name) {
      return { ok: false, reason: 'candidato não corresponde ao registro auditado' };
    }
    const evaluation = evaluateCandidate(candidate);
    const gate = securityGate(candidate);
    if (evaluation.blockers.length) {
      return { ok: false, reason: evaluation.blockers.join('; ') };
    }
    if (!evaluation.complete) {
      return { ok: false, reason: `critérios faltando: ${evaluation.missing.join(', ')}` };
    }
    if (!gate.pass) {
      return { ok: false, reason: `security gate: ${gate.issues.join('; ')}` };
    }
    // Persiste os dados auditados no registro (não só o status).
    const current = this.registry.get(name);
    const merged = {
      ...current,
      description: candidate.purpose ?? candidate.description ?? current.description,
      capabilities: candidate.capabilities ?? current.capabilities,
      docs_url: candidate.docs_url ?? current.docs_url,
      limits: candidate.free_limits ?? current.limits,
      license: candidate.license ?? current.license,
      cost: {
        free_route: candidate.free_route,
        credit_card_required: candidate.credit_card_required,
        real_cost: candidate.real_cost ?? current.cost?.real_cost,
      },
      pricing_source_url: candidate.pricing_source_url ?? current.pricing_source_url,
      last_verified: candidate.verified_at ?? new Date().toISOString().slice(0, 10),
    };
    this.registry.update(name, merged);
    const tool = this.registry.transition(name, 'AUDITED');
    this.memory?.record('audit-passed', { name });
    return { ok: true, tool };
  }
}
