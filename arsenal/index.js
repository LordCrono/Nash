// Composition root do Arsenal (isolado — sem wiring no runtime/PWA nesta
// etapa, por coordenação com a Operação Resgate). Monta Registry,
// Orchestrator, Capability Engine, agentes e memória com os adaptadores
// locais testáveis sem custo. Supabase entra fail-closed (sem env, erro
// claro; nunca rede sem configuração).
import { ToolRegistry } from './registry/registry.js';
import { ToolOrchestrator } from './orchestrator/orchestrator.js';
import { CapabilityEngine } from './capability/capability-engine.js';
import { AgentEcosystem } from './agents/specialized-agents.js';
import { OperationalMemory } from './memory/operational-memory.js';
import { ffprobeAdapter, loudnormMeasureAdapter, sqliteAdapter } from './adapter/local-tools.js';
import { supabaseAdapter } from './adapter/supabase-adapter.js';

export function createArsenal({ catalog = [], env = process.env, memoryEntries = [] } = {}) {
  const registry = new ToolRegistry(catalog);
  const memory = new OperationalMemory(memoryEntries);
  const orchestrator = new ToolOrchestrator({ registry, memory });
  orchestrator.registerAdapter(ffprobeAdapter());
  orchestrator.registerAdapter(loudnormMeasureAdapter());
  orchestrator.registerAdapter(sqliteAdapter());
  orchestrator.registerAdapter(supabaseAdapter({ env }));
  const capability = new CapabilityEngine(registry);
  const agents = new AgentEcosystem({ orchestrator });
  return { registry, memory, orchestrator, capability, agents };
}
