const screenNames = {
  home: "Home",
  chat: "Chat",
  conversations: "Conversations",
  history: "History",
  account: "Account",
  login: "Sign in",
  signup: "Create account",
  verify: "Verify account",
  resend: "Resend code"
};

const conversations = [];
let nextConversationId = 1;
let activeConversation = null;
let previewEmail = "";
let toastTimer;

const screens = [...document.querySelectorAll("[data-screen]")];
const pageLabel = document.getElementById("page-label");
const toast = document.getElementById("toast");

function routeFromHash() {
  const route = window.location.hash.slice(1) || "home";
  const [screen, id] = route.split("/");
  return { screen: screenNames[screen] ? screen : "home", id: id || "" };
}

function navigate(route) {
  window.location.hash = route;
}

function updateEmailInputs() {
  if (!previewEmail) return;
  document.querySelectorAll("[data-screen='signup'] input[name='email'], [data-screen='verify'] input[name='email'], [data-screen='resend'] input[name='email']").forEach((input) => {
    if (!input.value) input.value = previewEmail;
  });
}

function renderRoute() {
  const { screen, id } = routeFromHash();
  screens.forEach((element) => {
    element.hidden = element.dataset.screen !== screen;
  });
  updateEmailInputs();
  pageLabel.textContent = screenNames[screen];
  document.querySelectorAll("[data-nav]").forEach((link) => {
    const active = link.dataset.nav === screen ||
      (screen === "history" && link.dataset.nav === "conversations") ||
      (["login", "signup", "verify", "resend"].includes(screen) && link.dataset.nav === "account");
    link.classList.toggle("active", active);
    if (active) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  if (screen === "history") renderHistory(id);
}

function showNotice(form, message, type) {
  const notice = form.parentElement.querySelector(".notice");
  if (!notice) return;
  notice.textContent = message;
  notice.className = "notice" + (type ? " " + type : "");
  notice.hidden = false;
}

function showToast(message) {
  toast.textContent = message;
  toast.hidden = false;
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.hidden = true;
  }, 2400);
}

function exampleReply(prompt) {
  const normalized = prompt.toLowerCase();
  if (normalized.includes("explain") || normalized.includes("what is")) {
    return "Here’s a simple way to approach that: start with the core idea, then connect it to a familiar example. What part would you like to unpack first?";
  }
  if (normalized.includes("write") || normalized.includes("draft")) {
    return "Let’s shape a first draft. Tell me who it’s for and the one thing you want them to take away.";
  }
  if (normalized.includes("plan") || normalized.includes("organize")) {
    return "A useful first step is to define the outcome, then break it into a few manageable milestones. What deadline or constraint should we plan around?";
  }
  return "I can help you think this through. Let’s clarify the outcome you want, explore a few options, and choose a practical next step.";
}

function addMessageElement(kind, text, meta) {
  const message = document.createElement("div");
  message.className = "message " + kind;
  message.append(document.createTextNode(text));
  if (meta) {
    const details = document.createElement("small");
    details.className = "message-meta";
    details.textContent = meta;
    message.append(details);
  }
  document.getElementById("message-list").append(message);
  return message;
}

function setActiveConversation(prompt) {
  if (!activeConversation) {
    activeConversation = {
      id: nextConversationId++,
      title: prompt.slice(0, 72),
      messages: []
    };
    conversations.unshift(activeConversation);
  }
  return activeConversation;
}

function updateConversationLists() {
  const list = document.getElementById("conversation-list");
  list.replaceChildren();
  conversations.forEach((conversation) => {
    const row = document.createElement("a");
    row.className = "conversation-row";
    row.href = "#history/" + conversation.id;
    const icon = document.createElement("span");
    icon.className = "conversation-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = "◷";
    const copy = document.createElement("span");
    const title = document.createElement("strong");
    title.textContent = conversation.title;
    const subtitle = document.createElement("small");
    subtitle.textContent = "Preview conversation · ID " + conversation.id;
    copy.append(title, subtitle);
    const arrow = document.createElement("span");
    arrow.className = "arrow";
    arrow.setAttribute("aria-hidden", "true");
    arrow.textContent = "→";
    row.append(icon, copy, arrow);
    list.append(row);
  });
  document.getElementById("conversation-empty").hidden = conversations.length > 0;
}

function sendPreviewMessage(prompt, form) {
  const conversation = setActiveConversation(prompt);
  const reply = exampleReply(prompt);
  conversation.messages.push({ role: "user", text: prompt });
  conversation.messages.push({ role: "assistant", text: reply });
  addMessageElement("user", prompt);
  addMessageElement("assistant", reply, "Example rule-based reply · conversation_id: " + conversation.id);
  document.getElementById("empty-chat").hidden = true;
  form.reset();
  updateConversationLists();
  document.querySelector(".chat-transcript").scrollTop = document.querySelector(".chat-transcript").scrollHeight;
}

function renderHistory(id) {
  const numericId = Number(id);
  const conversation = conversations.find((item) => item.id === numericId);
  document.getElementById("history-id").textContent = id || "—";
  const timestamp = document.getElementById("history-timestamp");
  const content = document.querySelector(".history-card");
  content.querySelectorAll(".history-message").forEach((message) => message.remove());
  const note = content.querySelector(".muted");

  if (!conversation) {
    timestamp.textContent = "2026-10-30T12:33:47.457542";
    note.hidden = false;
    note.textContent = id
      ? "No local preview exists for this ID. History endpoint data is not connected."
      : "Enter a conversation ID from the Conversations screen.";
    return;
  }

  timestamp.textContent = "2026-10-30T12:33:47.457542";
  note.hidden = true;
  conversation.messages.forEach((item) => {
    const message = document.createElement("p");
    message.className = "history-message " + item.role;
    message.textContent = (item.role === "user" ? "You: " : "Cyphra: ") + item.text;
    content.append(message);
  });
}

document.querySelectorAll("[data-route]").forEach((button) => {
  button.addEventListener("click", (event) => {
    event.preventDefault();
    if (button.dataset.route === "chat") {
      activeConversation = null;
      document.getElementById("message-list").replaceChildren();
      document.getElementById("empty-chat").hidden = false;
    }
    navigate(button.dataset.route);
  });
});

document.querySelectorAll("[data-preview-form]").forEach((form) => {
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const kind = form.dataset.kind;
    const data = new FormData(form);

    if (kind === "chat") {
      const input = form.querySelector("textarea");
      const prompt = input.value.trim();
      if (!prompt) {
        input.focus();
        return;
      }
      if (form.closest("[data-screen='home']")) {
        activeConversation = null;
        document.getElementById("message-list").replaceChildren();
        document.getElementById("empty-chat").hidden = false;
        navigate("chat");
        requestAnimationFrame(() => sendPreviewMessage(prompt, form));
      } else {
        sendPreviewMessage(prompt, form);
      }
      return;
    }

    const message = {
      login: "Sign-in preview only. No credentials were sent and no session was created.",
      signup: "Account creation preview only. No account was created and no verification code was sent.",
      verify: "Verification preview only. No code was checked. Review the possible responses below.",
      resend: "Resend preview only. No verification code was sent. Review the possible responses below."
    }[kind];
    showNotice(form, message, "info");
    if (kind === "signup") previewEmail = String(data.get("email") || "");
    if (kind === "verify" || kind === "resend") {
      const email = String(data.get("email") || "");
      previewEmail = email;
    }
  });
});

document.getElementById("history-lookup").addEventListener("submit", (event) => {
  event.preventDefault();
  const id = document.getElementById("conversation-id").value.trim();
  if (id) navigate("history/" + encodeURIComponent(id));
});

document.querySelectorAll("[data-nav]").forEach((link) => {
  link.addEventListener("click", () => {
    if (link.dataset.nav === "chat") {
      activeConversation = null;
      document.getElementById("message-list").replaceChildren();
      document.getElementById("empty-chat").hidden = false;
    }
  });
});

window.addEventListener("hashchange", renderRoute);
renderRoute();