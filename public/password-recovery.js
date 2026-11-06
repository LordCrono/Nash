document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("password-recovery-form");
  const status = document.getElementById("recovery-status");
  if (!form || !status) return;
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const code = document.getElementById("recovery-code")?.value || "";
    const password = document.getElementById("recovery-password")?.value || "";
    const confirmation = document.getElementById("recovery-confirmation")?.value || "";
    const button = form.querySelector("button[type='submit']");
    if (password !== confirmation) { status.textContent = "As duas senhas não conferem."; return; }
    button.disabled = true;
    status.textContent = "Validando o código e redefinindo a senha...";
    try {
      const response = await fetch("/api/password/recover", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ recoveryCode: code, password, confirmation }),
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