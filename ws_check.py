import asyncio
import json 
import websockets
import sys

token = sys.argv[1]
async def main():
    async with websockets.connect("ws://127.0.0.1:8000/ws/chat") as ws:
        await ws.send(json.dumps({"type": "auth", "token": token }))
        print(await ws.recv())
        await ws.send(json.dumps({"type": "message", "text": "Count from 1 to 5, one per line.", "conversation_id": None}))
        while True:
            msg = json.loads(await ws.recv())
            if msg["type"] == "token":
                print(msg["text"], end="", flush=True)
            else:
                print("\n", msg)
                break
        print(await ws.recv())

asyncio.run(main())
