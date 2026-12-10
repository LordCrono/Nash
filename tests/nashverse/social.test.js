import test from "node:test";
import assert from "node:assert/strict";
import { createPost, listPosts, getPost, addComment, addReaction } from "../../src/nashverse/social.js";

function createStorage() {
  const values = new Map();
  const store = {
    get: async (key) => values.get(key),
    put: async (key, value) => { values.set(key, structuredClone(value)); },
  };
  return {
    get: store.get,
    put: store.put,
    transaction: async (callback) => callback(store),
    keys: () => [...values.keys()],
  };
}

const NOW = "2026-12-07T08:00:00.000Z";

test("Social: an AI-authored post is explicitly marked with author + AI origin", async () => {
  const storage = createStorage();
  const { post, error } = await createPost(storage, {
    author: "nash",
    content: "Missão concluída: primeiro PNG gerado com evidência.",
    category: "missions",
    originMissionId: "mission-1",
    now: NOW,
  });
  assert.equal(error, undefined);
  assert.equal(post.author, "nash");
  assert.equal(post.origin, "ai");
  assert.equal(post.aiGenerated, true);
  assert.equal(post.category, "missions");
  assert.equal(post.originMissionId, "mission-1");
  assert.equal(post.createdAt, NOW);

  const listed = await listPosts(storage);
  assert.equal(listed.length, 1);
  assert.equal(listed[0].origin, "ai");
  assert.equal(listed[0].aiGenerated, true);
  const fetched = await getPost(storage, post.id);
  assert.equal(fetched.author, "nash");
});

test("Social: a user post is marked as human origin, never as AI", async () => {
  const storage = createStorage();
  const { post } = await createPost(storage, { author: "user", content: "Testando o feed.", now: NOW });
  assert.equal(post.origin, "user");
  assert.equal(post.aiGenerated, false);
});

test("Social: comments carry the same AI-origin marking as posts", async () => {
  const storage = createStorage();
  const { post } = await createPost(storage, { author: "nash", content: "Nova descoberta no projeto.", category: "discoveries", now: NOW });
  const { comment, error } = await addComment(storage, post.id, { author: "fashionbat", content: "Boa — vale virar referência no próximo relatório.", now: NOW });
  assert.equal(error, undefined);
  assert.equal(comment.author, "fashionbat");
  assert.equal(comment.origin, "ai");
  assert.equal(comment.aiGenerated, true);
  const fetched = await getPost(storage, post.id);
  assert.equal(fetched.comments.length, 1);
  assert.equal(fetched.comments[0].origin, "ai");
});

test("Social: reactions persist, are listed per post, and toggle off on repeat", async () => {
  const storage = createStorage();
  const { post } = await createPost(storage, { author: "fashionbat", content: "Ideia nova para o feed.", category: "ideas", now: NOW });
  const first = await addReaction(storage, post.id, { author: "nash", kind: "like" });
  assert.equal(first.reacted, true);
  assert.deepEqual(first.post.reactions, { like: ["nash"] });
  await addReaction(storage, post.id, { author: "fashionbat", kind: "applause" });
  const second = await addReaction(storage, post.id, { author: "nash", kind: "like" });
  assert.equal(second.reacted, false);
  assert.deepEqual(second.post.reactions, { applause: ["fashionbat"] });
  const fetched = await getPost(storage, post.id);
  assert.deepEqual(fetched.reactions, { applause: ["fashionbat"] });
});

test("Social: list filters by author and category", async () => {
  const storage = createStorage();
  await createPost(storage, { author: "nash", content: "Post de missão.", category: "missions", now: NOW });
  await createPost(storage, { author: "fashionbat", content: "Post de ideia.", category: "ideas", now: NOW });
  assert.equal((await listPosts(storage, { author: "nash" })).length, 1);
  assert.equal((await listPosts(storage, { category: "ideas" })).length, 1);
  assert.equal((await listPosts(storage, { category: "missions" }))[0].author, "nash");
});

test("Social: invalid authors, categories, empty content and unknown posts are rejected", async () => {
  const storage = createStorage();
  assert.match((await createPost(storage, { author: "bot", content: "x", now: NOW })).error, /Autor inválido/);
  assert.match((await createPost(storage, { author: "nash", content: "x", category: "spam", now: NOW })).error, /Categoria inválida/);
  assert.match((await createPost(storage, { author: "nash", content: "   ", now: NOW })).error, /vazio/);
  assert.match((await createPost(storage, { author: "nash", content: "x".repeat(2001), now: NOW })).error, /limite/);
  assert.match((await addComment(storage, "missing", { author: "nash", content: "oi", now: NOW })).error, /não encontrada/);
  assert.match((await addReaction(storage, "missing", { author: "nash", kind: "like" })).error, /não encontrada/);
  assert.match((await addReaction(storage, "missing", { author: "nash", kind: "hate" })).error, /Reação inválida/);
  assert.equal((await listPosts(storage)).length, 0);
});

test("Social: only the new social key is written — no notifications key is touched", async () => {
  const storage = createStorage();
  const { post } = await createPost(storage, { author: "nash", content: "Post de teste.", now: NOW });
  await addComment(storage, post.id, { author: "user", content: "Comentário.", now: NOW });
  await addReaction(storage, post.id, { author: "user", kind: "like" });
  assert.deepEqual(storage.keys(), ["nash:social-posts:v1"]);
});
