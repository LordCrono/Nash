export const NASH_CHECKPOINT_TRUNCATED_KEY = "__nashCheckpointTruncated";

const SENSITIVE_CHECKPOINT_KEY = /(?:datauri|binary|audioBytes|secret|password|credential|access[_-]?token|refresh[_-]?token|api[_-]?key|authorization)/i;

function truncatedMarker() {
  return { [NASH_CHECKPOINT_TRUNCATED_KEY]: true };
}

export function isNashCheckpointTruncatedMarker(value) {
  return Boolean(value && typeof value === "object" && value[NASH_CHECKPOINT_TRUNCATED_KEY] === true);
}

export function containsNashCheckpointTruncation(value, seen = new WeakSet()) {
  if (!value || typeof value !== "object") return false;
  if (isNashCheckpointTruncatedMarker(value)) return true;
  if (seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some(item => containsNashCheckpointTruncation(item, seen));
}

export function compactCheckpointValue(value, depth = 0) {
  const seen = new WeakSet();
  const compact = (item, currentDepth) => {
    if (typeof item === "string") return item.length > 100 ? truncatedMarker() : item;
    if (Array.isArray(item)) {
      if (item.length > 2 || seen.has(item)) return truncatedMarker();
      seen.add(item);
      const values = item.map(entry => compact(entry, currentDepth + 1));
      return values.some(isNashCheckpointTruncatedMarker) ? truncatedMarker() : values;
    }
    if (!item || typeof item !== "object") return item;
    const planningStages = Array.isArray(item.steps) ? item.steps : Array.isArray(item.stages) ? item.stages : null;
    if (!Array.isArray(item) && currentDepth <= 1 && planningStages &&
        (typeof item.intent === "string" || typeof item.objective === "string" || typeof item.engine === "string")) {
      const compactStages = planningStages.slice(0, 2).map(step => ({
        ...(typeof step.title === "string" ? { title: step.title.slice(0, 80) } : {}),
        ...(typeof step.state === "string" ? { state: step.state } : {}),
        ...(typeof step.status === "string" ? { status: step.status } : {}),
        ...(typeof step.id === "string" ? { id: step.id.slice(0, 80) } : {}),
      }));
      return {
        ...(typeof item.status === "string" ? { status: item.status } : {}),
        ...(typeof item.engine === "string" ? { engine: item.engine.slice(0, 80) } : {}),
        ...(typeof item.intent === "string" ? { intent: item.intent.slice(0, 120) } : {}),
        ...(typeof item.objective === "string" ? { objective: item.objective.slice(0, 120) } : {}),
        ...(typeof item.mode === "string" ? { mode: item.mode.slice(0, 60) } : {}),
        ...(typeof item.route === "string" ? { route: item.route.slice(0, 60) } : {}),
        ...(Array.isArray(item.steps) ? { steps: compactStages } : { stages: compactStages }),
      };
    }
    if (isNashCheckpointTruncatedMarker(item) || seen.has(item) || currentDepth >= 2) return truncatedMarker();
    const prototype = Object.getPrototypeOf(item);
    if (prototype !== Object.prototype && prototype !== null) return truncatedMarker();
    seen.add(item);
    const entries = Object.entries(item);
    if (entries.length > 4 || entries.some(([key]) => SENSITIVE_CHECKPOINT_KEY.test(key))) return truncatedMarker();
    const result = {};
    for (const [key, entry] of entries) {
      const compacted = compact(entry, currentDepth + 1);
      if (isNashCheckpointTruncatedMarker(compacted)) return truncatedMarker();
      result[key] = compacted;
    }
    return result;
  };
  return compact(value, depth);
}
