// App Builder — pipeline fim a fim.
//
// prompt (linguagem natural)
//   → generateApp (src/app-builder/generator.js)
//   → validateHtmlDocument (camada local)
//   → validateAppInSandbox (code.sandbox existente — nunca pulada)
//   → library.writetext via executionRuntime do container Core (adapta
//     dispatchTool, src/tool-runtime.js — nunca reimplementado; o limite
//     de 4 KB e os MIME de texto vêm de lá)
//   → read-back via readAssetText (prova de que o que foi salvo é o que foi
//     gerado) → URL servida por src/app-builder/serve.js
//
// Cada estágio que falha retorna { ok: false, stage, error } — sem exceções
// vazadas e sem "sucesso" parcial. Sem LOADER ou sem R2 o pipeline falha
// honestamente no estágio correspondente.

import { readAssetText } from "../assets.js";
import { dispatchTool } from "../tool-runtime.js";
import { createCoreContainer } from "../core/index.js";
import { generateApp } from "./generator.js";
import { validateHtmlDocument, validateAppInSandbox } from "./validate.js";
import { appBuilderAssetUrl } from "./serve.js";

/* F4 lote 5 (D4) — container local com cache por identidade de `env`,
 * mesmo desenho do getCoreContainer de src/index.js. A assinatura de
 * buildAndSaveApp(env, prompt) não muda (o chamador é da frente F5).
 * Falha de construção é não-fatal: devolve null e o pipeline cai de volta
 * para o dispatchTool cru (§5.8). */
let pipelineCoreContainer = null;
let pipelineCoreContainerEnv = null;
let pipelineCoreContainerFailed = false;

function getPipelineCoreContainer(env) {
  if (pipelineCoreContainer && pipelineCoreContainerEnv === env) return pipelineCoreContainer;
  if (pipelineCoreContainerFailed && pipelineCoreContainerEnv === env) return null;
  try {
    pipelineCoreContainer = createCoreContainer({ env });
    pipelineCoreContainerEnv = env;
    pipelineCoreContainerFailed = false;
    return pipelineCoreContainer;
  } catch (error) {
    pipelineCoreContainer = null;
    pipelineCoreContainerEnv = env;
    pipelineCoreContainerFailed = true;
    console.error("NASH pipeline core container failed to initialize:", error);
    return null;
  }
}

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

  /* F4 lote 5 (D4): o executor passa a ter buildNashPlan/probeComputePlan
   * ligados na construção — antes eram `undefined` nesta chamada. Mudança
   * latente documentada: inofensiva p/ library.writetext (não usa essas
   * deps); se o pipeline um dia despachar outra ferramenta, o comportamento
   * pode diferir do antigo. Assinatura (env, prompt) intacta. */
  const core = getPipelineCoreContainer(env);
  const saved = core
    ? await core.executionRuntime.execute(
        { toolId: "library.writetext", input: { name, mimeType: "text/plain", content: html } },
        { env },
      )
    : await dispatchTool(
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
