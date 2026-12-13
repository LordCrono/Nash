// Gate de autorização (contrato): somente ferramentas autorizadas/aprovadas
// podem executar. DISCOVERED/BLOCKED/AUDITED sem aprovação são recusadas.
// Integrado ao módulo em 2026-12-13 (autorização do dono): top5.js consulta
// este gate a cada execução e o Orchestrator real só lista VALIDATED/ACTIVE
// com rota gratuita verificada — provado em tests/top5-adapters.test.js.
import { readFileSync } from 'node:fs';

const manifest = JSON.parse(readFileSync(new URL('./authorized-tools.json', import.meta.url), 'utf8'));
const authorized = new Map(manifest.authorized.map((t) => [t.id, t]));
const blocked = new Map(manifest.blocked.map((t) => [t.id, t]));

export function assertExecutable(tool) {
  if (!tool || typeof tool.id !== 'string') throw new Error('ferramenta sem id recusada');
  if (blocked.has(tool.id)) throw new Error(`BLOCKED: ${tool.id} — ${blocked.get(tool.id).reason}`);
  const entry = authorized.get(tool.id);
  if (!entry) throw new Error(`NÃO AUTORIZADA: ${tool.id} (status ${tool.status ?? 'desconhecido'}) exige auditoria e autorização`);
  if (!['APPROVED', 'IMPLEMENTED', 'VALIDATED', 'ACTIVE'].includes(tool.status)) {
    throw new Error(`NÃO AUTORIZADA: ${tool.id} em status ${tool.status}`);
  }
  if (tool.version && tool.version !== entry.version) {
    throw new Error(`VERSÃO NÃO VALIDADA: ${tool.id} ${tool.version} != ${entry.version} fixada`);
  }
  return entry;
}
