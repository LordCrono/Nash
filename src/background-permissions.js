export const BACKGROUND_PERMISSION_IDS = Object.freeze([
  "google.drive.read",
  "google.gmail.read",
  "library.read",
  "media.status",
  "network.read",
  "repository.read",
]);

const BASE_BACKGROUND_TOOLS = Object.freeze([
  "core.plan",
  "delta.plan",
  "compute.inspect",
  "code.sandbox",
  "google.status",
]);

const TOOL_PERMISSION_REQUIREMENTS = Object.freeze({
  "delta.audit": "repository.read",
  "network.fetch": "network.read",
  "comfyui.status": "media.status",
  "video.status": "media.status",
  "library.list": "library.read",
  "library.read": "library.read",
  "library.readtext": "library.read",
  "google.gmail.search": "google.gmail.read",
  "google.drive.search": "google.drive.read",
});

export function normalizeBackgroundPermissions(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > BACKGROUND_PERMISSION_IDS.length) return null;

  const normalized = new Set();
  for (const permission of value) {
    if (typeof permission !== "string" || !BACKGROUND_PERMISSION_IDS.includes(permission)) return null;
    normalized.add(permission);
  }
  return [...normalized].sort();
}

export function getBackgroundToolAllowlist(value = []) {
  const permissions = normalizeBackgroundPermissions(value);
  if (permissions === null) {
    throw new Error("NASH_BACKGROUND_BLOCKED_AUTHORIZATION: permissões da missão são inválidas.");
  }

  const allowed = new Set(BASE_BACKGROUND_TOOLS);
  for (const [toolId, permission] of Object.entries(TOOL_PERMISSION_REQUIREMENTS)) {
    if (permissions.includes(permission)) allowed.add(toolId);
  }
  return allowed;
}
