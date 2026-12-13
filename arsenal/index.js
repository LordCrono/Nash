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
import { registerTop5Adapters } from './adapters/top5.js';

export function createArsenal({ catalog = [], env = process.env, memoryEntries = [], top5 = {} } = {}) {
  const registry = new ToolRegistry(catalog);
  const memory = new OperationalMemory(memoryEntries);
  const orchestrator = new ToolOrchestrator({ registry, memory });
  orchestrator.registerAdapter(ffprobeAdapter());
  orchestrator.registerAdapter(loudnormMeasureAdapter());
  orchestrator.registerAdapter(sqliteAdapter());
  orchestrator.registerAdapter(supabaseAdapter({ env }));
  // Top 5 (MarkItDown/DuckDB/librosa/faster-whisper): job efêmero local
  // R$ 0 atrás do gate; Demucs não tem adaptador (licença dos pesos).
  registerTop5Adapters(orchestrator, top5);
  const capability = new CapabilityEngine(registry);
  const agents = new AgentEcosystem({ orchestrator });
  return { registry, memory, orchestrator, capability, agents };
}
