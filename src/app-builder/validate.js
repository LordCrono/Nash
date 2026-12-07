// App Builder — validação do HTML gerado, em duas camadas.
//
// Camada 1 (local, síncrona): validateHtmlDocument — checagens estruturais e
// de segurança sobre o documento: doctype, tags obrigatórias, tags balanceadas,
// nenhum recurso externo, nenhum código perigoso (eval, document.write,
// javascript:, handlers inline, script/iframe externos).
//
// Camada 2 (sandbox isolada): validateAppInSandbox — executa as mesmas
// checagens essenciais DENTRO do code.sandbox existente (src/sandbox.js,
// Cloudflare Dynamic Worker com rede desligada), reusando runIsolatedJavaScript.
// O código enviado à sandbox é gerado por buildSandboxValidationCode e inclui o
// HTML como literal JSON. Nada é executado no Worker principal.

import { runIsolatedJavaScript } from "../sandbox.js";
import { APP_BUILDER_MAX_HTML_BYTES } from "./generator.js";

const VOID_ELEMENTS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input", "link",
  "meta", "param", "source", "track", "wbr",
]);

const TAG_PATTERN = /<\/?([A-Za-z][A-Za-z0-9-]*)\b[^>]*\/?>/g;

function countTag(html, tag) {
  const pattern = new RegExp("<" + tag + "(\\s[^>]*)?>", "gi");
  return (html.match(pattern) || []).length;
}

// Retorna { valid, errors, checks }. Não lança para HTML malformado —
// malformação é um resultado de validação, não uma exceção.
export function validateHtmlDocument(html) {
  const errors = [];
  const checks = {};
  if (typeof html !== "string" || !html.trim()) {
    return { valid: false, errors: ["Documento vazio."], checks: { empty: true } };
  }
  const bytes = new TextEncoder().encode(html).byteLength;
  checks.bytes = bytes;
  if (bytes > APP_BUILDER_MAX_HTML_BYTES) {
    errors.push("Documento acima do limite de " + APP_BUILDER_MAX_HTML_BYTES + " bytes.");
  }
  const lower = html.toLowerCase();
  checks.doctype = /^<!doctype html>/i.test(html.trim());
  if (!checks.doctype) errors.push("Falta o doctype <!DOCTYPE html>.");
  for (const tag of ["html", "head", "body"]) {
    const open = countTag(html, tag);
    const close = (lower.match(new RegExp("</" + tag + "\\s*>", "g")) || []).length;
    checks[tag] = open === 1 && close === 1;
    if (!checks[tag]) errors.push("Tag <" + tag + "> deve aparecer exatamente uma vez, aberta e fechada.");
  }
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  checks.title = Boolean(titleMatch && titleMatch[1].trim());
  if (!checks.title) errors.push("Falta um <title> não vazio.");
  checks.charset = /<meta\s+[^>]*charset/i.test(html);
  if (!checks.charset) errors.push("Falta <meta charset>.");
  checks.script = /<script>([\s\S]+?)<\/script>/i.test(html);
  if (!checks.script) errors.push("Falta um bloco <script> inline não vazio.");

  // Tags balanceadas (pilha simples; elementos void não empilham).
  const stack = [];
  let balanced = true;
  let match;
  TAG_PATTERN.lastIndex = 0;
  while ((match = TAG_PATTERN.exec(html)) !== null) {
    const raw = match[0];
    const name = match[1].toLowerCase();
    if (name === "script" || name === "style") {
      // O conteúdo de <script>/<style> pode conter "<" — pula até o fechamento.
      const closeTag = "</" + name + ">";
      const closeAt = lower.indexOf(closeTag, TAG_PATTERN.lastIndex);
      if (closeAt < 0) { balanced = false; break; }
      TAG_PATTERN.lastIndex = closeAt + closeTag.length;
      continue;
    }
    if (raw.startsWith("</")) {
      if (stack.length === 0 || stack[stack.length - 1] !== name) { balanced = false; break; }
      stack.pop();
    } else if (!VOID_ELEMENTS.has(name) && !raw.endsWith("/>")) {
      stack.push(name);
    }
  }
  if (stack.length) balanced = false;
  checks.balanced = balanced;
  if (!balanced) errors.push("Tags HTML desbalanceadas.");

  checks.noExternalResources =
    !/<script[^>]+src\s*=/i.test(html) &&
    !/<link\b/i.test(html) &&
    !/\bsrc\s*=\s*["']https?:/i.test(html) &&
    !/\bhref\s*=\s*["']https?:/i.test(html) &&
    !/@import/i.test(html) &&
    !/url\(\s*["']?https?:/i.test(html);
  if (!checks.noExternalResources) errors.push("Recursos externos não são permitidos; o aplicativo deve ser standalone.");

  checks.noDangerousCode =
    !/\beval\s*\(/i.test(html) &&
    !/document\.write/i.test(html) &&
    !/javascript\s*:/i.test(html) &&
    !/<iframe/i.test(html) &&
    !/<object/i.test(html) &&
    !/<embed/i.test(html) &&
    !/<form[^>]+action\s*=/i.test(html) &&
    !/\son[a-z]+\s*=/i.test(html);
  if (!checks.noDangerousCode) errors.push("Código perigoso detectado (eval, document.write, javascript:, iframe, handler inline ou envio externo).");

  return { valid: errors.length === 0, errors, checks };
}

// Monta o código JavaScript enviado ao code.sandbox. Ele é compacto de
// propósito: o sandbox aceita no máximo 5.000 caracteres de código
// (src/sandbox.js MAX_CODE_CHARS) e o HTML já ocupa até 4.000 bytes.
// O snippet não usa console nem imports — só retorna o resultado.
export function buildSandboxValidationCode(html) {
  const literal = JSON.stringify(html);
  return "const h=" + literal + ";const e=[];const l=h.toLowerCase();"
    + "if(!/^<!doctype html>/i.test(h.trim()))e.push('doctype');"
    + "for(const t of['html','head','body']){const o=(l.match(new RegExp('<'+t+'(\\\\s[^>]*)?>','g'))||[]).length;"
    + "const c=(l.match(new RegExp('</'+t+'\\\\s*>','g'))||[]).length;if(o!==1||c!==1)e.push(t)}"
    + "if(!/<title>[\\s\\S]+?<\\/title>/i.test(h))e.push('title');"
    + "if(!/<meta\\s+[^>]*charset/i.test(h))e.push('charset');"
    + "if(!/<script>([\\s\\S]+?)<\\/script>/i.test(h))e.push('script');"
    + "const v=new Set(['area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr']);"
    + "const s=[];let ok=true;const r=/<\\/?([A-Za-z][A-Za-z0-9-]*)\\b[^>]*\\/?>/g;let m;"
    + "while((m=r.exec(h))!==null){const n=m[1].toLowerCase();const w=m[0];"
    + "if(n==='script'||n==='style'){const cl='</'+n+'>';const at=l.indexOf(cl,r.lastIndex);if(at<0){ok=false;break}r.lastIndex=at+cl.length;continue}"
    + "if(w.startsWith('</')){if(!s.length||s[s.length-1]!==n){ok=false;break}s.pop()}"
    + "else if(!v.has(n)&&!w.endsWith('/>'))s.push(n)}"
    + "if(s.length)ok=false;if(!ok)e.push('balance');"
    + "if(/<script[^>]+src\\s*=|<link\\b|\\bsrc\\s*=\\s*[\"']https?:|\\bhref\\s*=\\s*[\"']https?:|@import|url\\(\\s*[\"']?https?:/i.test(h))e.push('external');"
    + "if(/\\beval\\s*\\(|document\\.write|javascript\\s*:|<iframe|<object|<embed|<form[^>]+action\\s*=|\\son[a-z]+\\s*=/i.test(h))e.push('danger');"
    + "return{valid:e.length===0,errors:e,checks:{bytes:new TextEncoder().encode(h).byteLength}};";
}

// Executa a validação dentro do code.sandbox existente. Falha (lança) quando o
// binding LOADER não está configurado — a validação nunca é silenciosamente
// pulada. Retorna { sandbox, valid, errors, checks, logs }.
export async function validateAppInSandbox(env, html) {
  const code = buildSandboxValidationCode(html);
  if (code.length > 5000) {
    throw new Error("O código de validação excede o limite de 5.000 caracteres da sandbox.");
  }
  const output = await runIsolatedJavaScript(env, code);
  const result = output && output.result;
  if (!result || typeof result !== "object" || typeof result.valid !== "boolean") {
    throw new Error("A sandbox não retornou um resultado de validação válido.");
  }
  return {
    sandbox: output.executor || "cloudflare-dynamic-worker",
    isolation: output.isolation || "separate-worker",
    valid: result.valid,
    errors: Array.isArray(result.errors) ? result.errors : [],
    checks: result.checks || {},
    logs: Array.isArray(output.logs) ? output.logs : [],
  };
}
