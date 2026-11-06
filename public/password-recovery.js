document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("password-recovery-form");
  const sendButton = document.getElementById("recovery-send-code");
  const status = document.getElementById("recovery-status");
  const codeInput = document.getElementById("recovery-code");
  const passwordInput = document.getElementById("recovery-password");
  const confirmationInput = document.getElementById("recovery-confirmation");
  if (!form || !status || !sendButton || !codeInput || !passwordInput || !confirmationInput) return;

  sendButton.addEventListener("click", async () => {
    sendButton.disabled = true;
    status.textContent = "Solicitando envio do código...";
    try {
      const response = await fetch("/api/password/recovery/request", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: "{}",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível solicitar o código.");
      status.textContent = result.message || "Confira o e-mail cadastrado. O código expira em 10 minutos.";
      codeInput.focus();
    } catch (error) {
      status.textContent = error.message || "Falha ao solicitar o código.";
    } finally { sendButton.disabled = false; }
  });

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;
    if (passwordInput.value !== confirmationInput.value) {
      status.textContent = "As duas senhas não conferem.";
      return;
    }
    const button = form.querySelector("button[type='submit']");
    button.disabled = true;
    status.textContent = "Validando o código e redefinindo a senha...";
    try {
      const response = await fetch("/api/password/recover", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          emailCode: codeInput.value.trim(),
          password: passwordInput.value,
          confirmation: confirmationInput.value,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Não foi possível redefinir a senha.");
      form.reset();
      status.textContent = "Senha redefinida. Entrando...";
      window.location.reload();
    } catch (error) {
      status.textContent = error.message || "Falha de conexão. Tente novamente.";
    } finally { button.disabled = false; }
  });
});
