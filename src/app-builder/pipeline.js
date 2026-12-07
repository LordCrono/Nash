// App Builder — pipeline fim a fim.
//
// prompt (linguagem natural)
//   → generateApp (src/app-builder/generator.js)
//   → validateHtmlDocument (camada local)
//   → validateAppInSandbox (code.sandbox existente — nunca pulada)
//   → library.writetext via dispatchTool (src/tool-runtime.js — nunca
//     reimplementado; o limite de 4 KB e os MIME de texto vêm de lá)
//   → read-back via readAssetText (prova de que o que foi salvo é o que foi
//     gerado) → URL servida por src/app-builder/serve.js
//
// Cada estágio que falha retorna { ok: false, stage, error } — sem exceções
// vazadas e sem "sucesso" parcial. Sem LOADER ou sem R2 o pipeline falha
// honestamente no estágio correspondente.

import { readAssetText } from "../assets.js";
import { dispatchTool } from "../tool-runtime.js";
import { generateApp } from "./generator.js";
import { validateHtmlDocument, validateAppInSandbox } from "./validate.js";
import { appBuilderAssetUrl } from "./serve.js";

export async function buildAndSaveApp(env, prompt) {
  const generated = generateApp(prompt);
  if (generated.error) {
    return { ok: false, stage: "generate", error: generated.error };
  }
  const { kind, title, name, html, bytes } = generated;

  const local = validateHtmlDocument(html);
  if (!local.valid) {
    return { ok: false, stage: "validate-local", error: "Validação local reprovou o aplicativo.", errors: local.errors, kind, title };
  }

  let sandbox;
  try {
    sandbox = await validateAppInSandbox(env, html);
  } catch (error) {
    return { ok: false, stage: "validate-sandbox", error: error instanceof Error ? error.message : "A validação na sandbox falhou.", kind, title };
  }
  if (!sandbox.valid) {
    return { ok: false, stage: "validate-sandbox", error: "A sandbox reprovou o aplicativo.", errors: sandbox.errors, kind, title, sandbox };
  }

  const saved = await dispatchTool(
    { toolId: "library.writetext", input: { name, mimeType: "text/plain", content: html } },
    { env },
  );
  if (saved.status !== "completed" || !saved.output || typeof saved.output.id !== "string") {
    return {
      ok: false, stage: "save",
      error: saved.error?.message || "O library.writetext não salvou o aplicativo.",
      kind, title, sandbox,
    };
  }
  const assetId = saved.output.id;

  const readBack = await readAssetText(env.NASH_R2, assetId);
  if (readBack.error || readBack.content !== html) {
    return {
      ok: false, stage: "read-back",
      error: readBack.error || "O conteúdo lido de volta difere do aplicativo gerado.",
      kind, title, sandbox, assetId,
    };
  }

  return {
    ok: true,
    kind,
    title,
    name,
    html,
    bytes,
    assetId,
    size: saved.output.size,
    url: appBuilderAssetUrl(assetId),
    sandbox,
    readBackVerified: true,
  };
}
