document.addEventListener("DOMContentLoaded", () => {
  const byId = id => document.getElementById(id);
  const loginForm = byId("login-form"), loginEmail = byId("login-email"), otpForm = byId("otp-form"), otpInput = byId("login-otp"), otpStatus = byId("otp-status"), loginPanel = byId("login-panel");
  const appContent = byId("app-content"), loginError = byId("login-error"), logout = byId("logout-button");
  const form = byId("chat-form"), input = byId("user-input"), messages = byId("messages");
  const notice = document.querySelector(".notice");
  const providerSelect = byId("ai-provider");
  const voiceButton = byId("voice-command"), voiceStatus = byId("voice-status");
  if (!loginForm || !password || !loginPanel || !appContent || !form || !input || !messages) {
    console.error("NASH: elementos essenciais da interface não encontrados."); return;
  }
  const history = [];
  function showLogin(message = "") {
    loginPanel.hidden = false; appContent.hidden = true; loginError.textContent = message;
    password.value = ""; password.focus();
  }
  function showApp() {
    loginPanel.hidden = true; appContent.hidden = false; loginError.textContent = ""; input.focus();
    loadMemory();
  }
  function addImage(dataUri, alt = "Imagem gerada pelo NASH") {
    if (typeof dataUri !== "string" || !dataUri.startsWith("data:image/")) return;
    const media = document.createElement("div"); media.className = "generated-media";
    const image = document.createElement("img"); image.src = dataUri; image.alt = alt;
    image.loading = "lazy"; image.className = "nash-generated-image";
    const download = document.createElement("a"); download.href = dataUri;
    download.download = "nash-image.jpg"; download.textContent = "Salvar imagem";
    download.className = "generated-download";
    media.append(image, download); messages.appendChild(media);
    messages.scrollTop = messages.scrollHeight;
  }
  function addComfyMedia(file) {
    if (!file || typeof file.filename !== "string") return;
    const query = new URLSearchParams({
      filename: file.filename, subfolder: file.subfolder || "", type: file.type || "output",
    });
    const url = "/api/comfyui/output?" + query.toString();
    const media = document.createElement("div"); media.className = "generated-media";
    let element;
    if (file.mediaKind === "video") {
      element = document.createElement("video"); element.controls = true; element.playsInline = true;
    } else {
      element = document.createElement("img"); element.alt = "Resultado gerado pelo ComfyUI"; element.loading = "lazy";
    }
    element.src = url; element.className = file.mediaKind === "video" ? "nash-generated-video" : "nash-generated-image";
    const download = document.createElement("a"); download.href = url;
    download.download = file.filename; download.textContent = "Abrir / salvar resultado";
    download.className = "generated-download";
    media.append(element, download); messages.appendChild(media); messages.scrollTop = messages.scrollHeight;
  }
  async function monitorComfyJob(promptId) {
    if (typeof promptId !== "string" || !/^[a-f0-9-]{16,80}$/i.test(promptId)) return;
    if (notice) notice.textContent = "ComfyUI recebeu o workflow. Acompanhando a execução sem bloquear novos comandos…";
    for (let attempt = 0; attempt < 18; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 2500));
      try {
        const response = await fetch("/api/comfyui/jobs/" + encodeURIComponent(promptId), {
          credentials: "same-origin", signal: AbortSignal.timeout(8000),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível consultar o workflow.");
        if (data.state === "completed") {
          if (Array.isArray(data.outputs) && data.outputs.length) {
            data.outputs.forEach(addComfyMedia);
            if (notice) notice.textContent = "COMFYUI · RESULTADO ENTREGUE · " + data.outputs.length + " arquivo(s)";
          } else if (notice) notice.textContent = "COMFYUI · EXECUÇÃO CONCLUÍDA, MAS SEM ARQUIVOS DE SAÍDA.";
          return;
        }
      } catch (error) {
        if (notice) notice.textContent = "COMFYUI · A execução continua em segundo plano; a consulta falhou temporariamente.";
      }
    }
    if (notice) notice.textContent = "COMFYUI · O workflow ainda pode estar executando. ID: " + promptId;
    addMessage("O workflow continua em execução. ID para consulta: " + promptId, "assistant");
  }
  function addMessage(content, role) {
    const node = document.createElement("div");
    node.className = "message " + (role === "user" ? "user-message" : "nash-message");
    node.textContent = content; messages.appendChild(node); messages.scrollTop = messages.scrollHeight;
  }
  async function checkSession() {
    try {
      const response = await fetch("/api/session", { credentials: "same-origin" });
      const data = await response.json();
      if (response.ok && data.authenticated) showApp(); else showLogin();
    } catch { showLogin("Não foi possível conectar ao servidor. Tente novamente."); }
  }
  loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    const email = (loginEmail?.value || "").trim().toLowerCase();
    if (!email || !loginEmail?.checkValidity()) return loginEmail?.focus();
    const button = loginForm.querySelector("button[type='submit']");
    button.disabled = true; loginError.textContent = "Enviando código seguro...";
    try {
      const response = await fetch("/api/login/request-code", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({}),
      });
      const data = await response.json();
      if (!response.ok) { loginError.textContent = data.message || data.error || "Não foi possível enviar o código."; return; }
      if (otpForm) otpForm.hidden = false;
      loginError.textContent = "Se o endereço estiver cadastrado, o código foi enviado. Confira sua caixa de entrada e spam.";
      otpInput?.focus();
    } catch { loginError.textContent = "Falha de conexão. Tente novamente."; }
    finally { button.disabled = false; }
  });
  if (otpForm) otpForm.addEventListener("submit", async event => {
    event.preventDefault();
    const otp = (otpInput?.value || "").trim();
    if (!/^[0-9]{6}$/.test(otp)) { if (otpStatus) otpStatus.textContent = "Informe o código de seis dígitos."; return; }
    const button = otpForm.querySelector("button[type='submit']");
    button.disabled = true; if (otpStatus) otpStatus.textContent = "Validando código...";
    try {
      const response = await fetch("/api/login/verify-code", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ otp }),
      });
      const data = await response.json();
      if (!response.ok) { if (otpStatus) otpStatus.textContent = data.message || data.error || "Código inválido ou expirado."; return; }
      showApp();
    } catch { if (otpStatus) otpStatus.textContent = "Falha de conexão. Tente novamente."; }
    finally { button.disabled = false; }
  });
  if (logout) logout.addEventListener("click", async () => {
    try { await fetch("/api/logout", { method: "POST", credentials: "same-origin" }); }
    finally { history.length = 0; messages.replaceChildren(); if (memoryEditor) memoryEditor.value = ""; memoryReady = false; showLogin("Sessão encerrada."); }
  });
  form.addEventListener("submit", async event => {
    event.preventDefault(); const message = input.value.trim(); if (!message) return input.focus();
    history.push({ role: "user", content: message }); addMessage(message, "user"); input.value = "";
    input.disabled = true; const buttons = [...form.querySelectorAll("button")]; buttons.forEach(button => button.disabled = true);
    if (notice) notice.textContent = "NASH está identificando a habilidade e preparando a execução...";
    try {
      const response = await fetch("/api/command", {
        method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
        body: JSON.stringify({ command: message, messages: history.slice(-10), provider: providerSelect ? providerSelect.value : "cloudflare" }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Não foi possível executar esse comando.");
      if (data.dataUri) addImage(data.dataUri);
      if (data.promptId) void monitorComfyJob(data.promptId);
      if (data.reply) { history.push({ role: "assistant", content: data.reply }); addMessage(data.reply, "assistant"); }
      if (notice) {
        const memory = data.memory;
        const memoryLabel = memory?.state === "loaded" ? "MEMÓRIA CARREGADA · v" + memory.version
          : memory?.state === "empty" ? "MEMÓRIA VAZIA" : "MEMÓRIA INDISPONÍVEL";
        notice.textContent = data.intent
          ? "COMANDO · " + data.intent.replaceAll("_", " ").toUpperCase() + " · " + (data.status || "concluído").toUpperCase()
          : "NASH CORE · " + (data.provider || "cloudflare").toUpperCase() + " · " + data.model + " · " + memoryLabel;
      }
    } catch (error) {
      addMessage(error.message || "Falha de conexão. Tente novamente.", "assistant");
      if (notice) notice.textContent = "Comando não concluído.";
    } finally { input.disabled = false; buttons.forEach(button => button.disabled = false); input.focus(); }
  });

  if (voiceButton) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      voiceButton.title = "Abrir teclado para usar o ditado do iPhone.";
      if (voiceStatus) voiceStatus.textContent = "Neste navegador, toque no microfone do teclado do iPhone para ditar seu comando.";
      voiceButton.addEventListener("click", () => {
        input.focus();
        if (voiceStatus) voiceStatus.textContent = "Teclado aberto: toque no ícone de microfone do teclado para falar com o NASH.";
      });
    } else {
      const recognition = new SpeechRecognition();
      recognition.lang = "pt-BR"; recognition.interimResults = false; recognition.maxAlternatives = 1;
      recognition.onstart = () => { voiceButton.textContent = "⏹"; if (voiceStatus) voiceStatus.textContent = "Ouvindo… fale seu comando em português."; };
      recognition.onresult = event => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) { input.value = transcript; if (voiceStatus) voiceStatus.textContent = "Comando reconhecido: " + transcript; form.requestSubmit(); }
      };
      recognition.onerror = event => { if (voiceStatus) voiceStatus.textContent = "Não foi possível reconhecer a voz (" + event.error + "). Você pode digitar ou usar o ditado do teclado."; };
      recognition.onend = () => { voiceButton.textContent = "🎙"; };
      voiceButton.addEventListener("click", () => {
        try { recognition.start(); } catch { recognition.stop(); }
      });
    }
  }

  const memoryEditor = byId("memory-content");
  const memoryStatus = byId("memory-status");
  const memoryLoad = byId("memory-load");
  const memorySave = byId("memory-save");
  const memoryClear = byId("memory-clear");
  let memoryVersion = 0;
  let memoryReady = false;

  async function loadMemory() {
    if (!memoryEditor || !memoryStatus) return;
    if (memoryLoad) memoryLoad.disabled = true;
    memoryStatus.textContent = "Carregando memória persistente...";
    try {
      const response = await fetch("/api/memory", { credentials: "same-origin" });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (!response.ok) throw new Error(data.error || "Memória indisponível.");
      memoryEditor.value = data.content || "";
      memoryVersion = data.version;
      memoryReady = true;
      memoryStatus.textContent = data.updatedAt
        ? "Memória carregada · última atualização: " + new Date(data.updatedAt).toLocaleString("pt-BR")
        : "Memória vazia. Adicione informações e salve para o NASH utilizá-las.";
    } catch (error) {
      memoryReady = false;
      memoryStatus.textContent = error.message || "Não foi possível carregar a memória.";
    } finally {
      if (memoryLoad) memoryLoad.disabled = false;
    }
  }

  async function saveMemory() {
    if (!memoryEditor || !memoryStatus || !memoryReady) return;
    const content = memoryEditor.value.trim();
    if (!content) { memoryStatus.textContent = "Digite algum conteúdo antes de salvar."; return; }
    if (memorySave) memorySave.disabled = true;
    memoryStatus.textContent = "Salvando memória...";
    try {
      const response = await fetch("/api/memory", {
        method: "PUT", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content, expectedVersion: memoryVersion }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (response.status === 409) { await loadMemory(); throw new Error("A memória mudou em outra sessão. Recarreguei a versão atual; revise antes de salvar novamente."); }
      if (!response.ok) throw new Error(data.error || "Não foi possível salvar a memória.");
      memoryVersion = data.version;
      memoryEditor.value = data.content;
      memoryStatus.textContent = "Memória salva · " + new Date(data.updatedAt).toLocaleString("pt-BR");
    } catch (error) {
      memoryStatus.textContent = error.message || "Falha ao salvar a memória.";
    } finally {
      if (memorySave) memorySave.disabled = false;
    }
  }

  async function clearMemory() {
    if (!memoryReady || !memoryStatus) return;
    if (!window.confirm("Apagar permanentemente o conteúdo atual da memória do NASH?")) return;
    if (memoryClear) memoryClear.disabled = true;
    memoryStatus.textContent = "Apagando memória...";
    try {
      const response = await fetch("/api/memory", {
        method: "DELETE", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ expectedVersion: memoryVersion }),
      });
      const data = await response.json();
      if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
      if (response.status === 409) { await loadMemory(); throw new Error("A memória mudou em outra sessão. Recarreguei a versão atual."); }
      if (!response.ok) throw new Error(data.error || "Não foi possível apagar a memória.");
      memoryVersion = data.version;
      memoryEditor.value = "";
      memoryStatus.textContent = "Memória apagada.";
    } catch (error) {
      memoryStatus.textContent = error.message || "Falha ao apagar a memória.";
    } finally {
      if (memoryClear) memoryClear.disabled = false;
    }
  }

  if (memoryLoad) memoryLoad.addEventListener("click", loadMemory);
  if (memorySave) memorySave.addEventListener("click", saveMemory);
  if (memoryClear) memoryClear.addEventListener("click", clearMemory);

  const inspectButton = byId("evolver-inspect");
  const evolverOutput = byId("evolver-output");
  if (inspectButton && evolverOutput) {
    inspectButton.addEventListener("click", async () => {
      inspectButton.disabled = true;
      evolverOutput.hidden = false;
      evolverOutput.textContent = "NASH EVOLVER está lendo a estrutura do repositório...";
      try {
        const response = await fetch("/api/evolution/inspect", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ focus: "Audite a arquitetura atual e recomende a próxima etapa segura para o NASH desenvolver capacidades próprias." }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível analisar o projeto.");
        evolverOutput.textContent = data.report + "\n\nArquivos analisados: " + data.filesAnalyzed + " · Branch: " + data.branch + " · Modelo: " + data.model;
      } catch (error) {
        evolverOutput.textContent = error.message || "Falha ao executar a análise.";
      } finally {
        inspectButton.disabled = false;
      }
    });
  }


  const proposeButton = byId("evolver-propose");
  const goalInput = byId("evolver-goal");
  if (proposeButton && goalInput && evolverOutput) {
    proposeButton.addEventListener("click", async () => {
      const goal = goalInput.value.trim();
      if (!goal) {
        evolverOutput.hidden = false;
        evolverOutput.textContent = "Descreva primeiro qual melhoria deseja investigar.";
        goalInput.focus();
        return;
      }
      proposeButton.disabled = true;
      evolverOutput.hidden = false;
      evolverOutput.textContent = "NASH EVOLVER está preparando uma proposta. Nenhum arquivo será alterado...";
      try {
        const response = await fetch("/api/evolution/propose", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ goal }),
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível gerar a proposta.");
        evolverOutput.textContent = [
          "PROPOSTA: " + data.proposal.title,
          data.proposal.summary,
          "Branch analisada: " + data.branch,
          "Modelo: " + data.model,
          "Status: NÃO APLICADA · APROVAÇÃO HUMANA OBRIGATÓRIA",
          ...data.proposal.files.map(file => "\n===== " + file.path + " =====\n" + file.reason + "\n\n" + file.content),
        ].join("\n");
      } catch (error) {
        evolverOutput.textContent = error.message || "Falha ao gerar proposta.";
      } finally {
        proposeButton.disabled = false;
      }
    });
  }


  const previewButton = byId("preview-deploy");
  if (previewButton) {
    previewButton.addEventListener("click", async () => {
      if (!window.confirm("Solicitar a publicação do Preview isolado do NASH? A produção não será alterada.")) return;
      previewButton.disabled = true;
      if (evolverOutput) {
        evolverOutput.hidden = false;
        evolverOutput.textContent = "Enviando solicitação segura ao GitHub Actions...";
      }
      try {
        const response = await fetch("/api/control/preview-deploy", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: "{}",
        });
        const data = await response.json();
        if (response.status === 401) { showLogin("Sua sessão expirou. Entre novamente."); return; }
        if (!response.ok) throw new Error(data.error || "Não foi possível solicitar o Preview.");
        if (evolverOutput) evolverOutput.textContent =
          "SOLICITAÇÃO ACEITA PELO GITHUB ACTIONS\nWorkflow: " + data.workflow +
          "\nBranch: " + data.branch +
          "\nProdução alterada: NÃO\n\nAcompanhe a execução em GitHub → Actions → NASH Preview. " +
          "A solicitação aceita não significa que o deploy terminou; confira o resultado do workflow.";
      } catch (error) {
        if (evolverOutput) evolverOutput.textContent = error.message || "Falha ao solicitar Preview.";
      } finally {
        previewButton.disabled = false;
      }
    });
  }

  checkSession(); console.log("NASH CORE: interface autenticada carregada.");
});
