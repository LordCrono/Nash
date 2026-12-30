/*
 * NASH Studios — ferramentas MANUAIS assistidas (R$0).
 *
 * Estado real (2026-12-16): nenhuma destas ferramentas entra como
 * agente na inbox do Nash nem é automatizada aqui. Sem API/MCP
 * gratuito utilizável no iPhone, sem scraping e sem automatizar
 * conta de ninguém. O fluxo honesto é: prompt pronto aqui →
 * gerar/editar no site ou app oficial → baixar/exportar →
 * importar aqui pra conferir e registrar (só metadados).
 * Onde o uso real é pago (créditos/assinatura), a tela avisa e o
 * caminho indicado é só a parte gratuita, se existir — regra R$0.
 */
(function (global) {
  "use strict";

  var STORAGE_KEY = "nash:tools-manual-imports:v1";
  var MAX_RECORDS = 30;

  // kinds: o que dá pra importar de volta pra conferir/registrar.
  var TOOLS = [
    {
      id: "snapgen",
      name: "SnapGen",
      category: "Vídeo / imagem",
      url: "https://snapgen.ai/",
      kinds: ["video", "image"],
      note: "Grátis NÃO garantido: o site empurra assinatura (~US$20/mês) e as fontes divergem sobre cota gratuita. Só gere se o modelo mostrar 0 créditos; se pedir pagamento, pare — fora do R$0. API/MCP é paga, não use.",
      preset: "Vertical 9:16 cinematic video, underground trap artist performing " +
        "on a neon rooftop at night, purple and blue lights, pink accents, " +
        "slow dolly-in, smoke, shallow depth of field"
    },
    {
      id: "wan",
      name: "Wan AI",
      category: "Vídeo / imagem",
      url: "https://wan.video/",
      kinds: ["video", "image"],
      note: "Site oficial da Alibaba (wan.video — cuidado com sites parecidos). Grátis honesto: check-in de ~6 créditos/dia ≈ 1 clipe de 3s em 480p COM marca d'água, exige login; API é paga à parte. Sem marca e mais longo é plano pago — fora do R$0.",
      preset: "Vertical 9:16 video, gothic girl with long purple hair walking " +
        "through a rainy cyberpunk street, neon reflections, cinematic " +
        "following camera, moody atmosphere"
    },
    {
      id: "meta-ai",
      name: "Meta AI",
      category: "Imagem / texto",
      url: "https://www.meta.ai/",
      kinds: ["image"],
      note: "Grátis com limites no site/app oficial. Gere lá, baixe a imagem e importe aqui.",
      preset: "Retrato fotográfico vertical de um artista de trap underground, " +
        "luz neon roxa e azul, fundo de rua escura à noite, olhar confiante, " +
        "detalhe alto, composição de capa de single"
    },
    {
      id: "vibes",
      name: "Vibes (Meta AI)",
      category: "Vídeo curto",
      url: "https://www.meta.ai/vibes",
      kinds: ["video"],
      note: "Feed oficial de vídeos curtos de IA da Meta, dentro do Meta AI: grátis com limite diário no site/app oficial, sem API/MCP pro Nash. Gere ou remixe lá, baixe e importe aqui. Postar no feed é público — confira antes de publicar.",
      preset: "Vertical 9:16 short AI video, underground trap artist " +
        "performing on a neon rooftop at night, purple and blue lights, " +
        "pink accents, camera slowly pushing in, smoke, energetic vibe"
    },
    {
      id: "music-fx",
      name: "Flow Music (ex-Music FX)",
      category: "Música",
      url: "https://aitestkitchen.withgoogle.com/tools/music-fx",
      kinds: ["audio"],
      note: "O Music FX virou Google Flow Music: créditos diários grátis com conta Google, limites e região variam. Confira os termos antes de uso comercial.",
      preset: "Dark underground trap beat loop, heavy 808 bass, crisp hi-hats, " +
        "minor key piano melody, boom bap drums, moody and cinematic, instrumental"
    },
    {
      id: "speechma",
      name: "Speechma",
      category: "Voz (texto → fala)",
      url: "https://speechma.com/",
      kinds: ["audio"],
      note: "Grátis sem cadastro no site oficial; pede um código de 5 dígitos por geração. Uso comercial declarado por eles — confira os termos. Só clone voz sua ou com permissão.",
      preset: "Fala aí, família. Hoje o Nash tá na pista: beat pesado, " +
        "visão de futuro e zero desculpa. Bora construir."
    },
    {
      id: "edits",
      name: "Edits (Instagram)",
      category: "Edição de vídeo",
      url: "https://edits.instagram.com/",
      kinds: ["video"],
      note: "App de edição do Instagram, grátis pra baixar mas agora com compras dentro do app — não compre nada (R$0). Entra com conta do Instagram. Não mexa na sessão da conta invadida (@riot_havoc_smoky) — use outra conta sua.",
      preset: "Roteiro de edição 9:16: corte no beat a cada 1s, legenda grande " +
        "centralizada, zoom leve no refrão, capa com título curto em caixa alta"
    },
    {
      id: "ms-designer",
      name: "MS Designer",
      category: "Banner / imagem",
      url: "https://designer.microsoft.com/",
      kinds: ["image"],
      note: "Grátis com limites/créditos no site oficial da Microsoft, mas a licença é PESSOAL/não comercial: NÃO use pra banner de cliente/loja nem anúncio. Só arte pessoal; pra cliente, use outra ferramenta.",
      preset: "Arte pessoal vertical, fundo escuro, luz roxa e azul, " +
        "personagem estilizado de trap underground, espaço livre no topo " +
        "para um título meu, visual moderno — uso pessoal, sem cliente"
    },
    {
      id: "viralux",
      name: "Viralux",
      category: "Vídeo (app iOS)",
      url: "https://apps.apple.com/app/id6759961492",
      kinds: ["video"],
      note: "App de vídeo com paywall: assinatura/créditos são pagos — fora do R$0, não assine. Só use se houver parte gratuita de verdade.",
      preset: "Vertical 9:16 viral short, trap artist in a neon street at night, " +
        "fast cuts on the beat, bold captions, high energy, cinematic light"
    },
    {
      id: "wispr",
      name: "Wispr Flow",
      category: "Ditado por voz",
      url: "https://wisprflow.ai/",
      kinds: ["text"],
      note: "Ditado manual no iPhone, plano grátis com limite semanal de palavras. Não é agente do Nash; o MCP dele é desktop e lê reuniões, não entra na inbox.",
      preset: "Dite a ideia da letra sem parar por 1 minuto: tema, refrão e " +
        "três rimas. Depois importe o texto aqui pra registrar."
    },
    {
      id: "nano-banana",
      name: "Nano Banana (Gemini)",
      category: "Imagem",
      url: "https://gemini.google.com/",
      kinds: ["image"],
      note: "É o modelo de imagem do Gemini: manual grátis no app/site com limites; a API de imagem é paga — fora do R$0. O Gemini agente já está na equipe, mas imagem é manual.",
      preset: "Crie uma imagem vertical 4:5: artista de trap underground em rua " +
        "neon roxa e azul à noite, fumaça leve, luz cinematográfica, " +
        "composição de capa de single, sem texto"
    },
    {
      id: "syntx",
      name: "Syntx AI",
      category: "Imagem / vídeo / música",
      url: "https://syntx.ai/pt-BR/tools",
      kinds: ["video", "image", "audio"],
      note: "Agregador de 100+ modelos (Nano Banana, Kling, Veo, Suno). Grátis só teste: 5 tokens + 5 pedidos de chat ao cadastrar, sem cartão; depois é assinatura paga — fora do R$0, não assine. Sem API/MCP oficial pra automatizar.",
      preset: "Vertical 9:16 cinematic video, underground trap artist in a " +
        "neon purple and blue street at night, pink accents, smoke, " +
        "slow dolly-in, shallow depth of field"
    },
    {
      id: "midjourney",
      name: "Midjourney",
      category: "Imagem (manual)",
      url: "https://www.midjourney.com/",
      kinds: ["image"],
      note: "Sem API oficial e sem plano grátis: assinatura paga — fora do R$0. Só faz sentido se você já tiver assinatura; não assine por isto.",
      preset: "underground trap artist portrait, neon purple and blue street " +
        "light, pink accents, cinematic, shallow depth of field --ar 4:5"
    },
    {
      id: "comfyart",
      name: "ComfyArt (ComfyUI)",
      category: "Canvas imagem / vídeo / 3D",
      url: "https://github.com/jtydhr88/ComfyArt",
      kinds: ["image", "video"],
      note: "Código aberto grátis, mas roda no seu ComfyUI local (PC com GPU) ou nuvem paga — no iPhone sozinho não gera. Licença: o GitHub detecta GPL-3.0 no LICENSE atual (fontes antigas citam MIT) e o canvas tldraw tem licença própria — confira o LICENSE do repo antes de redistribuir ou usar comercialmente; modelos têm licenças próprias. Caminho R$0 futuro: ComfyUI no Kaggle/Colab grátis. Não pague nuvem por isto.",
      preset: "Design canvas 9:16: underground trap artist portrait, neon purple and blue street, pink accents, cinematic light, space at top for title text"
    },
    {
      id: "creativefield",
      name: "CreativeField (ComfyUI)",
      category: "Estúdio vídeo / imagem / 3D",
      url: "https://creativefield.app/",
      kinds: ["video", "image"],
      note: "Open source grátis estilo Higgsfield, mas render local exige PC com GPU NVIDIA e modelos grandes; online usa créditos Comfy pagos — fora do R$0. No iPhone é só conhecer/preparar prompt.",
      preset: "Vertical 9:16 cinematic shot: trap artist performing on neon rooftop at night, purple blue pink lights, slow dolly-in, smoke, character consistent across frames"
    },
    {
      id: "ponytail",
      name: "Ponytail (plugin de código)",
      category: "Código / skill de agente",
      url: "https://github.com/DietrichGebert/ponytail",
      kinds: ["text"],
      note: "Plugin grátis MIT que faz o agente escrever o mínimo de código que resolve. Exige Claude Code (plano pago + computador) — fora do R$0/iPhone, não assine por isto. No Nash vale o princípio, via prompt pronto em qualquer IA da equipe. Nunca instale cópia com .exe/.dll; só do repo oficial.",
      preset: "Modo Ponytail: antes de escrever código, pare no primeiro degrau que resolve — precisa existir? já existe no projeto? a biblioteca padrão faz? o recurso nativo da plataforma faz? uma dependência já instalada faz? dá em uma linha? Só então escreva o mínimo que funciona, com um teste pequeno se houver lógica. Nunca corte validação, segurança, tratamento de erro ou acessibilidade. Termine dizendo o que pulou e o risco."
    },
    {
      id: "gstack",
      name: "gstack (skills de engenharia)",
      category: "Código / skills de agente",
      url: "https://github.com/garrytan/gstack",
      kinds: ["text"],
      note: "Skills grátis MIT (office-hours, review, qa, ship) pro Claude Code. O setup compila ferramentas, registra hooks e pode usar sessões logadas do navegador — NÃO rode setup sem auditoria; exige Claude Code pago + computador + Bun, fora do R$0/iPhone — não assine por isto. No Nash vale o fluxo pensar→planejar→revisar→testar, via prompt pronto.",
      preset: "Modo gstack, sem executar nada: 1) office-hours — questione a ideia com 6 perguntas duras; 2) plano de engenharia — arquitetura, riscos, o que NÃO fazer; 3) review — ache bugs que passam no CI e quebram em produção, cada achado com o que acontece se ignorar; 4) QA — roteiro de teste no aparelho real. Só recomende; quem decide e executa é o dono."
    },
    {
      id: "claude-code-setup",
      name: "Claude Code Setup (oficial)",
      category: "Código / recomendação",
      url: "https://github.com/anthropics/claude-plugins-official",
      kinds: ["text"],
      note: "Plugin oficial e grátis da Anthropic: lê o projeto e recomenda hooks/skills/MCP/subagentes, sem alterar arquivos. Exige Claude Code (plano pago + computador) — fora do R$0/iPhone, não assine por isto. No Nash vale a auditoria somente-leitura, via prompt pronto.",
      preset: "Auditoria somente-leitura, sem alterar nada: leia o projeto e recomende no máximo 1–2 automações por categoria (hooks, skills, MCP, subagentes, comandos), cada uma com custo (tem que ser R$0), risco e o que ela resolve de verdade. Se nada valer a pena, diga que nada vale. Quem instala é o dono, depois de aprovar."
    },
    {
      id: "superpowers",
      name: "Superpowers (skill de método)",
      category: "Código / método de agente",
      url: "https://github.com/anthropics/claude-plugins-official",
      kinds: ["text"],
      note: "Skill grátis do marketplace oficial da Anthropic: faz o agente pensar e planejar com disciplina antes de sair codando. Não é lançamento novo (já existe há meses) e consome MAIS tokens, não menos. Exige Claude Code (plano pago + computador) — fora do R$0/iPhone, não assine por isto. No Nash vale o método, via prompt pronto em qualquer IA da equipe.",
      preset: "Método Superpowers, sem sair implementando: 1) brainstorm — entenda o pedido e faça as perguntas que faltam; 2) spec curta — o que entra, o que NÃO entra, critério de pronto; 3) plano em passos pequenos e verificáveis; 4) teste antes ou junto de cada passo; 5) review do que mudou contra a spec. Pare e peça aval do dono antes de qualquer passo irreversível, gasto ou publicação. Se o pedido for pequeno, encurte o método — disciplina não é burocracia."
    },
    {
      id: "arena-multi-modelo",
      name: "Arena Multi-Modelo (princípio G0DM0D3)",
      category: "IA / comparação de modelos",
      url: "https://github.com/elder-plinius/G0DM0D3",
      kinds: ["text"],
      note: "O reel promete IA 'sem restrição nenhuma': isso é jailbreak — o Nash NÃO instala, NÃO usa pra burlar regra de IA nenhuma e NÃO pede chave de API (OpenRouter etc. é pago, fora do R$0; cópias falsas podem vir com malware e o uso pode banir suas contas). O que entra é a parte legítima e forte: mesma pergunta pra várias IAs da Equipe ao mesmo tempo, pontuar as respostas e ficar com a melhor — o Nash já tem broadcast e conselho pra isso, R$0.",
      preset: "Arena multi-modelo: mande esta mesma pergunta pra todas as IAs da Equipe (broadcast) e, quando as respostas voltarem, pontue cada uma de 0 a 10 em correção, profundidade, clareza e utilidade prática; mostre a tabela, declare a vencedora e monte a resposta final juntando o melhor de cada uma, marcando onde elas discordam. Sem enrolação nem preâmbulo: direto ao ponto, com prova do que afirmar. Se a pergunta for de segurança, só do meu próprio site/sistema, defensivo: achar a falha, explicar o risco e como corrigir."    },
    {
      id: "btw-pergunta-lateral",
      name: "/btw Pergunta Lateral",
      category: "Código / fluxo de agente",
      url: "https://code.claude.com/docs/en/interactive-mode",
      kinds: ["text"],
      note: "Comando real do Claude Code: pergunta lateral sem interromper a tarefa e sem entrar no histórico; responde só do contexto, sem ferramenta (F vira ajudante em segundo plano). Exige Claude Code pago + computador — fora do R$0/iPhone, não assine por isto. No Nash vale o princípio: dúvida lateral vai pra outra IA da Equipe/broadcast, a tarefa principal não perde o fio.",
      preset: "Pergunta lateral (/btw): responda só com o que já está nesta conversa, curto e direto, sem mudar o plano, sem executar nada e sem desviar a tarefa principal. Se precisar de arquivo, busca ou comando, diga que precisa e pare. Pergunta: "
    },
    {
      id: "invidious",
      name: "Invidious (YouTube privado)",
      category: "Vídeo / privacidade",
      url: "https://instances.invidious.io/",
      kinds: ["video"],
      note: "Front-end open source (AGPL) do YouTube: sem anúncio, sem rastreio, sem conta. Use só instância da lista oficial — fora dela é considerada não confiável; instâncias públicas caem e são limitadas pelo YouTube, então pode falhar. Não faça login com sua conta Google numa instância de terceiro e não baixe conteúdo que você não tem direito de baixar.",
      preset: "Pesquisa de referência no Invidious: tema, canal e o que observar (gancho, corte, ritmo, som). Anote título, canal e link do vídeo original pra citar a fonte."
    },
    {
      id: "openmaic",
      name: "OpenMAIC (sala de aula IA)",
      category: "Aprendizado / multi-agente",
      url: "https://github.com/THU-MAIC/OpenMAIC",
      kinds: ["text"],
      note: "Open source MIT da Universidade Tsinghua: monta sala de aula com professores e colegas de IA a partir de um tema/documento. Rodar exige computador/servidor e chave de modelo (pode custar) — no iPhone sozinho não roda; fora do R$0 se pedir chave paga, não pague por isto. No Nash vale o princípio: aprender com várias IAs debatendo, via broadcast da Equipe.",
      preset: "Sala de aula multi-IA: monte uma aula curta sobre o tema com 3 papéis — professor explica simples, colega faz as perguntas difíceis, assistente fecha com resumo + 5 perguntas de quiz com gabarito. Um conceito por vez, exemplo prático no meu mundo (música/skate/Nash)."
    },
    {
      id: "academic-research",
      name: "Academic Research Skills",
      category: "Pesquisa / citações",
      url: "https://github.com/Imbad0202/academic-research-skills",
      kinds: ["text"],
      note: "Skills grátis (CC BY-NC, uso não comercial) pro Claude Code: referências, citações formatadas e checagem de lógica com portões de integridade contra referência inventada. Exige Claude Code pago + computador — fora do R$0/iPhone, não assine por isto. No Nash vale o método: nenhuma citação sem fonte verificável.",
      preset: "Pesquisa com integridade: só cite fonte que você verificou (título, autor, ano, link/DOI); se não verificou, marque NÃO VERIFICADO em vez de inventar. Formate as citações no padrão pedido, confira se cada afirmação é sustentada pela fonte citada e liste as contradições encontradas."
    },
    {
      id: "minimind",
      name: "MiniMind (treinar LLM do zero)",
      category: "IA / aprendizado técnico",
      url: "https://github.com/jingyaogong/minimind",
      kinds: ["text"],
      note: "Open source Apache-2.0: treina um LLM minúsculo (~64M parâmetros) do zero, pipeline completo. O '2 horas / centavos' é só uma etapa (SFT) numa GPU RTX 3090 alugada — pré-treino é mais longo e alugar GPU é pago, fora do R$0; no iPhone não treina. Caminho R$0 futuro: demo pequena no Colab/Kaggle grátis quando houver cota. É modelo de estudo, não serve pra responder de verdade.",
      preset: "Plano MiniMind R$0: explique o pipeline (tokenizer, pré-treino, SFT, avaliação) em passos pequenos, o que roda em GPU grátis (Colab/Kaggle) e o que não roda, tempo estimado honesto por etapa e o que eu aprendo em cada uma. Sem prometer modelo útil no fim."
    },
    {
      id: "lmarena",
      name: "LMArena / Arena (modelos grátis)",
      category: "IA / comparação de modelos",
      url: "https://arena.ai/",
      kinds: ["text", "image"],
      note: "Grátis de verdade hoje (Battle sem gastar cota; Direct/Side by Side com limite diário e login): dois modelos anônimos respondem e você vota, ou escolhe o modelo direto. Preço é dado: seus prompts podem entrar em dataset público de pesquisa e ir pros provedores — nunca cole senha, chave, dado pessoal ou letra inédita que você não quer pública. Sem API grátis pro Nash; uso manual no navegador.",
      preset: "Teste na Arena: mesma pergunta difícil nos dois modelos, vote pelo que respondeu com prova e sem enrolação; anote os nomes revelados e o que cada um errou, pra decidir qual IA da Equipe usar nesse tipo de tarefa."
    },
    {
      id: "landing-honesta",
      name: "Landing de Oferta Honesta",
      category: "Marketing / página de venda",
      url: "https://lordcrono.github.io/Nash/",
      kinds: ["text"],
      note: "O reel do SprintCode vende IA 'sem censura' gerando promessa falsa de emagrecimento: o Nash NÃO faz promessa falsa, NÃO promete resultado garantido e NÃO usa 'sem censura' pra enganar cliente — isso derruba conta, gera reembolso e processo. O que entra é a parte forte e legítima: landing page rápida e agressiva no visual, com oferta verdadeira (vídeo pra comércio local, música, serviço real).",
      preset: "Landing de oferta honesta: headline forte sem promessa falsa, dor real do cliente, o que ele recebe (entregáveis concretos), prova (demo/depoimento real, nunca inventado), preço e prazo claros, garantia que eu consigo cumprir, chamada pra ação no WhatsApp e perguntas frequentes. Se algum número não for verdade, marque pra eu confirmar antes de publicar."
    },
    {
      id: "ruflo-exercito",
      name: "Exército de Agentes (princípio Ruflo)",
      category: "Agentes / orquestração",
      url: "https://github.com/ruvnet/ruflo",
      kinds: ["text"],
      note: "Reel do Rony Meisler: Ruflo (ex-Claude Flow, MIT) põe 60+ agentes especialistas em paralelo no Claude Code, com memória compartilhada e promessa de -75% de tokens. O Nash NÃO instala: exige Claude Code pago + computador (fora do R$0/iPhone), hooks/mods rodam sem sandbox com suas permissões e a economia anunciada não é garantida. O essencial já é a arquitetura da Equipe: broadcast com papéis (planeja/executa/testa/segurança), aprendizado registrado e modelo barato pra tarefa simples.",
      preset: "Exército Nash: divida esta tarefa em papéis e mande em broadcast pra Equipe — 1 planeja, 1 executa, 1 testa com prova, 1 revisa segurança/custo. Cada um responde só sua parte, sem repetir o outro. No fim, junte tudo, marque divergências e registre o aprendizado pra próxima vez sair mais barata. Tarefa: "
    },
    {
      id: "orquestrador-delegacao",
      name: "Orquestrador de Delegação (Equipe)",
      category: "Agentes / orquestração",
      url: "https://lordcrono.github.io/Nash/",
      kinds: ["text"],
      note: "Reel @joaopaulobes: Claude+Muse+GPT simultâneos com orquestrador central, painel Delegado/Executando/Revisão/Entregue e % por tarefa. Nash já tem a base real (Equipe+broadcast+inbox); a melhoria é o protocolo: cada tarefa nasce com dono, estado, % honesta e próximo passo — sem % inventada, sem agente fingindo trabalhar. IA externa só responde quando o dono abre a conversa dela.",
      preset: "Orquestre esta tarefa: quebre em subtarefas, atribua cada uma à IA que mais domina (GPT planeja, Claude revisa, Gemini pesquisa, Muse executa, Nash guarda estado), estado Delegado/Executando/Revisão/Entregue, % só com prova, dependências e quem passa a bola pra quem. Tarefa: "
    },
    {
      id: "ecc-equipe-completa",
      name: "Equipe Completa (princípio ECC)",
      category: "Agentes / skills",
      url: "https://github.com/affaan-m/ECC",
      kinds: ["text"],
      note: "Reel @iacomjota: ECC (affaan-m/ECC, MIT) reúne 72 agentes, 328 skills e 99 comandos pro Claude Code — planeja, revisa, caça falha de segurança, SEO/marketing/vídeo. Nash NÃO instala: Claude Code é pago + computador (fora do R$0/iPhone), hooks/scripts rodam com suas permissões e cópias falsas podem ter malware (só fonte oficial). O princípio entra: catálogo de especialistas sob demanda — escolher só os papéis da tarefa, nunca carregar tudo, e fechar com revisão+segurança+memória do aprendizado. Nash já caminha pra isso: Equipe+broadcast+360 skills planejadas.",
      preset: "Modo ECC Nash: monte a equipe mínima pra esta tarefa escolhendo só os especialistas necessários (planejador, executor, revisor, segurança, domínio), diga o que cada um entrega e em que ordem, execute em broadcast, revise com prova e registre o aprendizado. Nada de agente decorativo. Tarefa: "
    },
    {
      id: "hyperframes-html-video",
      name: "Vídeo de HTML (HyperFrames)",
      category: "Vídeo / motion",
      url: "https://github.com/heygen-com/hyperframes",
      kinds: ["video", "text"],
      note: "Reel @oreidosites: HyperFrames da HeyGen (heygen-com/hyperframes, Apache 2.0) deixa agente de código escrever cena em HTML/CSS/animação e renderizar MP4 determinístico, sem marca d'água no render local. Honesto: NÃO é geração de vídeo por IA tipo Higgsfield/Runway — é motion graphics/edição programável (legenda animada, texto, b-roll, logo), não cria rosto nem cena fotorrealista. Render exige Node 22+ e FFmpeg num computador/servidor (Codespaces grátis ou VM do Nash), não roda no iPhone sozinho; nuvem da HeyGen pode custar. No Nash R$0: a Equipe escreve o HTML da cena e renderiza fora do celular — perfeito pra reel de letra, capa animada e demo de cliente sem pagar editor.",
      preset: "Vídeo de HTML Nash: monte a composição 9:16 cena a cena (tempo, texto grande, animação, cor roxo/azul/rosa sobre fundo escuro, onde entra meu áudio/imagem) pronta pra renderizar em MP4, com legenda palavra a palavra se tiver fala. Sem rosto inventado, sem marca de ninguém. Tema e material: "
    },
    {
      id: "hypit",
      name: "Clone de Vídeo Viral (princípio Hypit)",
      category: "Vídeo / variação",
      url: "https://github.com/hypit-ai/hypit",
      kinds: ["video", "text"],
      note: "Hypit (Apache 2.0 modificada: uso próprio/cliente ok, hospedar como serviço não) ensina agente a reconstruir vídeo viral como projeto editável: gancho, cortes, legenda por palavra, b-roll e efeitos, trocando apresentador/texto/produto. Não entra instalado: precisa agente de código pago e modelos de imagem/voz/vídeo pagos (~US$1,10 por clone nos exemplos deles). No Nash R$0: analisar a estrutura do viral, roteiro de variação com material seu e gerar nas ferramentas grátis. Rosto, voz e música do vídeo original são do dono deles — clone a estrutura, nunca a pessoa.",
      preset: "Clone de estrutura viral: analise o vídeo de referência (gancho dos 2 primeiros segundos, ritmo de cortes, legenda, b-roll, efeito, chamada final) e monte o roteiro da minha variação com meu apresentador, meu texto e meu produto, cena a cena com tempo e fala. Nada de copiar rosto, voz ou música de ninguém. Referência e troca: "
    },
    {
      id: "unslop",
      name: "Anti Cara-de-IA (princípio Unslop)",
      category: "Design / revisão",
      url: "https://github.com/heydamir/unslop",
      kinds: ["text", "image"],
      note: "Unslop caça o visual genérico 'cara de IA' (gradiente roxo, cartão igual, texto vazio tipo 'rápido, inteligente, seguro') e força design com identidade. Plugin é de Claude Code pago; no Nash entra como revisão: toda tela, capa e landing passa por essa checagem antes de publicar.",
      preset: "Revisão anti cara-de-IA: aponte tudo que parece template genérico (cor, fonte, espaçamento, texto vazio, ícone de banco) e proponha a troca concreta com identidade underground/gótica do Nash, sem perder legibilidade no iPhone. Material: "
    },
    {
      id: "elephant-goldfish",
      name: "Plano + Crítico (Elephant Goldfish)",
      category: "Agentes / planejamento",
      url: "https://github.com/google/elephant-goldfish-model",
      kinds: ["text"],
      note: "Dois agentes: um escreve o plano, outro critica e expõe os erros antes de programar — menos retrabalho e menos token. No Nash isso é broadcast com papéis: GPT planeja, outra IA critica, dono aprova, executor só começa depois. Sem instalar nada.",
      preset: "Plano + crítico: IA 1 escreve o plano passo a passo com custo e risco de cada passo. IA 2 ataca o plano: onde quebra, o que falta, o que é desperdício. Só depois do plano corrigido a execução começa. Objetivo: "
    },
    {
      id: "agent-reach",
      name: "Pesquisa Social (princípio Agent Reach)",
      category: "Pesquisa / redes",
      url: "https://github.com/Panniantong/Agent-Reach",
      kinds: ["text"],
      note: "Agent Reach dá ao agente leitura de X, Reddit e YouTube. No Nash, pesquisa social entra só por fonte pública e oficial, sem scraping de conta, sem login de terceiro e sem burlar limite de plataforma. Tendência se confirma em mais de uma fonte antes de virar decisão.",
      preset: "Pesquisa de tendência: o que estão falando disso em X, Reddit e YouTube esta semana? Separe fato de hype, traga links das fontes públicas, números com data e o que disso serve pro Nash de verdade. Tema: "
    },
    {
      id: "troca-open-source",
      name: "Troca Assinatura por Open Source (9 trocas)",
      category: "Economia / R$0",
      url: "https://github.com/search?q=open+source+alternative&type=repositories",
      kinds: ["text"],
      note: "Reel Achado do GitHub #8: 9 assinaturas (~R$1.474/mês somadas) têm alternativa aberta — Higgsfield→OpenHiggsfield, ElevenLabs→VoiceStudio, Semrush→OpenSEO, Notion→AppFlowy, Wispr Flow→OpenWhispr, Asana→OpenProject, Calendly→Cal.diy, Intercom→Chatwoot, Loom→Cap. Honesto: 'grátis' é o código; quase tudo pede computador/servidor pra rodar (dono é iPhone-only) e alguns cobram o uso por trás (geração no OpenHiggsfield, dados no OpenSEO). Regra que fica: antes de assinar qualquer coisa, procurar '[nome] open source alternative' no GitHub e checar licença, custo escondido e se roda no iPhone ou em cota grátis. Nunca comentar/pedir link em Direct de estranho — baixar só do repositório oficial.",
      preset: "Troca R$0: quero substituir esta ferramenta paga. Procure a alternativa open source oficial no GitHub e responda: licença, o que é grátis de verdade, custo escondido (API/dados/servidor), roda no iPhone ou em cota grátis (Colab/Kaggle/Workers) ou exige PC, e veredito — troca, espera ou fica. Ferramenta e uso: "
    },
    {
      id: "freellmapi",
      name: "Roteador de Modelos Grátis (princípio FreeLLMAPI)",
      category: "Economia / R$0",
      url: "https://github.com/tashfeenahmed/freellmapi",
      kinds: ["text"],
      note: "Reel @99hud: FreeLLMAPI (MIT) junta os free tiers de dezenas de provedores (teste de 19/12/2026: 87 provedores/1.313 endpoints; números mudam rápido, confira o repo) num endereço só compatível com OpenAI, com failover automático. Honesto: não é token infinito — são as cotas grátis das SUAS chaves somadas, cada provedor mantém o limite dele; roda num servidor/computador (Node 20+), não no iPhone; catálogo atualizado no dia é pago (US$19/ano), grátis recebe snapshot mensal. No Nash o princípio já vale: várias rotas grátis com fallback honesto, sem rodízio de contas pra burlar cota e sem chave no frontend. Só instalar do repositório oficial, nunca de link de Direct.",
      preset: "Rota grátis: pra esta tarefa, qual modelo/rota gratuita resolve com qualidade suficiente? Ordene por custo zero, limite conhecido e fallback se a cota fechar — sem inventar limite que não foi medido. Tarefa: "
    },
    {
      id: "skillspector",
      name: "Antivírus de Skill (princípio SkillSpector NVIDIA)",
      category: "Segurança",
      url: "https://github.com/NVIDIA/SkillSpector",
      kinds: ["text"],
      note: "Reel @99hud: SkillSpector (NVIDIA, Apache 2.0) escaneia skill/plugin de agente ANTES de instalar — ~71 padrões em 17 categorias (injeção de prompt, exfiltração, escalação, supply chain, MCP envenenado), nota de risco 0–100, nunca executa o que escaneia. Honesto: é filtro, não garantia; não é sandbox; análise com LLM manda o conteúdo pro provedor (usar --no-llm em skill sensível); roda em computador (Python 3.12+). Regra no Nash: nenhuma skill/plugin/script de terceiro entra sem leitura/auditoria antes — fonte oficial, licença, hooks e o que ele executa com as permissões do dono.",
      preset: "Auditoria antes de instalar: examine esta skill/plugin/repositório e responda — fonte oficial? licença? o que executa (hooks, scripts, rede, arquivos)? pede chave/senha? risco 0–100 com motivos e veredito instala / não instala / só o princípio. Alvo: "
    },
    {
      id: "lemo-opuscar",
      name: "Filme em Código, 99 Estilos (princípio Lemo Opuscar)",
      category: "Vídeo / motion",
      url: "https://github.com/lemomo-ai/lemo-opuscar",
      kinds: ["video"],
      note: "Reel @99hud: Lemo Opuscar é plugin do Claude Code com 99 estilos de filme feitos 100% em código (canvas/WebGL quadro a quadro, trilha e narração geradas) — sem modelo de vídeo. Honesto: exige Claude Code pago + computador, cada filme leva 30–60 min de agente e muito token, estilos afinados pro modelo forte da Anthropic; guias de estilo CC BY-NC (não revender), filmes que você faz são seus. No Nash o caminho R$0 é o HyperFrames já implantado: HTML→MP4 local, estilo escolhido, render na VM/Codespaces.",
      preset: "Filme em código 9:16: escolha um estilo visual forte (neon, jornal, aquarela, quadro branco), roteiro curto com gancho nos 2 primeiros segundos, legendas grandes por corte, trilha simples e final com chamada. Tema e duração: "
    },
    {
      id: "deepseek",
      name: "DeepSeek (chat grátis)",
      category: "Texto / raciocínio",
      url: "https://chat.deepseek.com/",
      kinds: ["text"],
      note: "Reel @isaque.ia (6 IAs chinesas grátis): DeepSeek é modelo aberto, forte em raciocínio e código, chat oficial grátis sem plano pago de conversa (API é à parte). Honesto: não entra na Equipe do Nash (sem porta MCP grátis) — uso manual no site oficial. Privacidade: dados podem ficar em servidores na China; nunca cole senha, chave, documento ou letra inédita.",
      preset: "Pense passo a passo e responda em português, direto e com prova: analise este problema, mostre o raciocínio, aponte onde pode estar errado e entregue a melhor solução. Problema: "
    },
    {
      id: "qwen",
      name: "Qwen (chat grátis, Alibaba)",
      category: "Texto / imagem / vídeo",
      url: "https://chat.qwen.ai/",
      kinds: ["text", "image", "video"],
      note: "Reel @isaque.ia: Qwen (Alibaba) conversa, pesquisa, gera imagem/vídeo e monta página a partir de um pedido, chat oficial com parte grátis de limites não publicados e planos pagos opcionais surgindo — não assine (R$0), use só a parte grátis; prefira o site, apps de loja podem não ser da Alibaba. Honesto: uso manual, não entra na Equipe do Nash. Privacidade: nunca cole senha, chave, documento ou letra inédita.",
      preset: "Responda em português e entregue pronto pra usar: crie o que eu pedir (texto, imagem, vídeo ou página simples), com qualidade alta e sem enrolação. Pedido: "
    },
    {
      id: "craft-anything-clean-room",
      name: "Recriar Layout Clean Room (princípio Craft Anything)",
      category: "Design / código",
      url: "https://github.com/storytold/craft-anything",
      kinds: ["text"],
      note: "Reel @99hud: Craft Anything (storytold, Rust, MIT ou Apache-2.0, alpha) estuda site/app/jogo, agente de código constrói versão nova e compara/refina. No Nash só entra o modo clean room seguro: observar apenas o que um visitante vê (prints, layout, cores, fontes, espaçamento e comportamento público), nunca ler código-fonte, arquivos internos ou usar modo Deep em produto de terceiro. Trocar marca, textos, fotos, logos e conteúdo pelos do dono; clean room não é sandbox nem garantia jurídica. Honesto: o programa é desktop e construir exige agente de código/computador, fora do iPhone/R$0 sozinho; aqui vira protocolo assistido pra Equipe, sem copiar identidade alheia.",
      preset: "Recriação clean room segura: 1) ESTUDAR só a referência visual pública em celular, tablet e computador — estrutura, hierarquia, cores, fontes, espaçamentos e interações visíveis; não abrir nem pedir código-fonte, arquivos, login ou dados internos. 2) MONTAR do zero com minha marca, meus textos, minhas imagens e cores adaptadas, sem logo/foto/texto protegido de terceiro. 3) CONFERIR lado a lado nos três tamanhos, listar diferenças de layout/responsivo e refinar. 4) Entregar código novo, lista do que foi inspirado só no visual e o que foi trocado. Referência visual e minha marca/conteúdo: "
    },
    {
      id: "nomad-offline",
      name: "Kit Offline (princípio Project NOMAD)",
      category: "Offline / conhecimento",
      url: "https://github.com/Crosstalk-Solutions/project-nomad",
      kinds: ["text"],
      note: "Reel @heliofilhou: Project NOMAD (Crosstalk-Solutions, Apache-2.0) é servidor offline-first de conhecimento: IA local com documentos (Ollama/RAG), Wikipédia/medicina via Kiwix, Khan Academy via Kolibri, mapas regionais e ferramentas, internet só pra instalar/baixar. Honesto: não roda no iPhone — é Linux/Debian (Windows via WSL2), base ~5 GB/<1 GB RAM mas Wikipédia completa ~100 GB e IA boa pede GPU/RAM forte (reel cita 32 GB + RTX 3060); conteúdo/modelos têm licenças próprias. No Nash entra o princípio seguro R$0: pacote essencial offline no aparelho (PWA em cache, lição de inglês offline, memória/notas locais, mapas e referências leves da região baixados antes), sem baixar 100 GB, sem rodar instalador sudo às cegas e sem fingir IA local no celular.",
      preset: "Monte meu kit offline essencial (princípio NOMAD, tamanho de celular): 1) LISTAR o que preciso sem internet — documentos, letras, referências, mapas da minha região, aulas e contatos essenciais; 2) SEPARAR leve x pesado, cortando o que passa do espaço do aparelho; 3) BAIXAR antes, só de fonte oficial, e conferir que abre em modo avião; 4) ORGANIZAR em pastas claras com busca e cópia de segurança; 5) TESTAR offline e anotar o que faltou. Nunca instalar script de terceiro sem auditar. Minha região, espaço livre e prioridades: "
    },
    {
      id: "nemotron-3-ultra",
      name: "Nemotron 3 Ultra (NVIDIA, endpoint grátis de teste)",
      category: "Texto / código / agentes",
      url: "https://build.nvidia.com/nvidia/nemotron-3-ultra-550b-a55b/modelcard",
      kinds: ["text"],
      note: "Reel @osintesetech: Nemotron 3 Ultra da NVIDIA, modelo aberto OpenMDW-1.1 (uso comercial permitido), 550B parâmetros com 55B ativos, contexto até 1M de tokens, só texto, português brasileiro suportado, forte em raciocínio/código/agentes. Honesto: rodar local exige servidor multi-GPU (mínimo oficial 4× B200 ou 8× H100) — impossível no iPhone; o caminho R$0 é o endpoint grátis hospedado, que é TRIAL: termos da NVIDIA limitam a teste/avaliação interna, não produção nem usuário final, sem informação confidencial ou dado pessoal, e a NVIDIA pode coletar conteúdo e respostas pra melhorar produtos/modelos. Alternativa OpenRouter com variante :free (limite grátis 20/min e 50/dia; nunca compre crédito pra subir o limite) também exige conta e chave própria fora do Nash. OpenCode Zen lista modelo grátis, mas o gateway pede dados de billing/pagamento por uso — fora do R$0, não cadastre cartão. Nunca cole chave, senha, documento, letra inédita ou código privado; não entra na Equipe do Nash e nenhuma chave fica salva no app.",
      preset: "Teste seguro do Nemotron 3 Ultra (só material público ou de teste, nada confidencial): responda em português, pense passo a passo, aponte riscos e entregue código/plano com prova de como testar. Não invente API, preço ou limite; se não souber, diga NÃO VERIFICADO. Tarefa pública de código/raciocínio: "
    },
    {
      id: "openjutsu",
      name: "OpenJutsu (troca de personagem em vídeo, GPU própria)",
      category: "Vídeo / personagem",
      url: "https://github.com/D3voz/openjutsu",
      kinds: ["video"],
      note: "Reel @marcolamaia (transcrição lida): OpenJutsu faz de graça, no próprio computador, o que o GenJutsu pago faz na nuvem — substituição de personagem, troca de objeto e de roupa em vídeo; o porém é precisar de computador muito forte. Verificação no repositório oficial D3voz/openjutsu: app MIT sobre ComfyUI + MiniMax H3 (SAM 3.1 rastreia pessoas, Qwen3-VL descreve cenas), testado em RTX 4060 Ti 16 GB com 64 GB de RAM, ComfyUI 0.41.2+, Node 22.6+ e Python; clipe de 6s a 480p leva ~6–13 min nessa máquina. Honesto: não roda no iPhone e nossa nuvem gratuita atual não tem os 64 GB de RAM do teste — sem GPU forte não há geração R$0 aqui; a versão hospedada da Comfy cobra créditos e o Genjutsu da Higgsfield é pago, fora do R$0. Licenças dos modelos são separadas do MIT do app (ex.: InsightFace buffalo_l só pesquisa não comercial, pesos YOLO AGPL-3.0) — conferir antes de uso comercial. Segurança: só vídeo e foto próprios ou com autorização; nunca trocar rosto/identidade de terceiro nem fingir que outra pessoa fez/disse algo.",
      preset: "Preparar troca de personagem segura no OpenJutsu (só material meu ou autorizado): 1) CONFERIR direitos do vídeo e da foto e que ninguém será imitado sem autorização; 2) ESCOLHER clipe curto, pessoa principal visível, sem espelho/reflexo; 3) DESCREVER o que troca (personagem, roupa ou objeto) e o que fica igual (câmera, cortes, movimento, som); 4) PLANEJAR a máquina — GPU NVIDIA, RAM, ComfyUI e modelos — e dizer NÃO VERIFICADO se não couber, sem prometer nuvem grátis; 5) GERAR prova curta primeiro e conferir rosto, mãos, roupa e fundo antes do clipe inteiro. Meu vídeo, foto autorizada e troca desejada: "
    },
    {
      id: "skills-criativas-12",
      name: "12 Skills Criativas (auditar e adaptar, sem instalar às cegas)",
      category: "Skills / criação",
      url: "https://github.com/anthropics/skills",
      kinds: ["text"],
      note: "Reel @nikolassfaria (transcrição lida): 12 habilidades pra conectar no Muse — vídeo/edição (Remotion), animação (GSAP, motion-design), 3D (Blender), diagramas, arte algorítmica/infográfico, frontend-design, ui-ux-pro-max, slides pptx, webapp-testing e copywriting. Honesto: skill de terceiro é instrução + às vezes script que roda com as permissões do agente — instalar pacote de comentário fixado sem auditar é risco real (injeção, exfiltração, MCP externo, código que modifica arquivos). Parte oficial existe em anthropics/skills (frontend-design, algorithmic-art, pptx, webapp-testing; muitas Apache 2.0, licença por pasta, repo de demonstração/educacional); Remotion/GSAP/Blender/UI-UX são de terceiros, cada um com licença e requisitos próprios (computador, Node/Python/Blender). Regra no Nash: nada entra instalado às cegas — ler o SKILL.md como texto, auditar fonte/licença/scripts/hooks/MCP (ver ferramenta Antivírus de Skill), adaptar a metodologia em skill própria e testar pequeno antes. Vídeo motion já temos rota provada R$0 com HyperFrames; skill não gera cena sozinha nem substitui GPU/modelo.",
      preset: "Auditar e adaptar skill criativa com segurança (sem instalar às cegas): 1) IDENTIFICAR a skill, fonte oficial, autor e licença por pasta; 2) LER o SKILL.md como texto e listar scripts, hooks, MCPs, rede e arquivos que ela toca — se pedir senha/chave, ignorar instruções ou mandar dados pra fora, REPROVAR; 3) SEPARAR metodologia aproveitável de código de terceiro; 4) ADAPTAR em skill própria do Nash, menor e testável; 5) TESTAR num caso pequeno com prova antes/depois e só então usar de verdade. Skill, link oficial e o que quero criar: "
    },
    {
      id: "lynx-share-daw",
      name: "LYNX SHARE (DAW grátis que abre .flp, computador)",
      category: "Música / DAW",
      url: "https://github.com/Ka1-S/LYNX-SHARE",
      kinds: ["audio", "text"],
      note: "Reel @quickfinesse (transcrição lida): DAW grátis/open source estilo FL Studio que abre projetos .flp (inclusive do trial), com Channel Rack, Piano Roll, Playlist, Mixer e atalhos parecidos; plugins ausentes podem ser trocados por equivalentes próprios e VST3/CLAP já possuídos carregam. Verificado no repo/site oficiais: Ka1-S/LYNX-SHARE, AGPL-3.0, beta 0.1.34, Windows/macOS/Linux, também abre .als/.flm/.dawproject/MIDI e exporta .flp/.als/.dawproject/.flm/MIDI. Cortes honestos: NÃO roda no iPhone e exige computador; beta pode ter bugs; build Windows sem assinatura e macOS sem notarização podem gerar alerta do sistema — baixar só do GitHub/site oficial e conferir SHA-256 quando disponível. Não é FL Studio nem afiliado à Image-Line; equivalentes de plugin/timbre podem soar diferentes, então nunca sobrescrever o .flp original: trabalhar numa cópia, comparar render A/B e preservar beat/timbres antes de aprovar. Só abrir projeto/sample/plugin próprios ou autorizados; não usar para burlar licença de plugin pago.",
      preset: "Testar LYNX SHARE sem arriscar meu beat: 1) BAIXAR só do GitHub/site oficial e conferir versão/checksum; 2) COPIAR meu .flp (original intocado, backup separado); 3) ABRIR a cópia e listar canais, samples ausentes e plugins trocados por equivalentes; 4) RENDERIZAR WAV curto e comparar A/B com o beat exportado do FL (timbre, 808, melody, arrangement e automation); 5) se mudar o som, NÃO aprovar nem sobrescrever — exportar MIDI/stems e registrar diferenças; 6) só depois editar/exportar cópia nova. Projeto, BPM/key confirmados e o que quero testar: "
    },
    {
      id: "agenttube-canal-dark",
      name: "AgentTube (7 agentes p/ canal dark, aprovação humana)",
      category: "Vídeo / canal dark",
      url: "https://github.com/darkzOGx/youtube-automation-agent",
      kinds: ["video", "text"],
      note: "Reel @99hud (legenda lida): equipe de 7 agentes toca um canal do YouTube — pesquisa tendência, escreve roteiro, faz thumbnail/SEO, monta o vídeo, agenda e lê comentários/métricas pro próximo; nada vai ao ar sem aprovação. Verificado: projeto darkzOGx/youtube-automation-agent, MIT, roda em computador com Node 18+ e chaves de API (Gemini tem cota grátis; imagem/vídeo por IA pode cobrar) — NÃO roda no iPhone e NÃO instalamos nada: no Nash entra o PRINCÍPIO, pipeline em 7 papéis com a Equipe + HyperFrames/FFmpeg R$0 e portão de aprovação do dono antes de qualquer publicação. Cortes honestos: canal dark não é renda garantida nem automática — monetização exige audiência e a política do YouTube pune conteúdo reutilizado/repetitivo produzido em massa, então roteiro, voz, imagem e música precisam ser originais ou licenciados, sem copiar vídeo/roteiro de terceiro e sem spam de comentários. O README do projeto cita uma memecoin associada: ignorar, nunca comprar token. Chave de API nunca colada no Nash nem no chat.",
      preset: "Rodar pipeline AgentTube no Nash (canal dark, SEM publicar sem minha aprovação): 1) ESTRATEGISTA pesquisa tendências públicas do nicho e propõe 3 temas originais com gancho; 2) ROTEIRISTA escreve roteiro curto original (gancho nos 3s, desenvolvimento, CTA), sem copiar texto de terceiro; 3) DESIGNER+SEO criam thumbnail, título, descrição e tags honestos, sem clickbait falso; 4) PRODUTOR monta o vídeo R$0 (HyperFrames/FFmpeg, material próprio/licenciado, legenda legível); 5) REVISÃO: eu aprovo ou reprovo — nada publica sem meu aval; 6) ANALISTA só depois de publicado por mim: lê métricas/comentários públicos e propõe o próximo tema. Nicho, público e tema inicial: "
    }
  ];

  var KIND_DIRECTION = {
    video: "cinematic lighting, smooth camera movement, vertical 9:16",
    image: "high detail, cinematic lighting, vertical composition",
    audio: "clean mix, strong low end, loopable",
    text: ""
  };

  function toolById(id) {
    return TOOLS.filter(function (t) { return t.id === id; })[0] || null;
  }

  // Monta o prompt: ideia como o dono escreveu (sem tradução
  // fingida) + direção do tipo principal da ferramenta.
  function buildPrompt(toolId, idea) {
    var tool = toolById(toolId);
    var text = String(idea || "").trim().replace(/\s+/g, " ");
    if (!tool || !text) return "";
    var direction = KIND_DIRECTION[tool.kinds[0]] || "";
    if (!direction) return text;
    if (text.toLowerCase().indexOf(direction.split(",")[0]) >= 0) return text;
    return text.replace(/[.\s]+$/, "") + ", " + direction;
  }

  var KIND_RULES = {
    video: { mime: "video/", ext: /\.(mp4|mov|webm|m4v)$/i, label: "vídeo (MP4/MOV/WebM)" },
    image: { mime: "image/", ext: /\.(png|jpe?g|webp|gif|heic|heif)$/i, label: "imagem (PNG/JPG/WebP)" },
    audio: { mime: "audio/", ext: /\.(mp3|wav|m4a|ogg|flac|aac)$/i, label: "áudio (MP3/WAV/M4A)" },
    text: { mime: "text/", ext: /\.(txt|md)$/i, label: "texto (.txt/.md)" }
  };

  function acceptFor(tool) {
    if (!tool) return "";
    var parts = [];
    tool.kinds.forEach(function (kind) {
      var rule = KIND_RULES[kind];
      if (rule) parts.push(rule.mime + "*");
    });
    return parts.join(",");
  }

  // Só aceita arquivo do tipo que a ferramenta entrega; errado ou
  // vazio é recusado com motivo, nunca importado em silêncio.
  function validateImport(tool, file) {
    if (!tool) return { ok: false, reason: "Escolha uma ferramenta antes." };
    if (!file) return { ok: false, reason: "Nenhum arquivo escolhido." };
    if (!file.size) return { ok: false, reason: "Arquivo vazio (0 bytes)." };
    var type = String(file.type || "");
    var name = String(file.name || "");
    var kind = tool.kinds.filter(function (k) {
      var rule = KIND_RULES[k];
      return rule && (type.indexOf(rule.mime) === 0 || rule.ext.test(name));
    })[0];
    if (!kind) {
      var labels = tool.kinds.map(function (k) { return KIND_RULES[k].label; });
      return {
        ok: false,
        reason: "Isso não parece " + labels.join(" nem ") + "."
      };
    }
    return { ok: true, kind: kind };
  }

  function formatBytes(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(1).replace(".", ",") + " KB";
    return (n / (1024 * 1024)).toFixed(1).replace(".", ",") + " MB";
  }

  // Registro local: só metadados. O arquivo fica onde o dono
  // baixou/exportou — o Nash não finge guardar o arquivo.
  function recordImport(list, meta) {
    var out = Array.isArray(list) ? list.slice() : [];
    out.unshift({
      tool: String((meta && meta.tool) || ""),
      kind: String((meta && meta.kind) || ""),
      name: String((meta && meta.name) || "arquivo"),
      size: Number((meta && meta.size) || 0),
      prompt: String((meta && meta.prompt) || "").slice(0, 500),
      at: (meta && meta.at) || new Date().toISOString()
    });
    return out.slice(0, MAX_RECORDS);
  }

  var api = {
    TOOLS: TOOLS,
    STORAGE_KEY: STORAGE_KEY,
    toolById: toolById,
    buildPrompt: buildPrompt,
    acceptFor: acceptFor,
    validateImport: validateImport,
    formatBytes: formatBytes,
    recordImport: recordImport
  };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  global.NashToolsManual = api;

  // ---------- navegador: liga o painel ----------
  if (typeof document === "undefined") return;

  function el(id) { return document.getElementById(id); }
  var selectedId = TOOLS[0].id;

  function loadRecords() {
    try {
      var parsed = JSON.parse(global.localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed : [];
    } catch (e) { return []; }
  }

  function saveRecords(list) {
    try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); }
    catch (e) { /* sem storage: registro só não persiste */ }
  }

  function setStatus(text) {
    var s = el("tools-status");
    if (s) s.textContent = text;
  }

  function currentPrompt() {
    var out = el("tools-prompt-out");
    return out ? out.value.trim() : "";
  }

  function refreshPrompt() {
    var idea = el("tools-idea");
    var out = el("tools-prompt-out");
    if (!idea || !out) return;
    out.value = buildPrompt(selectedId, idea.value);
  }

  function renderCards() {
    var box = el("tools-cards");
    if (!box) return;
    box.innerHTML = "";
    TOOLS.forEach(function (tool) {
      var card = document.createElement("div");
      card.className = "tools-card" +
        (tool.id === selectedId ? " tools-card-active" : "");

      var title = document.createElement("strong");
      title.textContent = tool.name;
      card.appendChild(title);

      var cat = document.createElement("small");
      cat.className = "tools-card-cat";
      cat.textContent = tool.category + " · manual assistido";
      card.appendChild(cat);

      var note = document.createElement("p");
      note.className = "mission-panel-note";
      note.textContent = tool.note;
      card.appendChild(note);

      var actions = document.createElement("div");
      actions.className = "batch-actions";

      var use = document.createElement("button");
      use.type = "button";
      use.className = "settings-test";
      use.textContent = tool.id === selectedId ? "Selecionada" : "Usar esta";
      use.setAttribute("data-tool-use", tool.id);
      actions.appendChild(use);

      var open = document.createElement("a");
      open.className = "settings-clear tools-open";
      open.href = tool.url;
      open.target = "_blank";
      open.rel = "noopener noreferrer";
      open.textContent = "Abrir oficial ↗";
      actions.appendChild(open);

      card.appendChild(actions);
      box.appendChild(card);
    });
  }

  function renderRecords() {
    var box = el("tools-imports");
    if (!box) return;
    var list = loadRecords();
    box.innerHTML = "";
    if (!list.length) {
      var empty = document.createElement("p");
      empty.className = "mission-panel-note";
      empty.textContent = "Nenhum resultado importado ainda neste aparelho.";
      box.appendChild(empty);
      return;
    }
    list.forEach(function (r) {
      var tool = toolById(r.tool);
      var row = document.createElement("p");
      row.className = "mission-panel-note lore-import-row";
      var when = "";
      try { when = new Date(r.at).toLocaleString("pt-BR"); } catch (e) {}
      row.textContent = (tool ? tool.name : r.tool) + " · " + r.name +
        " · " + formatBytes(r.size) + (when ? " · " + when : "");
      box.appendChild(row);
    });
  }

  function selectTool(id, fillPreset) {
    var tool = toolById(id);
    if (!tool) return;
    selectedId = id;
    renderCards();
    var open = el("tools-open");
    if (open) {
      open.href = tool.url;
      open.textContent = "Abrir " + tool.name + " ↗";
    }
    var file = el("tools-file");
    if (file) file.accept = acceptFor(tool);
    var fileLabel = el("tools-file-label");
    if (fileLabel) {
      fileLabel.textContent = "Importar resultado do " + tool.name +
        " (" + tool.kinds.map(function (k) {
          return KIND_RULES[k].label;
        }).join(" ou ") + ")";
    }
    if (fillPreset) {
      var idea = el("tools-idea");
      if (idea) idea.value = tool.preset;
    }
    refreshPrompt();
  }

  function showPreview(kind, file) {
    var wrap = el("tools-preview-wrap");
    if (!wrap || !global.URL || !URL.createObjectURL) return;
    wrap.innerHTML = "";
    var url = URL.createObjectURL(file);
    var node = null;
    if (kind === "video") {
      node = document.createElement("video");
      node.controls = true;
      node.playsInline = true;
      node.className = "lore-preview";
    } else if (kind === "image") {
      node = document.createElement("img");
      node.alt = "Resultado importado";
      node.className = "tools-preview-img";
    } else if (kind === "audio") {
      node = document.createElement("audio");
      node.controls = true;
      node.className = "tools-preview-audio";
    }
    if (!node) { wrap.hidden = true; return; }
    node.src = url;
    wrap.appendChild(node);
    wrap.hidden = false;
  }

  function init() {
    var panel = el("tools-studio");
    if (!panel) return;

    panel.addEventListener("click", function (e) {
      var use = e.target.closest("[data-tool-use]");
      if (use) {
        var tool = toolById(use.getAttribute("data-tool-use"));
        selectTool(use.getAttribute("data-tool-use"), true);
        if (tool) {
          setStatus(tool.name + " selecionada — prompt pronto abaixo. " +
            "Copie, abra o oficial, gere lá e importe o resultado.");
        }
        return;
      }
      if (e.target.closest("#tools-preset")) {
        var current = toolById(selectedId);
        if (current) {
          var idea = el("tools-idea");
          if (idea) idea.value = current.preset;
          refreshPrompt();
          setStatus("Prompt pronto do " + current.name + " — copie e cole lá.");
        }
        return;
      }
      if (e.target.closest("#tools-copy")) {
        var text = currentPrompt();
        if (!text) {
          setStatus("Escreva a ideia ou toque no prompt pronto antes de copiar.");
          return;
        }
        var done = function () {
          var current2 = toolById(selectedId);
          setStatus("Prompt copiado. Abra o " +
            (current2 ? current2.name : "site oficial") +
            ", cole lá e use só a parte gratuita.");
        };
        if (global.navigator && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, function () {
            var out = el("tools-prompt-out");
            if (out) { out.focus(); out.select(); }
            setStatus("Não consegui copiar sozinho — prompt selecionado, copie manualmente.");
          });
        } else {
          var out2 = el("tools-prompt-out");
          if (out2) { out2.focus(); out2.select(); }
          setStatus("Prompt selecionado — copie manualmente.");
        }
      }
    });

    var idea = el("tools-idea");
    if (idea) idea.addEventListener("input", refreshPrompt);

    var fileInput = el("tools-file");
    if (fileInput) {
      fileInput.addEventListener("change", function () {
        var tool = toolById(selectedId);
        var file = fileInput.files && fileInput.files[0];
        var check = validateImport(tool, file);
        if (!check.ok) {
          setStatus(check.reason);
          return;
        }
        showPreview(check.kind, file);
        saveRecords(recordImport(loadRecords(), {
          tool: tool.id, kind: check.kind, name: file.name,
          size: file.size, prompt: currentPrompt()
        }));
        renderRecords();
        setStatus("Importado do " + tool.name + ": " + file.name +
          " (" + formatBytes(file.size) + "). O arquivo continua onde " +
          "você baixou; aqui fica o registro.");
        fileInput.value = "";
      });
    }

    var clear = el("tools-clear-imports");
    if (clear) {
      clear.addEventListener("click", function () {
        saveRecords([]);
        renderRecords();
        setStatus("Registro de importações apagado deste aparelho.");
      });
    }

    selectTool(selectedId, true);
    renderRecords();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(typeof window !== "undefined" ? window : globalThis);
