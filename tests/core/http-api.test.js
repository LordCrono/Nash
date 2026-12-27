import test from "node:test";
import assert from "node:assert/strict";
import { handleCoreMissionApi } from "../../src/core/http-api.js";

function request(path, method = "GET", body) {
  return new Request("https://nash.test" + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function coreFixture() {
  const stored = new Map();
  const calls = [];
  const core = {
    missions: {
      async create(input, options) {
        const mission = { missionId: input.missionId || "m-1", objective: input.objective, status: "planning" };
        stored.set(mission.missionId, mission);
        calls.push(["create", options]);
        return mission;
      },
      async get(id) { return stored.get(id) || null; },
      async list() { return [...stored.values()]; },
    },
    agents: {
      async run(id, options) {
        calls.push(["run", id, options]);
        return { envelope: stored.get(id), executed: 1 };
      },
    },
  };
  return { core, calls };
}

test("GET list returns only CORE mission service results", async () => {
  const { core } = coreFixture();
  const response = await handleCoreMissionApi(request("/api/core/missions"), new URL("https://nash.test/api/core/missions"), core);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).missions, []);
});

test("POST creates a persisted envelope without scheduling or executing", async () => {
  const { core, calls } = coreFixture();
  const url = new URL("https://nash.test/api/core/missions");
  const response = await handleCoreMissionApi(request("/api/core/missions", "POST", { objective: "Auditar" }), url, core);
  assert.equal(response.status, 201);
  assert.equal(calls[0][0], "create");
  assert.deepEqual(calls[0][1], { schedule: false });
  assert.equal((await response.json()).execution, "not_started");
});

test("GET mission returns 404 when absent", async () => {
  const { core } = coreFixture();
  const url = new URL("https://nash.test/api/core/missions/missing");
  const response = await handleCoreMissionApi(request("/api/core/missions/missing"), url, core);
  assert.equal(response.status, 404);
});

test("POST run requires explicit execution consent", async () => {
  const { core, calls } = coreFixture();
  const url = new URL("https://nash.test/api/core/missions/m-1/run");
  const response = await handleCoreMissionApi(request("/api/core/missions/m-1/run", "POST", {}), url, core);
  assert.equal(response.status, 403);
  assert.equal(calls.length, 0);
});

test("POST run enforces bounded parallelism and step limits", async () => {
  const { core, calls } = coreFixture();
  const url = new URL("https://nash.test/api/core/missions/m-1/run");
  const response = await handleCoreMissionApi(request("/api/core/missions/m-1/run", "POST", {
    approveExecution: true, maxSteps: 33, maxParallel: 1,
  }), url, core);
  assert.equal(response.status, 400);
  assert.equal(calls.length, 0);
});

test("POST run dispatches only within bounded explicit options", async () => {
  const { core, calls } = coreFixture();
  const url = new URL("https://nash.test/api/core/missions/m-1/run");
  const response = await handleCoreMissionApi(request("/api/core/missions/m-1/run", "POST", {
    approveExecution: true, maxSteps: 12, maxParallel: 2,
  }), url, core);
  assert.equal(response.status, 200);
  assert.deepEqual(calls[0], ["run", "m-1", { maxSteps: 12, maxParallel: 2 }]);
});

test("unsupported methods and malformed paths fail closed", async () => {
  const { core } = coreFixture();
  const method = await handleCoreMissionApi(request("/api/core/missions", "DELETE"), new URL("https://nash.test/api/core/missions"), core);
  const path = await handleCoreMissionApi(request("/api/core/missions/a/b/c"), new URL("https://nash.test/api/core/missions/a/b/c"), core);
  assert.equal(method.status, 405);
  assert.equal(path.status, 404);
});

test("GET mission accepts CORE IDs containing a colon", async () => {
  const { core } = coreFixture();
  await core.missions.create({ missionId: "task:1", objective: "Teste" }, { schedule: false });
  const url = new URL("https://nash.test/api/core/missions/task:1");
  const response = await handleCoreMissionApi(request("/api/core/missions/task:1"), url, core);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).mission.missionId, "task:1");
});

test("POST rejects bodies above the streaming byte limit", async () => {
  const { core, calls } = coreFixture();
  const path = "/api/core/missions";
  const response = await handleCoreMissionApi(new Request("https://nash.test" + path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ objective: "x".repeat(25_000) }),
  }), new URL("https://nash.test" + path), core);
  assert.equal(response.status, 413);
  assert.equal(calls.length, 0);
});

test("mission API redacts credentials from creation and execution errors", async () => {
  const { core } = coreFixture();
  core.missions.create = async () => { throw new Error("Provider rejected api_key=sk-abcdefghijklmnopqrstuvwxyz123456"); };
  const createUrl = new URL("https://nash.test/api/core/missions");
  const createResponse = await handleCoreMissionApi(
    request("/api/core/missions", "POST", { objective: "Auditar" }),
    createUrl,
    core,
  );
  const createPayload = await createResponse.json();
  assert.equal(createResponse.status, 400);
  assert.doesNotMatch(createPayload.error, /sk-abcdefghijklmnopqrstuvwxyz123456/);
  assert.match(createPayload.error, /REDACTED/);

  core.agents.run = async () => { throw new Error("Upstream failed: Bearer eyJabcdefghijk.abcdefghijk.abcdefghijk"); };
  const runUrl = new URL("https://nash.test/api/core/missions/m-1/run");
  const runResponse = await handleCoreMissionApi(
    request("/api/core/missions/m-1/run", "POST", { approveExecution: true }),
    runUrl,
    core,
  );
  const runPayload = await runResponse.json();
  assert.equal(runResponse.status, 409);
  assert.doesNotMatch(runPayload.error, /eyJabcdefghijk/);
  assert.match(runPayload.error, /REDACTED/);
});

test("mission API safely falls back for hostile error message accessors", async () => {
  const { core } = coreFixture();
  const hostile = {};
  Object.defineProperty(hostile, "message", {
    get() { throw new Error("getter leaked api_key=sk-abcdefghijklmnopqrstuvwxyz123456"); },
  });
  core.missions.create = async () => { throw hostile; };

  const path = "/api/core/missions";
  const response = await handleCoreMissionApi(
    request(path, "POST", { objective: "Auditar" }),
    new URL("https://nash.test" + path),
    core,
  );
  const payload = await response.json();
  assert.equal(response.status, 400);
  assert.equal(payload.error, "Não foi possível criar a missão.");
  assert.doesNotMatch(payload.error, /sk-abcdefghijklmnopqrstuvwxyz123456/);
});

test("mission API does not coerce non-string provider error messages", async () => {
  const { core } = coreFixture();
  const hostileMessage = { toString() { throw new Error("must not be called"); } };
  core.missions.create = async () => { throw { message: hostileMessage }; };

  const path = "/api/core/missions";
  const response = await handleCoreMissionApi(
    request(path, "POST", { objective: "Auditar" }),
    new URL("https://nash.test" + path),
    core,
  );
  const payload = await response.json();
  assert.equal(response.status, 400);
  assert.equal(payload.error, "Não foi possível criar a missão.");
});

