import json
import urllib.error
import urllib.request

from src.database import get_message
from src.llm import ask_gemini

BASE = "http://127.0.0.1:8000"
USER = ("cypher", "newpass123")   # change to your real password
WORD = "zanzibar7"


def http(method, path, body=None, token=None):
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(BASE + path, data=data, method=method)
    req.add_header("Content-Type", "application/json")
    if token:
        req.add_header("Authorization", f"Bearer {token}")
    try:
        with urllib.request.urlopen(req) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"http_error": e.code, "body": e.read().decode()}


def report(name, ok, detail=""):
    print(f"{'PASS' if ok else 'FAIL'}: {name} {detail}\n")


# ---- Layer 1: ask_gemini on its own, with a hand-built history ----
print("Layer 1: ask_gemini with a hand-built history")
reply = ask_gemini([
    {"role": "user", "content": f"My secret codeword is {WORD}."},
    {"role": "bot", "content": "Got it."},
    {"role": "user", "content": "What is my secret codeword?"},
])
print("  reply:", repr(reply))
report("ask_gemini remembers", reply is not None and WORD in reply.lower())

# ---- log in ----
login = http("POST", "/login", {"username": USER[0], "password": USER[1]})
if "access_token" not in login:
    raise SystemExit(f"Login failed: {login}")
token = login["access_token"]

# ---- Layer 2: what /chat stores in the database ----
print("Layer 2: messages saved by /chat")
r1 = http("POST", "/chat", {"message": f"My secret codeword is {WORD}."}, token)
if "conversation_id" not in r1:
    raise SystemExit(f"/chat failed: {r1}")
cid = r1["conversation_id"]
print("  first reply:", repr(r1["reply"][:80]))

rows = get_message(cid)
print("  rows from get_message:")
for r in rows:
    print("   ", r)
shape_ok = len(rows) == 2 and rows[0][0] == "user" and rows[1][0] == "bot"
report("get_message shape and order", shape_ok,
       "(expected rows like ('user', text, time), ('bot', text, time))")

# ---- Layer 3: memory through the REST route ----
print("Layer 3: memory through /chat")
r2 = http("POST", "/chat",
          {"message": "What is my secret codeword?", "conversation_id": cid}, token)
print("  reply:", repr(r2.get("reply")))
report("/chat remembers", WORD in str(r2.get("reply", "")).lower())

# ---- what the route builds and sends to the model ----
print("Layer 4: the history list /chat builds")
rows = get_message(cid)
history = [
    {"role": "user" if r[0] == "user" else "bot", "content": r[1]}
    for r in rows
]
for h in history:
    print("   ", h)
print()