/* NASHVERSE — Social Feed Engine (Fase 3).
 *
 * Posts, comments and reactions. Posts are born from REAL events (mission
 * results, discoveries, reports) — never invented filler to pad the feed
 * (auditoria Nashverse §1.3). Every post/comment carries:
 *
 *   - author: "nash" | "fashionbat" | "user" (the Duo author schema; the
 *     two assistants + the owner are the only publishers)
 *   - origin: "ai" | "user" and aiGenerated: true | false — AI authorship is
 *     explicit on every AI-authored record, never implied
 *   - originEventId / originMissionId when the post was born from a real
 *     event/mission (traceability)
 *
 * Store: ONE new key in the single NashMemory DO — nash:social-posts:v1 —
 * { posts: [...], version, updatedAt }. Comments and reactions are
 * sub-records of their post (same key, no second store). Media attachments
 * stay out of scope here: the R2 binding does not exist on the deploy, so
 * the feed is text + links to outputs that already exist.
 */

import { withStore, readRecord, writeRecord, isoNow, newId } from "./store.js";

export const SOCIAL_POSTS_KEY = "nash:social-posts:v1";
export const MAX_POSTS = 200;
export const MAX_COMMENTS_PER_POST = 100;
export const MAX_CONTENT_CHARS = 2000;
export const MAX_COMMENT_CHARS = 1000;

export const SOCIAL_AUTHORS = ["nash", "fashionbat", "user"];
export const SOCIAL_CATEGORIES = ["missions", "discoveries", "projects", "conversations", "updates", "ideas"];
export const REACTION_KINDS = ["like", "applause", "insight"];

export function isAiAuthor(author) {
  return author === "nash" || author === "fashionbat";
}

function emptySocialRecord() {
  return { posts: [], version: 0, updatedAt: null };
}

function validateContent(content, max) {
  if (typeof content !== "string" || !content.trim()) return "Conteúdo vazio.";
  if (content.length > max) return `Conteúdo acima do limite (${max} caracteres).`;
  return null;
}

function publicPost(post) {
  return { ...post, comments: [...post.comments], reactions: { ...post.reactions } };
}

/* Create a post. AI-authored posts are explicitly marked origin "ai" +
 * aiGenerated true, with the Duo author field. Returns { post } or { error }. */
export async function createPost(storage, { author, content, category = "updates", originEventId = null, originMissionId = null, now } = {}) {
  if (!SOCIAL_AUTHORS.includes(author)) return { error: `Autor inválido: ${author}.` };
  if (!SOCIAL_CATEGORIES.includes(category)) return { error: `Categoria inválida: ${category}.` };
  const contentError = validateContent(content, MAX_CONTENT_CHARS);
  if (contentError) return { error: contentError };
  const post = {
    id: newId(),
    author,
    origin: isAiAuthor(author) ? "ai" : "user",
    aiGenerated: isAiAuthor(author),
    content: content.trim(),
    category,
    originEventId: typeof originEventId === "string" ? originEventId : null,
    originMissionId: typeof originMissionId === "string" ? originMissionId : null,
    comments: [],
    reactions: {},
    createdAt: isoNow(now),
  };
  const saved = await withStore(storage, async (store) => {
    const record = await readRecord(store, SOCIAL_POSTS_KEY, emptySocialRecord());
    const posts = [post, ...record.posts].slice(0, MAX_POSTS);
    return writeRecord(store, SOCIAL_POSTS_KEY, { ...record, posts });
  });
  void saved;
  return { post };
}

export async function listPosts(storage, { author = null, category = null, limit = 20 } = {}) {
  const record = await readRecord(storage, SOCIAL_POSTS_KEY, emptySocialRecord());
  let posts = [...record.posts];
  if (author) posts = posts.filter((post) => post.author === author);
  if (category) posts = posts.filter((post) => post.category === category);
  return posts.slice(0, Math.max(1, Math.min(limit, MAX_POSTS))).map(publicPost);
}

export async function getPost(storage, postId) {
  const record = await readRecord(storage, SOCIAL_POSTS_KEY, emptySocialRecord());
  const post = record.posts.find((item) => item.id === postId);
  return post ? publicPost(post) : null;
}

/* Comment on a post. Same AI-origin marking as posts. */
export async function addComment(storage, postId, { author, content, now } = {}) {
  if (!SOCIAL_AUTHORS.includes(author)) return { error: `Autor inválido: ${author}.` };
  const contentError = validateContent(content, MAX_COMMENT_CHARS);
  if (contentError) return { error: contentError };
  const comment = {
    id: newId(),
    author,
    origin: isAiAuthor(author) ? "ai" : "user",
    aiGenerated: isAiAuthor(author),
    content: content.trim(),
    createdAt: isoNow(now),
  };
  const outcome = await withStore(storage, async (store) => {
    const record = await readRecord(store, SOCIAL_POSTS_KEY, emptySocialRecord());
    const index = record.posts.findIndex((item) => item.id === postId);
    if (index < 0) return { error: "Publicação não encontrada." };
    const post = record.posts[index];
    if (post.comments.length >= MAX_COMMENTS_PER_POST) return { error: "Limite de comentários atingido." };
    const updated = { ...post, comments: [...post.comments, comment] };
    const posts = record.posts.map((item, i) => (i === index ? updated : item));
    await writeRecord(store, SOCIAL_POSTS_KEY, { ...record, posts });
    return { comment, post: publicPost(updated) };
  });
  return outcome;
}

/* React to a post. One reaction per author per kind; calling again with the
 * same kind removes it (toggle). Returns { post, reacted } or { error }. */
export async function addReaction(storage, postId, { author, kind } = {}) {
  if (!SOCIAL_AUTHORS.includes(author)) return { error: `Autor inválido: ${author}.` };
  if (!REACTION_KINDS.includes(kind)) return { error: `Reação inválida: ${kind}.` };
  return withStore(storage, async (store) => {
    const record = await readRecord(store, SOCIAL_POSTS_KEY, emptySocialRecord());
    const index = record.posts.findIndex((item) => item.id === postId);
    if (index < 0) return { error: "Publicação não encontrada." };
    const post = record.posts[index];
    const authors = new Set(post.reactions[kind] || []);
    let reacted;
    if (authors.has(author)) {
      authors.delete(author);
      reacted = false;
    } else {
      authors.add(author);
      reacted = true;
    }
    const reactions = { ...post.reactions };
    if (authors.size) reactions[kind] = [...authors];
    else delete reactions[kind];
    const updated = { ...post, reactions };
    const posts = record.posts.map((item, i) => (i === index ? updated : item));
    await writeRecord(store, SOCIAL_POSTS_KEY, { ...record, posts });
    return { post: publicPost(updated), reacted };
  });
}
