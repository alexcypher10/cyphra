import asyncio
import json
import urllib.error
import urllib.request
import websockets

BASE = "http://127.0.0.1:8000"
WS_URL = "ws://127.0.0.1:8000/ws/chat"

USER1 = ("cypher", "newpass123")   # change to your real passwords
USER2 = ("wisdom", "newpass123")   # a second verified user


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


def login(user):
    result = http("POST", "/login", {"username": user[0], "password": user[1]})
    if "access_token" not in result:
        raise SystemExit(f"Login failed for {user[0]}: {result}")
    return result["access_token"]


async def open_socket(token):
    ws = await websockets.connect(WS_URL)
    await ws.send(json.dumps({"type": "auth", "token": token}))
    ready = json.loads(await ws.recv())
    if ready.get("type") != "ready":
        raise SystemExit(f"Handshake failed: {ready}")
    return ws


async def chat(ws, text, cid=None):
    # sends one message; returns (token chunks, last non-token message)
    await ws.send(json.dumps({"type": "message", "text": text, "conversation_id": cid}))
    chunks = []
    while True:
        msg = json.loads(await asyncio.wait_for(ws.recv(), timeout=60))
        print("  RAW:", msg)
        if msg.get("type") == "token":
            chunks.append(msg.get("text", ""))
        else:
            return chunks, msg


def report(name, ok, detail=""):
    print(f"{'PASS' if ok else 'FAIL'}: {name} {detail}\n")


async def main():
    t1, t2 = login(USER1), login(USER2)
    ws = await open_socket(t1)

    # 1. streaming
    print("Test 1: streaming")
    chunks, final = await chat(ws, "Count from 1 to 5, one number per line.")
    got_done = final.get("type") == "done"
    report("streaming reply", got_done and len(chunks) > 0,
           f"({len(chunks)} chunks): {''.join(chunks)[:60]!r}")
    if not got_done:
        print("Server did not send 'done', so the remaining tests can't run.")
        print("Look at the RAW lines above and at the uvicorn terminal.")
        await ws.close()
        return
    cid = final["conversation_id"]

    # 2. saved to the database
    print("Test 2: saved to the database")
    hist = http("GET", f"/history/{cid}", token=t1)
    if "messages" not in hist:
        report("messages saved", False, f"(history returned {hist})")
    else:
        senders = [m[0] for m in hist["messages"]]
        report("messages saved", "user" in senders and "bot" in senders,
               f"({len(senders)} rows)")

    # 3. memory
    print("Test 3: memory")
    chunks, final = await chat(ws, "What did I just ask you?", cid)
    reply = "".join(chunks).lower()
    report("memory", final.get("type") == "done" and ("count" in reply or "1 to 5" in reply),
           f"reply: {reply[:80]!r}")

    # 4. bad input must not kill the connection
    print("Test 4: bad input")
    await ws.send("this is not json")
    msg = json.loads(await ws.recv())
    report("invalid JSON handled", msg.get("type") == "error", f"({msg})")

    await ws.send(json.dumps({"type": "nonsense"}))
    msg = json.loads(await ws.recv())
    report("unknown type handled", msg.get("type") == "error", f"({msg})")

    await ws.send(json.dumps({"type": "message", "text": "   "}))
    msg = json.loads(await ws.recv())
    report("empty message handled", msg.get("type") == "error", f"({msg})")

    chunks, final = await chat(ws, "Say hi in three words.", cid)
    report("still works after errors", final.get("type") == "done")
    await ws.close()
     # 5. ownership: user 2 must not use user 1's conversation
    print("Test 5: ownership")
    ws2 = await open_socket(t2)
    await ws2.send(json.dumps({"type": "message", "text": "let me in", "conversation_id": cid}))
    msg = json.loads(await ws2.recv())
    report("ownership blocked",
           msg.get("type") == "error" and "access" in msg.get("detail", "").lower(),
           f"({msg})")

    chunks, final = await chat(ws2, "hello", None)
    report("user 2 own conversation",
           final.get("type") == "done" and final.get("conversation_id") != cid)
    await ws2.close()


asyncio.run(main())