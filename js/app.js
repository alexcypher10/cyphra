import {
  authed,
  post,
  getSession,
  setSession,
  logout,
  streamChat,
  closeSocket,
} from "./api.js";
import { el, markdown } from "./markdown.js";

const $ = (id) => document.getElementById(id);

const FIELDS = {
  username: { label: "Username", autocomplete: "username", maxLength: 50 },
  email: {
    label: "Email",
    type: "email",
    autocomplete: "email",
    maxLength: 255,
  },
  password: {
    label: "Password",
    type: "password",
    autocomplete: "current-password",
  },
  newPassword: {
    name: "new_password",
    label: "New password",
    type: "password",
    autocomplete: "new-password",
    minLength: 8,
  },
  code: {
    label: "6-digit code",
    autocomplete: "one-time-code",
    inputMode: "numeric",
    pattern: "\\d{6}",
    maxLength: 6,
  },
};

const AUTH = {
  login: {
    title: "Sign in",
    fields: ["username", "password"],
    submit: "Sign in",
    links: [
      ["signup", "Create an account"],
      ["forgot", "Forgot password?"],
    ],
  },
  signup: {
    title: "Create account",
    fields: ["username", "email", "newPassword"],
    submit: "Create account",
    links: [
      ["login", "I have an account"],
      ["verify", "Enter a code"],
    ],
  },
  verify: {
    title: "Verify your email",
    lede: "Enter the code we emailed you. It lasts 10 minutes.",
    fields: ["username", "code"],
    submit: "Verify email",
    resend: true,
    links: [["login", "Back to sign in"]],
  },
  forgot: {
    title: "Reset password",
    lede: "We'll email you a code.",
    fields: ["email"],
    submit: "Email me a code",
    links: [["login", "Back to sign in"]],
  },
  reset: {
    title: "Choose a new password",
    lede: "Enter the emailed code and your new password.",
    fields: ["email", "code", "newPassword"],
    submit: "Save password",
    resend: true,
    links: [["login", "Back to sign in"]],
  },
};

const remembered = {};
let conversations = [];
let listError = "";
let view = newView(null);
let pending = null;
let authMode = "login";
let flash = "";
let frame = 0;

// Creates the state for one open conversation.
function newView(id) {
  return { id, messages: [], loading: false, error: "" };
}

// Reads the screen name and optional id from the URL.
function route() {
  const [name = "", id] = location.hash.replace(/^#\/?/, "").split("/");
  return { name, id: Number(id) || null };
}

// Changes screen, re-rendering even if the URL is unchanged.
function go(path) {
  if (location.hash === `#/${path}`) render();
  else location.hash = `/${path}`;
}

// Shows the screen that matches the URL and sign-in state.
function render() {
  const { name, id } = route();
  const signedIn = Boolean(getSession());
  if (signedIn && (AUTH[name] || !["chat", "account"].includes(name)))
    return go("chat");
  if (!signedIn && !AUTH[name]) return go("login");
  $("auth").hidden = signedIn;
  $("app").hidden = !signedIn;
  $("app").classList.remove("open");
  if (!signedIn) return renderAuth(name);
  $("chat").hidden = name !== "chat";
  $("account").hidden = name !== "account";
  if (name === "chat") openConversation(id);
  else renderAccount();
  renderSidebar();
}

// Shows a message under the auth form.
function notice(text, type = "error") {
  $("auth-notice").textContent = text;
  $("auth-notice").className = `notice ${type}`;
  $("auth-notice").hidden = !text;
}

// Builds the form for the chosen auth screen.
function renderAuth(mode) {
  authMode = mode;
  const config = AUTH[mode];
  $("auth-title").textContent = config.title;
  $("auth-lede").textContent = config.lede || "";
  $("auth-submit").textContent = config.submit;
  $("auth-resend").hidden = !config.resend;
  $("auth-fields").replaceChildren(
    ...config.fields.map((key) => {
      const { label, ...attributes } = FIELDS[key];
      const wrap = el("label", label);
      const input = Object.assign(
        el("input"),
        { name: key, required: true },
        attributes,
      );
      input.value = remembered[input.name] || "";
      wrap.append(input);
      return wrap;
    }),
  );
  $("auth-links").replaceChildren(
    ...config.links.map(([path, text]) => {
      const link = el("a", text);
      link.href = `#/${path}`;
      return link;
    }),
  );
  notice(flash, "success");
  flash = "";
}

// Reads the auth form, trimming everything except passwords.
function formValues() {
  const values = Object.fromEntries(new FormData($("auth-form")));
  for (const key of ["username", "email", "code"])
    if (key in values) values[key] = values[key].trim();
  Object.assign(remembered, {
    username: values.username ?? remembered.username,
    email: values.email ?? remembered.email,
  });
  return values;
}

// Submits the current auth screen to its endpoint.
async function submitAuth(event) {
  event.preventDefault();
  const values = formValues();
  const password = values.new_password ?? values.password;
  if (password && new TextEncoder().encode(password).length > 72)
    return notice("Use a shorter password (72 bytes at most).");
  $("auth-submit").disabled = true;
  notice("");
  try {
    if (authMode === "login") {
      const data = await post("/login", values);
      setSession({
        access_token: data.access_token,
        refresh_token: data.refresh_token,
      });
      go("chat");
    } else if (authMode === "signup") {
      const data = await post("/register", {
        username: values.username,
        email: values.email,
        password: values.new_password,
      });
      flash = data.message;
      go("verify");
    } else if (authMode === "verify") {
      flash = (await post("/verify", values)).message;
      go("login");
    } else if (authMode === "forgot") {
      await post("/forgot-password", values);
      flash = "If that email has an account, a code is on its way.";
      go("reset");
    } else {
      await post("/reset-password", values);
      flash = "Password changed. Sign in with the new one.";
      go("login");
    }
  } catch (error) {
    if (authMode === "login" && error.status === 403) {
      flash =
        "Verify your email before signing in. Use the code we sent, or ask for a new one.";
      go("verify");
    } else if (authMode === "signup" && !error.status) {
      notice(
        'Sign-up didn\'t finish. The account may exist without an email, so try "Enter a code" and send a new one.',
      );
    } else notice(error.message);
  } finally {
    $("auth-submit").disabled = false;
  }
}

// Requests a fresh verification or reset code.
async function resendCode() {
  const { username, email } = formValues();
  const verify = authMode === "verify";
  if (!(verify ? username : email))
    return notice(`Enter your ${verify ? "username" : "email"} first.`);
  $("auth-resend").disabled = true;
  try {
    await post(
      verify ? "/resend-code" : "/forgot-password",
      verify ? { username } : { email },
    );
    notice("A new code is on its way.", "success");
  } catch (error) {
    notice(error.message);
  } finally {
    $("auth-resend").disabled = false;
  }
}

// Returns the display name of a conversation.
function titleOf(id) {
  const found = conversations.find((item) => item.id === id);
  return (
    found?.title || found?.preview || (id ? `Conversation ${id}` : "New chat")
  );
}

// Draws the conversation list and the header.
function renderSidebar() {
  const { name } = route();
  const nodes = conversations.map((item) => {
    const link = el("a", titleOf(item.id));
    link.href = `#/chat/${item.id}`;
    link.title = new Date(item.started_at).toLocaleString();
    if (name === "chat" && item.id === view.id)
      link.setAttribute("aria-current", "page");
    return link;
  });
  if (listError) {
    const retry = el("button", "Try again", "link");
    retry.type = "button";
    retry.onclick = loadConversations;
    nodes.unshift(el("p", "Couldn't load your conversations."), retry);
  } else if (!nodes.length) nodes.push(el("p", "No conversations yet."));
  $("conversations").replaceChildren(...nodes);
  $("title").textContent = name === "account" ? "Account" : titleOf(view.id);
  $("chat-actions").hidden =
    name !== "chat" ||
    !view.id ||
    Boolean(view.error) ||
    pending?.view === view;
}

// Fetches the user's conversations.
async function loadConversations() {
  try {
    conversations = (await authed("GET", "/conversations")).conversations;
    listError = "";
  } catch (error) {
    listError = error.message;
  }
  if (getSession()) renderSidebar();
  else render();
}

// Opens a conversation, loading its history when needed.
async function openConversation(id) {
  if (pending && pending.view === view && !id && !view.id) view = newView(null);
  if (id === view.id && !view.error) return renderMessages();
  if (id && pending?.view.id === id) {
    view = pending.view;
    return renderMessages();
  }
  const target = (view = newView(id));
  target.loading = Boolean(id);
  renderMessages();
  if (!id) return;
  try {
    const data = await authed("GET", `/history/${id}`);
    target.messages = data.messages.map(([sender, text, time]) => ({
      role: sender,
      text,
      time,
    }));
  } catch (error) {
    if (!getSession()) return render();
    target.error = error.message;
  }
  target.loading = false;
  if (view === target) {
    renderMessages();
    renderSidebar();
  }
}

// Builds one chat bubble.
function bubble(message) {
  const node = el("article", "", `message ${message.role}`);
  if (message.role === "user") node.append(el("p", message.text));
  else if (message.text) node.append(markdown(message.text));
  else if (!message.note) node.append(el("p", "Thinking...", "muted"));
  if (message.note) node.append(el("small", message.note, "note"));
  if (message.time) node.title = new Date(message.time).toLocaleString();
  return node;
}

// Draws the open conversation and keeps the composer state current.
function renderMessages() {
  const box = $("transcript");
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  let nodes = view.messages.map(bubble);
  if (view.loading) nodes = [el("p", "Loading...", "empty")];
  else if (view.error) nodes = [el("p", view.error, "empty")];
  else if (!nodes.length)
    nodes = [el("p", "What would you like to work through?", "empty hero")];
  $("messages").replaceChildren(...nodes);
  if (atEnd) box.scrollTop = box.scrollHeight;
  $("send").disabled = Boolean(pending) || view.loading || Boolean(view.error);
  $("send").textContent = pending ? "Replying" : "Send";
}

// Redraws at most once per frame while tokens arrive.
function scheduleRender() {
  frame ||= requestAnimationFrame(() => {
    frame = 0;
    renderMessages();
  });
}

// Sends the typed message and streams the answer into the open conversation.
async function sendMessage(event) {
  event.preventDefault();
  const text = $("prompt").value.trim();
  if (!text || $("send").disabled) return;
  const target = view;
  const question = { role: "user", text };
  const answer = { role: "bot", text: "" };
  target.messages.push(question, answer);
  pending = { view: target };
  $("prompt").value = "";
  resizePrompt();
  renderMessages();
  renderSidebar();
  $("transcript").scrollTop = $("transcript").scrollHeight;
  try {
    const result = await streamChat(text, target.id, (chunk) => {
      answer.text += chunk;
      if (view === target) scheduleRender();
    });
    target.id = result.conversationId;
    answer.note =
      result.interrupted || (answer.text ? "" : "No reply came back.");
    if (view === target && route().name === "chat")
      history.replaceState(null, "", `#/chat/${target.id}`);
  } catch (error) {
    if (error.sent)
      answer.note = `${error.message} Your message may already be saved.`;
    else {
      target.messages.splice(target.messages.indexOf(question), 2);
      if (view === target && !$("prompt").value) $("prompt").value = text;
      showDialog("Message not sent", error.message, "OK");
    }
  }
  pending = null;
  if (!getSession()) return render();
  renderMessages();
  loadConversations();
}

// Grows the message box with its content.
function resizePrompt() {
  const input = $("prompt");
  input.style.height = "auto";
  input.style.height = `${input.scrollHeight}px`;
}

// Shows the signed-in user's profile.
async function renderAccount() {
  $("profile").replaceChildren(el("p", "Loading..."));
  try {
    const me = await authed("GET", "/me");
    const rows = [
      ["Username", me.username],
      ["Email", me.email],
      ["Email verified", me.is_verified ? "Yes" : "No"],
    ];
    $("profile").replaceChildren(
      ...rows.flatMap(([term, value]) => [el("dt", term), el("dd", value)]),
    );
  } catch (error) {
    if (!getSession()) return render();
    $("profile").replaceChildren(el("p", error.message));
  }
}

// Opens the shared dialog and resolves to true when confirmed.
function showDialog(title, text, ok, value) {
  $("dialog-title").textContent = title;
  $("dialog-text").textContent = text;
  $("dialog-ok").textContent = ok;
  $("dialog-input").hidden = value === undefined;
  $("dialog-input").required = value !== undefined;
  $("dialog-input").value = value ?? "";
  $("dialog").returnValue = "";
  $("dialog").showModal();
  return new Promise((resolve) => {
    $("dialog").addEventListener(
      "close",
      () => resolve($("dialog").returnValue === "ok"),
      { once: true },
    );
  });
}

// Renames the open conversation.
async function renameConversation() {
  const { id } = view;
  if (
    !(await showDialog(
      "Rename conversation",
      "",
      "Rename",
      titleOf(id).slice(0, 100),
    ))
  )
    return;
  const title = $("dialog-input").value.trim();
  if (!title) return;
  try {
    await authed("PATCH", `/conversations/${id}`, { title });
    const found = conversations.find((item) => item.id === id);
    if (found) found.title = title;
    else conversations.unshift({ id, title, started_at: Date.now() });
    renderSidebar();
  } catch (error) {
    showDialog("Couldn't rename", error.message, "OK");
  }
}

// Deletes the open conversation after confirmation.
async function deleteConversation() {
  const { id } = view;
  if (
    !(await showDialog(
      "Delete conversation?",
      "This can't be undone.",
      "Delete",
    ))
  )
    return;
  try {
    await authed("DELETE", `/conversations/${id}`);
    conversations = conversations.filter((item) => item.id !== id);
    go("chat");
    loadConversations();
  } catch (error) {
    showDialog("Couldn't delete", error.message, "OK");
  }
}

// Clears everything belonging to the previous user.
function resetState() {
  conversations = [];
  listError = "";
  pending = null;
  view = newView(null);
  $("prompt").value = "";
}

$("auth-form").addEventListener("submit", submitAuth);
$("auth-resend").addEventListener("click", resendCode);
$("composer").addEventListener("submit", sendMessage);
$("prompt").addEventListener("input", resizePrompt);
$("prompt").addEventListener("keydown", (event) => {
  if (
    event.key !== "Enter" ||
    event.shiftKey ||
    event.isComposing ||
    matchMedia("(pointer: coarse)").matches
  )
    return;
  event.preventDefault();
  $("composer").requestSubmit();
});
$("rename").addEventListener("click", renameConversation);
$("delete").addEventListener("click", deleteConversation);
$("menu").addEventListener("click", () => $("app").classList.add("open"));
$("scrim").addEventListener("click", () => $("app").classList.remove("open"));
$("sidebar").addEventListener("click", (event) => {
  if (event.target.closest("a")) $("app").classList.remove("open");
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") $("app").classList.remove("open");
});
$("logout").addEventListener("click", async () => {
  await logout();
  resetState();
  go("login");
});
addEventListener("storage", () => {
  if (!getSession()) {
    closeSocket();
    resetState();
    render();
  } else if ($("app").hidden) {
    render();
    loadConversations();
  }
});
addEventListener("hashchange", () => {
  const wasHidden = $("app").hidden;
  if (!getSession() && !wasHidden) {
    closeSocket();
    resetState();
  }
  render();
  if (wasHidden && getSession()) loadConversations();
});

render();
if (getSession()) loadConversations();
$("new-chat").addEventListener("click", () => {
  if (location.hash !== "#/chat") return;
  view = newView(null);
  renderMessages();
  renderSidebar();
});
