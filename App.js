
document.addEventListener("DOMContentLoaded", () => {
  const form = document.getElementById("chat-form");
  const input = document.getElementById("user-input");

  if (!form || !input) {
    console.error("NASH: formulário ou campo de mensagem não encontrado.");
    return;
  }

  // Localiza a área da conversa.
  const chatRoot =
    form.closest("[data-chat], .chat, #chat, .chat-container") ||
    form.parentElement;

  let messageList = chatRoot.querySelector(
    "[data-messages], #messages, .messages, .chat-messages, .chat-history"
  );

  // Cria a área de mensagens caso ela ainda não exista.
  if (!messageList) {
    messageList = document.createElement("div");
    messageList.className = "messages";
    messageList.id = "messages";
    form.parentNode.insertBefore(messageList, form);
  }

  messageList.setAttribute("aria-live", "polite");
  messageList.setAttribute("aria-relevant", "additions");

  input.setAttribute("aria-label", "Digite sua mensagem");
  input.required = true;

  // Preserva a mensagem inicial do HTML, se existir.
  const initialMessages = chatRoot.querySelectorAll(
    ".message, .assistant-message, .user-message"
  );

  initialMessages.forEach((message) => {
    if (
      message !== messageList &&
      !messageList.contains(message) &&
      !form.contains(message)
    ) {
      messageList.appendChild(message);
    }
  });

  function addMessage(content, sender) {
    const message = document.createElement("div");

    message.classList.add("message", `${sender}-message`);
    message.textContent = content;

    messageList.appendChild(message);

    messageList.scrollTop = messageList.scrollHeight;

    return message;
  }

  function handleLocalResponse() {
    addMessage(
      "Recebi sua mensagem. Ainda estou em modo local. Minha conexão com uma IA será implementada na próxima etapa.",
      "assistant"
    );
  }

  form.addEventListener("submit", (event) => {
    event.preventDefault();

    const message = input.value.trim();

    if (!message) {
      input.focus();
      return;
    }

    addMessage(message, "user");

    input.value = "";
    input.focus();

    handleLocalResponse();
  });

  console.log("NASH CORE: interface inicial carregada.");
});
