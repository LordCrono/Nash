import test from "node:test";
import assert from "node:assert/strict";
import {
  createDefaultStudioGraph,
  normalizeStudioGraph,
  validateStudioGraph,
  connectStudioNodes,
  disconnectStudioNodes,
  buildStudioExecutionRequest,
} from "../public/studio-graph.js";

test("default visual studio graph connects Prompt to Motor to Output", () => {
  const graph = createDefaultStudioGraph();
  assert.deepEqual(validateStudioGraph(graph), { valid: true });
  assert.equal(graph.connections.length, 2);
});

test("visual studio refuses to execute a disconnected workflow", () => {
  const graph = createDefaultStudioGraph();
  const incomplete = disconnectStudioNodes(graph, "engine", "output");
  const result = buildStudioExecutionRequest(incomplete, {
    prompt: "Skatista em uma rua futurista",
    engine: "auto",
  });
  assert.equal(result.valid, false);
  assert.match(result.error, /Fluxo incompleto/);
});

test("visual studio only accepts the intended directed node connections", () => {
  const graph = createDefaultStudioGraph();
  const invalid = connectStudioNodes(graph, "output", "prompt");
  assert.match(invalid.error, /incompatível/);
  assert.equal(validateStudioGraph(graph).valid, true);
});

test("reconnecting a node replaces its previous input without duplicate edges", () => {
  const graph = createDefaultStudioGraph();
  const result = connectStudioNodes(graph, "prompt", "engine");
  assert.equal(result.error, undefined);
  assert.equal(result.graph.connections.filter(edge => edge.to === "engine").length, 1);
  assert.deepEqual(validateStudioGraph(result.graph), { valid: true });
});

test("studio execution request trims prompt and preserves selected engine", () => {
  const result = buildStudioExecutionRequest(createDefaultStudioGraph(), {
    prompt: "  Capa de álbum hip-hop cinematográfica  ",
    engine: "comfyui",
  });
  assert.equal(result.valid, true);
  assert.deepEqual(result.request, {
    prompt: "Capa de álbum hip-hop cinematográfica",
    engine: "comfyui",
  });
});

test("studio rejects empty prompts, unsupported engines and oversized prompts", () => {
  const graph = createDefaultStudioGraph();
  assert.equal(buildStudioExecutionRequest(graph, { prompt: " ", engine: "auto" }).valid, false);
  assert.equal(buildStudioExecutionRequest(graph, { prompt: "x", engine: "unknown" }).valid, false);
  assert.equal(buildStudioExecutionRequest(graph, { prompt: "x".repeat(2049), engine: "auto" }).valid, false);
});

test("saved studio layout is normalized without retaining prompt text or arbitrary fields", () => {
  const graph = normalizeStudioGraph({
    nodes: [
      { id: "prompt", x: -50, y: 60, prompt: "do not persist" },
      { id: "engine", x: 99999, y: 70 },
      { id: "output", x: 600, y: 99999 },
      { id: "unknown", x: 10, y: 10 },
    ],
    connections: [
      { from: "prompt", to: "engine" },
      { from: "engine", to: "output" },
      { from: "output", to: "prompt" },
    ],
    secret: "ignored",
  });
  assert.deepEqual(graph.nodes.map(({ id, x, y }) => ({ id, x, y })), [
    { id: "prompt", x: 0, y: 60 },
    { id: "engine", x: 640, y: 70 },
    { id: "output", x: 600, y: 180 },
  ]);
  assert.equal(graph.connections.length, 2);
  assert.equal("prompt" in graph.nodes[0], false);
  assert.equal("secret" in graph, false);
});

test("studio graph validation rejects missing or duplicate nodes", () => {
  const graph = createDefaultStudioGraph();
  assert.equal(validateStudioGraph({ ...graph, nodes: graph.nodes.slice(1) }).valid, false);
  assert.equal(validateStudioGraph({ ...graph, nodes: [...graph.nodes, graph.nodes[0]] }).valid, false);
});
