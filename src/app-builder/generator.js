// App Builder — geração determinística de aplicativos de uma única página.
//
// MVP (objetivo 5, NASH90s): uma descrição em linguagem natural vira UM arquivo
// HTML completo e standalone (CSS/JS inline, nenhum asset externo pago).
//
// A v1 é determinística e local: detecta a intenção do prompt e compõe a partir
// de modelos compactos embutidos. Não chama nenhum modelo, não gasta nada e não
// depende de rede. Geração por LLM é um passo futuro e exigiria aprovação para
// qualquer inferência paga — nunca silenciosa.
//
// Limite rígido: o aplicativo gerado precisa caber no library.writetext
// (texto UTF-8 de até 4 KB, ver src/assets.js MAX_TEXT_ASSET_BYTES). Os modelos
// são compactos de propósito; generateApp recusa qualquer saída acima do limite
// em vez de salvar um arquivo truncado.

export const APP_BUILDER_MAX_PROMPT_CHARS = 500;
export const APP_BUILDER_MAX_HTML_BYTES = 4000;

const KIND_KEYWORDS = [
  [/todo|tarefa|lista de|checklist|afazeres/i, "todo"],
  [/contador|contagem|contar/i, "counter"],
  [/nota|anota|lembrete/i, "notes"],
  [/calculadora|calcular|soma|conta/i, "calculator"],
];

const KIND_TITLES = {
  todo: "Lista de tarefas",
  counter: "Contador",
  notes: "Notas",
  calculator: "Calculadora",
  page: "Meu aplicativo",
};

export function detectAppKind(prompt) {
  if (typeof prompt !== "string") return "page";
  for (const [pattern, kind] of KIND_KEYWORDS) {
    if (pattern.test(prompt)) return kind;
  }
  return "page";
}

export function slugifyPrompt(prompt) {
  const slug = String(prompt || "")
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .split("-").filter(Boolean).slice(0, 5).join("-");
  return slug || "app";
}

function shell(title, style, body, script) {
  return "<!DOCTYPE html><html lang=\"pt-BR\"><head><meta charset=\"utf-8\">"
    + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
    + "<title>" + title + "</title><style>" + style + "</style></head>"
    + "<body>" + body + "<script>" + script + "</script></body></html>";
}

const BASE_STYLE = "body{font-family:system-ui,sans-serif;max-width:560px;margin:2rem auto;padding:0 1rem;background:#111;color:#eee}"
  + "h1{font-size:1.4rem}button{padding:.5rem .8rem;border:0;border-radius:6px;background:#7c5cff;color:#fff;cursor:pointer}"
  + "input,textarea{padding:.5rem;border:1px solid #555;border-radius:6px;background:#222;color:#eee}";

function buildTodoHtml(title) {
  const style = BASE_STYLE
    + "form{display:flex;gap:.5rem}form input{flex:1}ul{padding:0}li{display:flex;gap:.5rem;align-items:center;padding:.4rem 0;border-bottom:1px solid #333;list-style:none}"
    + ".done span{text-decoration:line-through;opacity:.6}.del{background:#a33}";
  const body = "<h1>" + title + "</h1>"
    + "<form id=f><input id=t placeholder=\"Nova tarefa\" required><button>Adicionar</button></form><ul id=l></ul>";
  const script = "const K=\"nash-todo-v1\";let items=JSON.parse(localStorage.getItem(K)||\"[]\");"
    + "const l=document.getElementById(\"l\");"
    + "function save(){localStorage.setItem(K,JSON.stringify(items))}"
    + "function render(){l.innerHTML=\"\";items.forEach((it,i)=>{const li=document.createElement(\"li\");"
    + "if(it.done)li.className=\"done\";"
    + "const c=document.createElement(\"input\");c.type=\"checkbox\";c.checked=it.done;"
    + "c.onchange=()=>{it.done=c.checked;save();render()};"
    + "const s=document.createElement(\"span\");s.textContent=it.text;"
    + "const d=document.createElement(\"button\");d.className=\"del\";d.textContent=\"Excluir\";"
    + "d.onclick=()=>{items.splice(i,1);save();render()};"
    + "li.append(c,s,d);l.append(li)})}"
    + "document.getElementById(\"f\").onsubmit=e=>{e.preventDefault();"
    + "const t=document.getElementById(\"t\");if(!t.value.trim())return;"
    + "items.push({text:t.value.trim(),done:false});t.value=\"\";save();render()};render()";
  return shell(title, style, body, script);
}

function buildCounterHtml(title) {
  const style = BASE_STYLE
    + ".row{display:flex;gap:.5rem;align-items:center}#v{font-size:2.5rem;min-width:4rem;text-align:center}";
  const body = "<h1>" + title + "</h1><div class=row>"
    + "<button id=m>−</button><span id=v>0</span><button id=p>+</button>"
    + "<button id=z>Zerar</button></div>";
  const script = "const K=\"nash-counter-v1\";let n=Number(localStorage.getItem(K)||0);"
    + "const v=document.getElementById(\"v\");"
    + "function show(){v.textContent=n;localStorage.setItem(K,String(n))}"
    + "document.getElementById(\"p\").onclick=()=>{n++;show()};"
    + "document.getElementById(\"m\").onclick=()=>{n--;show()};"
    + "document.getElementById(\"z\").onclick=()=>{n=0;show()};show()";
  return shell(title, style, body, script);
}

function buildNotesHtml(title) {
  const style = BASE_STYLE
    + "textarea{width:100%;min-height:8rem;box-sizing:border-box}ul{padding:0}li{list-style:none;padding:.4rem 0;border-bottom:1px solid #333;white-space:pre-wrap}";
  const body = "<h1>" + title + "</h1>"
    + "<textarea id=t placeholder=\"Escreva uma nota...\"></textarea><br><br>"
    + "<button id=s>Salvar nota</button><ul id=l></ul>";
  const script = "const K=\"nash-notes-v1\";let items=JSON.parse(localStorage.getItem(K)||\"[]\");"
    + "const l=document.getElementById(\"l\");"
    + "function render(){l.innerHTML=\"\";items.forEach((it,i)=>{const li=document.createElement(\"li\");"
    + "li.textContent=it;const d=document.createElement(\"button\");d.textContent=\"Excluir\";"
    + "d.onclick=()=>{items.splice(i,1);save();render()};li.append(document.createElement(\"br\"),d);l.append(li)})}"
    + "function save(){localStorage.setItem(K,JSON.stringify(items))}"
    + "document.getElementById(\"s\").onclick=()=>{const t=document.getElementById(\"t\");"
    + "if(!t.value.trim())return;items.push(t.value.trim());t.value=\"\";save();render()};render()";
  return shell(title, style, body, script);
}

function buildCalculatorHtml(title) {
  const style = BASE_STYLE
    + "#r{font-size:1.6rem;margin:.5rem 0;min-height:2rem}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:.4rem}"
    + ".grid button{background:#222}.grid button.op{background:#7c5cff}";
  const body = "<h1>" + title + "</h1><div id=r>0</div><div class=grid>"
    + ["7", "8", "9", "/", "4", "5", "6", "*", "1", "2", "3", "-", "0", ".", "C", "+"]
      .map(key => "<button data-k=\"" + key + "\">" + key + "</button>").join("")
    + "</div><br><button id=e class=op>= Calcular</button>";
  const script = "const r=document.getElementById(\"r\");let exp=\"\";"
    + "function show(){r.textContent=exp||\"0\"}"
    + "document.querySelectorAll(\"[data-k]\").forEach(b=>{b.onclick=()=>{"
    + "if(b.dataset.k===\"C\"){exp=\"\"}else{exp+=b.dataset.k}show()}});"
    + "document.getElementById(\"e\").onclick=()=>{"
    + "if(!/^[0-9+\\-*/. ]+$/.test(exp)||!exp)return;"
    + "const parts=exp.split(/([+\\-*/])/);let acc=Number(parts[0]);"
    + "if(!Number.isFinite(acc))return;"
    + "for(let i=1;i<parts.length;i+=2){const n=Number(parts[i+1]);if(!Number.isFinite(n))return;"
    + "if(parts[i]===\"+\")acc+=n;else if(parts[i]===\"-\")acc-=n;else if(parts[i]===\"*\")acc*=n;"
    + "else if(parts[i]===\"/\"){if(n===0)return;acc/=n}}"
    + "exp=String(Math.round(acc*1000000)/1000000);show()};show()";
  return shell(title, style, body, script);
}

function buildPageHtml(title) {
  const style = BASE_STYLE + "p{line-height:1.6;color:#ccc}#h{color:#fff}";
  const body = "<h1>" + title + "</h1>"
    + "<p>Este aplicativo foi gerado pelo NASH App Builder. Ele funciona offline, sem nenhum recurso externo.</p>"
    + "<p id=h></p><button id=b>Mostrar hora atual</button>";
  const script = "document.getElementById(\"b\").onclick=()=>{"
    + "document.getElementById(\"h\").textContent=new Date().toLocaleString(\"pt-BR\")};";
  return shell(title, style, body, script);
}

const BUILDERS = { todo: buildTodoHtml, counter: buildCounterHtml, notes: buildNotesHtml, calculator: buildCalculatorHtml, page: buildPageHtml };

export function buildAppHtml(kind, title) {
  const builder = BUILDERS[kind] || BUILDERS.page;
  return builder(title || KIND_TITLES[kind] || KIND_TITLES.page);
}

// Gera um aplicativo completo a partir de uma descrição em linguagem natural.
// Retorna { kind, title, name, html, bytes } ou { error } quando o prompt é
// inválido ou o aplicativo excederia o limite do library.writetext.
export function generateApp(prompt) {
  if (typeof prompt !== "string" || !prompt.trim()) {
    return { error: "Descreva o aplicativo que você quer criar." };
  }
  if (prompt.length > APP_BUILDER_MAX_PROMPT_CHARS) {
    return { error: "A descrição excede o limite de " + APP_BUILDER_MAX_PROMPT_CHARS + " caracteres." };
  }
  const kind = detectAppKind(prompt);
  const title = KIND_TITLES[kind];
  const html = buildAppHtml(kind, title);
  const bytes = new TextEncoder().encode(html).byteLength;
  if (bytes > APP_BUILDER_MAX_HTML_BYTES) {
    return { error: "O aplicativo gerado excede o limite de " + APP_BUILDER_MAX_HTML_BYTES + " bytes do armazenamento de texto." };
  }
  return { kind, title, name: slugifyPrompt(prompt) + ".html", html, bytes };
}
