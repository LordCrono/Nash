export const STUDIO_NODE_WIDTH = 220;
export const STUDIO_NODE_HEIGHT = 240;
export const STUDIO_CANVAS_WIDTH = 860;
export const STUDIO_CANVAS_HEIGHT = 420;

const DEFAULT_NODES = Object.freeze([
  { id: "prompt", x: 24, y: 52 },
  { id: "engine", x: 320, y: 52 },
  { id: "output", x: 616, y: 52 },
]);
const ALLOWED_CONNECTIONS = new Set(["prompt:engine", "engine:output"]);
const ALLOWED_ENGINES = new Set(["auto", "flux", "comfyui"]);

export function createDefaultStudioGraph() {
  return {
    nodes: DEFAULT_NODES.map(node => ({ ...node })),
    connections: [
      { from: "prompt", to: "engine" },
      { from: "engine", to: "output" },
    ],
  };
}

function finitePosition(value, fallback, maximum) {
  return Number.isFinite(value) ? Math.max(0, Math.min(maximum, Math.round(value))) : fallback;
}

export function normalizeStudioGraph(value) {
  const fallback = createDefaultStudioGraph();
  if (!value || typeof value !== "object" || Array.isArray(value)) return fallback;
  const sourceNodes = Array.isArray(value.nodes) ? value.nodes : [];
  const nodes = fallback.nodes.map(defaultNode => {
    const candidate = sourceNodes.find(node => node && node.id === defaultNode.id);
    return {
      id: defaultNode.id,
      x: finitePosition(candidate?.x, defaultNode.x, STUDIO_CANVAS_WIDTH - STUDIO_NODE_WIDTH),
      y: finitePosition(candidate?.y, defaultNode.y, STUDIO_CANVAS_HEIGHT - STUDIO_NODE_HEIGHT),
    };
  });
  const connections = [];
  if (Array.isArray(value.connections)) {
    for (const edge of value.connections) {
      if (!edge || typeof edge !== "object" ||
          !ALLOWED_CONNECTIONS.has(String(edge.from) + ":" + String(edge.to))) continue;
      if (!connections.some(item => item.from === edge.from && item.to === edge.to)) {
        connections.push({ from: edge.from, to: edge.to });
      }
    }
  }
  return { nodes, connections };
}

export function validateStudioGraph(graph) {
  if (!graph || typeof graph !== "object" || !Array.isArray(graph.nodes) ||
      graph.nodes.length !== 3 || !Array.isArray(graph.connections)) {
    return { valid: false, error: "O fluxo precisa conter os nós Prompt, Motor e Saída." };
  }
  const ids = graph.nodes.map(node => node?.id);
  if (new Set(ids).size !== 3 || !["prompt", "engine", "output"].every(id => ids.includes(id))) {
    return { valid: false, error: "O fluxo contém nós ausentes ou duplicados." };
  }
  const seen = new Set();
  for (const edge of graph.connections) {
    const key = edge && String(edge.from) + ":" + String(edge.to);
    if (!ALLOWED_CONNECTIONS.has(key) || seen.has(key)) {
      return { valid: false, error: "Existe uma conexão inválida ou duplicada." };
    }
    seen.add(key);
  }
  if (!seen.has("prompt:engine") || !seen.has("engine:output")) {
    return { valid: false, error: "Fluxo incompleto. Conecte Prompt → Motor → Saída." };
  }
  return { valid: true };
}

export function connectStudioNodes(graph, from, to) {
  if (!ALLOWED_CONNECTIONS.has(String(from) + ":" + String(to))) {
    return { error: "Conexão incompatível. Use Prompt → Motor → Saída." };
  }
  const normalized = normalizeStudioGraph(graph);
  const connections = normalized.connections.filter(edge => edge.to !== to);
  connections.push({ from, to });
  return { graph: { ...normalized, connections } };
}

export function disconnectStudioNodes(graph, from, to) {
  const normalized = normalizeStudioGraph(graph);
  return {
    ...normalized,
    connections: normalized.connections.filter(edge => edge.from !== from || edge.to !== to),
  };
}

export function buildStudioExecutionRequest(graph, values = {}) {
  const validation = validateStudioGraph(graph);
  if (!validation.valid) return validation;
  const prompt = typeof values.prompt === "string" ? values.prompt.trim() : "";
  const engine = typeof values.engine === "string" ? values.engine : "auto";
  if (!prompt || prompt.length > 2048) {
    return { valid: false, error: "Descreva a imagem em até 2.048 caracteres." };
  }
  if (!ALLOWED_ENGINES.has(engine)) {
    return { valid: false, error: "Selecione um motor de imagem reconhecido." };
  }
  return { valid: true, request: { prompt, engine } };
}
