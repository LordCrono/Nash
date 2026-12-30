// Ferramentas manuais assistidas no Studios: links oficiais,
// prompt pronto, importar resultado — sem API/scraping fingido.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const tools = require(path.join(root, 'nash-tools-manual.js'));

const EXPECTED = {
  snapgen: 'https://snapgen.ai/',
  wan: 'https://wan.video/',
  'meta-ai': 'https://www.meta.ai/',
  vibes: 'https://www.meta.ai/vibes',
  'music-fx': 'https://aitestkitchen.withgoogle.com/tools/music-fx',
  speechma: 'https://speechma.com/',
  edits: 'https://edits.instagram.com/',
  'ms-designer': 'https://designer.microsoft.com/',
  viralux: 'https://apps.apple.com/app/id6759961492',
  wispr: 'https://wisprflow.ai/',
  'nano-banana': 'https://gemini.google.com/',
  syntx: 'https://syntx.ai/pt-BR/tools',
  midjourney: 'https://www.midjourney.com/',
  comfyart: 'https://github.com/jtydhr88/ComfyArt',
  creativefield: 'https://creativefield.app/',
  ponytail: 'https://github.com/DietrichGebert/ponytail',
  gstack: 'https://github.com/garrytan/gstack',
  'claude-code-setup': 'https://github.com/anthropics/claude-plugins-official',
  superpowers: 'https://github.com/anthropics/claude-plugins-official',
  'arena-multi-modelo': 'https://github.com/elder-plinius/G0DM0D3',
  'btw-pergunta-lateral': 'https://code.claude.com/docs/en/interactive-mode',
  invidious: 'https://instances.invidious.io/',
  openmaic: 'https://github.com/THU-MAIC/OpenMAIC',
  'academic-research': 'https://github.com/Imbad0202/academic-research-skills',
  minimind: 'https://github.com/jingyaogong/minimind',
  lmarena: 'https://arena.ai/',
  'landing-honesta': 'https://lordcrono.github.io/Nash/',
  'ruflo-exercito': 'https://github.com/ruvnet/ruflo',
  'orquestrador-delegacao': 'https://lordcrono.github.io/Nash/',
  'ecc-equipe-completa': 'https://github.com/affaan-m/ECC',
  'hyperframes-html-video': 'https://github.com/heygen-com/hyperframes',
  hypit: 'https://github.com/hypit-ai/hypit',
  unslop: 'https://github.com/heydamir/unslop',
  'elephant-goldfish': 'https://github.com/google/elephant-goldfish-model',
  'agent-reach': 'https://github.com/Panniantong/Agent-Reach',
  'troca-open-source': 'https://github.com/search?q=open+source+alternative&type=repositories',
  freellmapi: 'https://github.com/tashfeenahmed/freellmapi',
  skillspector: 'https://github.com/NVIDIA/SkillSpector',
  'lemo-opuscar': 'https://github.com/lemomo-ai/lemo-opuscar',
  'deepseek': 'https://chat.deepseek.com/',
  'qwen': 'https://chat.qwen.ai/',
  'craft-anything-clean-room': 'https://github.com/storytold/craft-anything',
  'nomad-offline': 'https://github.com/Crosstalk-Solutions/project-nomad',
  'nemotron-3-ultra': 'https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b/modelcard',
  openjutsu: 'https://github.com/D3voz/openjutsu',
  'skills-criativas-12': 'https://github.com/anthropics/skills',
  'lynx-share-daw': 'https://github.com/Ka1-S/LYNX-SHARE',
  'agenttube-canal-dark': 'https://github.com/darkzOGx/youtube-automation-agent'
};

test('Ferramentas: aba ativa com painel honesto no Studios', () => {
  assert.doesNotMatch(html, /data-studio-tab="ferramentas"[^>]*disabled/);
  assert.match(html, /id="tools-studio"/);
  assert.match(html, /não são agentes do Nash/);
  assert.match(html, /sem scraping/);
  assert.match(html, /R\$0/);
  assert.match(html, /tools\.hidden = tab !== "ferramentas"/);
  for (const name of ['SnapGen', 'Wan AI', 'Meta AI', 'Flow Music',
    'Vibes', 'Speechma', 'Edits', 'MS Designer', 'Viralux', 'Wispr Flow',
    'Nano Banana', 'Syntx AI', 'Midjourney']) {
    assert.match(html, new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), name);
  }
});

test('Ferramentas: 48 ferramentas com link oficial https e aviso honesto', () => {
  assert.equal(tools.TOOLS.length, 48);
  for (const tool of tools.TOOLS) {
    assert.equal(tool.url, EXPECTED[tool.id], tool.id);
    assert.match(tool.url, /^https:\/\//, tool.id);
    assert.ok(tool.name && tool.category && tool.note && tool.preset, tool.id);
    assert.ok(tool.kinds.length >= 1, tool.id);
  }
  // pagas avisam R$0; Edits protege a sessão da conta invadida
  for (const id of ['snapgen', 'viralux', 'midjourney', 'nano-banana', 'syntx']) {
    assert.match(tools.toolById(id).note, /R\$0|paga|paywall/, id);
  }
  assert.match(tools.toolById('edits').note, /riot_havoc_smoky/);
  // plugins de código: grátis, mas exigem Claude Code pago + computador
  for (const id of ['ponytail', 'gstack', 'claude-code-setup', 'superpowers']) {
    assert.match(tools.toolById(id).note, /Claude Code/, id);
    assert.match(tools.toolById(id).note, /R\$0/, id);
    assert.match(tools.toolById(id).note, /não assine/, id);
  }
  assert.match(tools.toolById('gstack').note, /NÃO rode setup sem auditoria/);
  assert.match(tools.toolById('superpowers').note, /MAIS tokens/);
  // arena: princípio legítimo do G0DM0D3, jailbreak recusado no cartão
  assert.match(tools.toolById('arena-multi-modelo').note, /jailbreak/);
  assert.match(tools.toolById('arena-multi-modelo').note, /NÃO instala/);
  assert.match(tools.toolById('arena-multi-modelo').note, /R\$0/);
  assert.match(tools.toolById('arena-multi-modelo').preset, /broadcast/);
  // links recentes 17/12: /btw, 5 GitHub, LMArena, marketing honesto
  assert.match(tools.toolById('btw-pergunta-lateral').note, /sem entrar no histórico/);
  assert.match(tools.toolById('btw-pergunta-lateral').note, /não assine/);
  assert.match(tools.toolById('invidious').note, /lista oficial/);
  assert.match(tools.toolById('invidious').note, /Não faça login/);
  assert.match(tools.toolById('openmaic').note, /Tsinghua/);
  assert.match(tools.toolById('academic-research').note, /não comercial/);
  assert.match(tools.toolById('academic-research').preset, /NÃO VERIFICADO/);
  assert.match(tools.toolById('minimind').note, /fora do R\$0/);
  assert.match(tools.toolById('lmarena').note, /dataset público/);
  assert.match(tools.toolById('lmarena').note, /nunca cole senha/);
  assert.match(tools.toolById('landing-honesta').note, /NÃO faz promessa falsa/);
  // Rony/Ruflo, Hypit e 25 plugins (17/12): princípio entra, instalação paga não
  assert.match(tools.toolById('ruflo-exercito').note, /Rony Meisler/);
  assert.match(tools.toolById('ruflo-exercito').note, /NÃO instala/);
  assert.match(tools.toolById('ruflo-exercito').preset, /broadcast/);
  assert.match(tools.toolById('hypit').note, /clone a estrutura, nunca a pessoa/);
  assert.match(tools.toolById('hypit').note, /pagos/);
  assert.match(tools.toolById('unslop').note, /cara de IA/);
  assert.match(tools.toolById('elephant-goldfish').preset, /ataca o plano/);
  assert.match(tools.toolById('agent-reach').note, /sem scraping/);
  // Achado do GitHub #8: 9 trocas, custo escondido avisado
  assert.match(tools.toolById('troca-open-source').note, /OpenHiggsfield/);
  assert.match(tools.toolById('troca-open-source').note, /custo|paga o uso|cobram/);
  assert.match(tools.toolById('troca-open-source').note, /repositório oficial/);
  // Craft Anything: só clean room visual, sem Deep/código/identidade alheia
  assert.match(tools.toolById('craft-anything-clean-room').note, /clean room seguro/);
  assert.match(tools.toolById('craft-anything-clean-room').note, /nunca ler código-fonte/);
  assert.match(tools.toolById('craft-anything-clean-room').note, /modo Deep/);
  assert.match(tools.toolById('craft-anything-clean-room').note, /não é sandbox nem garantia jurídica/);
  assert.match(tools.toolById('craft-anything-clean-room').preset, /minha marca/);
  assert.match(tools.toolById('craft-anything-clean-room').preset, /celular, tablet e computador/);
  // Nemotron 3 Ultra: trial grátis não é produção, sem dado confidencial/chave no Nash
  assert.match(tools.toolById('nemotron-3-ultra').note, /OpenMDW-1\.1/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /TRIAL/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /não produção/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /pode coletar conteúdo e respostas/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /20\/min e 50\/dia/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /nunca compre crédito/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /não cadastre cartão/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /Nunca cole chave, senha, documento, letra inédita/);
  assert.match(tools.toolById('nemotron-3-ultra').note, /nenhuma chave fica salva no app/);
  assert.match(tools.toolById('nemotron-3-ultra').preset, /só material público ou de teste/);
  // OpenJutsu: grátis no código, GPU forte obrigatória, só material próprio/autorizado
  assert.match(tools.toolById('openjutsu').note, /RTX 4060 Ti 16 GB com 64 GB de RAM/);
  assert.match(tools.toolById('openjutsu').note, /não roda no iPhone/);
  assert.match(tools.toolById('openjutsu').note, /cobra créditos/);
  assert.match(tools.toolById('openjutsu').note, /não comercial/);
  assert.match(tools.toolById('openjutsu').note, /nunca trocar rosto\/identidade de terceiro/);
  assert.match(tools.toolById('openjutsu').preset, /só material meu ou autorizado/);
  assert.match(tools.toolById('skills-criativas-12').note, /sem auditar é risco real/);
  assert.match(tools.toolById('skills-criativas-12').note, /licença por pasta/);
  assert.match(tools.toolById('skills-criativas-12').preset, /sem instalar às cegas/);
  assert.match(tools.toolById('lynx-share-daw').note, /AGPL-3\.0/);
  assert.match(tools.toolById('lynx-share-daw').note, /NÃO roda no iPhone/);
  assert.match(tools.toolById('lynx-share-daw').note, /sem assinatura/);
  assert.match(tools.toolById('lynx-share-daw').note, /Não é FL Studio nem afiliado à Image-Line/);
  assert.match(tools.toolById('lynx-share-daw').note, /nunca sobrescrever o \.flp original/);
  assert.match(tools.toolById('lynx-share-daw').preset, /original intocado/);
  assert.match(tools.toolById('lynx-share-daw').preset, /comparar A\/B/);
  // AgentTube: princípio entra, instalação/chave/memecoin não; aprovação humana obrigatória
  assert.match(tools.toolById('agenttube-canal-dark').note, /darkzOGx\/youtube-automation-agent, MIT/);
  assert.match(tools.toolById('agenttube-canal-dark').note, /NÃO roda no iPhone/);
  assert.match(tools.toolById('agenttube-canal-dark').note, /não é renda garantida/);
  assert.match(tools.toolById('agenttube-canal-dark').note, /conteúdo reutilizado\/repetitivo/);
  assert.match(tools.toolById('agenttube-canal-dark').note, /nunca comprar token/);
  assert.match(tools.toolById('agenttube-canal-dark').preset, /SEM publicar sem minha aprovação/);
  assert.match(tools.toolById('agenttube-canal-dark').preset, /ESTRATEGISTA/);
  // correções do teste das 46 (19/12/2026)
  assert.match(tools.toolById('snapgen').note, /NÃO garantido/);
  assert.match(tools.toolById('wan').note, /3s em 480p COM marca/);
  assert.match(tools.toolById('music-fx').name, /Flow Music/);
  assert.match(tools.toolById('edits').note, /compras dentro do app/);
  assert.match(tools.toolById('ms-designer').note, /PESSOAL\/não comercial/);
  assert.doesNotMatch(tools.toolById('ms-designer').preset, /barbearia|loja/);
  assert.match(tools.toolById('comfyart').note, /GPL-3\.0/);
  assert.match(tools.toolById('freellmapi').note, /87 provedores\/1\.313 endpoints/);
  assert.match(tools.toolById('qwen').note, /planos pagos opcionais/);
  const js = fs.readFileSync(path.join(root, 'nash-tools-manual.js'), 'utf8');
  assert.doesNotMatch(js, /fetch\(|XMLHttpRequest/);
  assert.match(js, /rel = "noopener noreferrer"/);
  assert.match(html, /id="tools-open"[^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
});

test('Ferramentas: prompt pronto e montagem por tipo', () => {
  for (const tool of tools.TOOLS) {
    assert.ok(tool.preset.length > 20, tool.id);
  }
  assert.match(tools.buildPrompt('wan', '  gothic girl in neon street. '),
    /gothic girl in neon street, cinematic lighting.*vertical 9:16$/);
  assert.match(tools.buildPrompt('music-fx', 'dark trap loop'),
    /clean mix, strong low end, loopable$/);
  assert.equal(tools.buildPrompt('wispr', 'ditar ideia'), 'ditar ideia');
  assert.equal(tools.buildPrompt('wan', '   '), '');
  assert.equal(tools.buildPrompt('inexistente', 'x'), '');
});

test('Ferramentas: importar valida tipo por ferramenta e registra metadados', () => {
  const wan = tools.toolById('wan');
  const speechma = tools.toolById('speechma');
  const wispr = tools.toolById('wispr');
  assert.equal(tools.validateImport(wan,
    { name: 'a.mp4', type: 'video/mp4', size: 10 }).kind, 'video');
  assert.equal(tools.validateImport(wan,
    { name: 'a.png', type: 'image/png', size: 10 }).kind, 'image');
  assert.equal(tools.validateImport(wan,
    { name: 'a.mp3', type: 'audio/mpeg', size: 10 }).ok, false);
  assert.equal(tools.validateImport(speechma,
    { name: 'voz.mp3', type: 'audio/mpeg', size: 10 }).kind, 'audio');
  assert.equal(tools.validateImport(wispr,
    { name: 'letra.txt', type: 'text/plain', size: 10 }).kind, 'text');
  assert.equal(tools.validateImport(wan,
    { name: 'a.mp4', type: 'video/mp4', size: 0 }).ok, false);
  assert.equal(tools.validateImport(wan, null).ok, false);
  assert.match(tools.acceptFor(wan), /video\/\*/);
  assert.match(html, /id="tools-file"/);
  let list = [];
  for (let i = 0; i < 35; i++) {
    list = tools.recordImport(list,
      { tool: 'wan', kind: 'video', name: `v${i}.mp4`, size: 1024, prompt: 'x' });
  }
  assert.equal(list.length, 30);
  assert.equal(list[0].name, 'v34.mp4');
  assert.equal(list[0].tool, 'wan');
});

test('Ferramentas: script no shell offline', () => {
  assert.match(html, /<script src="nash-tools-manual\.js"><\/script>/);
  assert.equal((sw.match(/nash-tools-manual\.js/g) || []).length, 2);
});
