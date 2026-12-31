export const API_URL = "http://127.0.0.1:8000";
const WS_URL = API_URL.replace(/^http/, "ws") + "/ws/chat";
const KEY = "cyphra.session";

// Returns the saved tokens, or null when signed out.
export function getSession() {
  try {
    return JSON.parse(localStorage.getItem(KEY));
  } catch {
    return null;
  }
}

// Saves or clears the tokens.
export function setSession(session) {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
}

// Error carrying the HTTP status (0 when no readable response arrived).
export class ApiError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

// Sends one HTTP request and returns the parsed JSON body.
async function send(method, path, body, token) {
  const headers = {};
  if (body) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(API_URL + path, {
      method,
      headers,
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "The server didn't respond. Check that it's running, then try again.",
    );
  }
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  const detail = Array.isArray(data.detail)
    ? data.detail.map((item) => `${item.loc?.at(-1)}: ${item.msg}`).join(". ")
    : data.detail;
  throw new ApiError(
    detail || `Request failed (${response.status})`,
    response.status,
  );
}

// Calls a public endpoint.
export const post = (path, body) => send("POST", path, body);

// Exchanges the refresh token once, even when several requests or tabs ask together.
function refresh(staleToken) {
  const run = async () => {
    const session = getSession();
    if (!session) throw new ApiError("Please sign in again.", 401);
    if (session.access_token !== staleToken) return session.access_token;
    try {
      const next = await post("/refresh", {
        refresh_token: session.refresh_token,
      });
      setSession(next);
      return next.access_token;
    } catch (error) {
      if (error.status === 401) setSession(null);
      throw error;
    }
  };
  return navigator.locks
    ? navigator.locks.request(KEY, run)
    : (refresh.pending ??= run().finally(() => {
        refresh.pending = null;
      }));
}

// Calls a protected endpoint, refreshing the access token on a 401.
export async function authed(method, path, body) {
  const token = getSession()?.access_token;
  try {
    return await send(method, path, body, token);
  } catch (error) {
    if (error.status !== 401) throw error;
    return send(method, path, body, await refresh(token));
  }
}

// Revokes the refresh token and forgets the session.
export async function logout() {
  const session = getSession();
  setSession(null);
  closeSocket();
  if (session)
    await post("/logout", { refresh_token: session.refresh_token }).catch(
      () => {},
    );
}

let socket = null;

// Closes the chat socket if one is open.
export function closeSocket() {
  socket?.close();
  socket = null;
}

// Opens the chat socket and completes the auth handshake.
function openSocket(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(WS_URL);
    const timer = setTimeout(() => ws.close(), 12000);
    ws.onopen = () => ws.send(JSON.stringify({ type: "auth", token }));
    ws.onmessage = (event) => {
      if (JSON.parse(event.data).type !== "ready") return;
      clearTimeout(timer);
      resolve(ws);
    };
    ws.onclose = (event) => {
      clearTimeout(timer);
      reject(
        new ApiError(
          "Couldn't connect to chat. Check that the server is running.",
          event.code === 1008 ? 401 : 0,
        ),
      );
    };
  });
}

// Returns a ready socket, refreshing the token if the server rejects it.
async function connect() {
  if (socket?.readyState === WebSocket.OPEN) return socket;
  const token = getSession()?.access_token;
  try {
    socket = await openSocket(token);
  } catch (error) {
    if (error.status !== 401) throw error;
    socket = await openSocket(await refresh(token));
  }
  return socket;
}

// Sends a message and streams the reply; resolves with the conversation id.
export async function streamChat(text, conversationId, onToken) {
  const ws = await connect();
  return new Promise((resolve, reject) => {
    let received = false;
    let interrupted = "";
    let timer;
    const finish = (settle, value) => {
      clearTimeout(timer);
      ws.onmessage = ws.onclose = null;
      settle(value);
    };
    const fail = (message) => {
      const error = new ApiError(message);
      error.sent = true;
      finish(reject, error);
    };
    const wait = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        fail("Cyphra took too long to reply.");
        closeSocket();
      }, 90000);
    };
    ws.onmessage = (event) => {
      const message = JSON.parse(event.data);
      wait();
      if (message.type === "token") {
        received = true;
        onToken(message.text);
      } else if (message.type === "error") {
        if (received) interrupted = message.detail;
        else fail(message.detail);
      } else if (message.type === "done") {
        finish(resolve, {
          conversationId: message.conversation_id,
          interrupted,
        });
      }
    };
    ws.onclose = () =>
      fail("The connection dropped before the reply finished.");
    wait();
    ws.send(
      JSON.stringify({
        type: "message",
        text,
        conversation_id: conversationId,
      }),
    );
  });
}
