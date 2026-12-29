import logging
import traceback
import asyncio
import json
from fastapi import FastAPI
from fastapi import HTTPException
from pydantic import BaseModel
from src.cyphra import *
from src.database import *
from src.auth import *
from src.mail_service import *
from datetime import datetime, timezone
from fastapi.middleware.cors import CORSMiddleware
from src.llm import *
from fastapi import WebSocket, WebSocketDisconnect


ALLOWED_ORIGINS = [
        "http://localhost:5500",
        "http://127.0.0.1:5500",
    ]


app = FastAPI()
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],

)
bot = Chatbot("Cyphra")

#creates a chat request endpoint
class ChatRequest(BaseModel):
    message: str
    conversation_id: int | None = None

@app.get("/")
def read_ot() :
    return {"message": "Cyphra API is running"}


@app.websocket("/ws/chat")
async def ws_chat(websocket: WebSocket):
    #origin check (browser only; scripts and sends no origin)
    origin = websocket.headers.get("Origin")
    if origin is not None and origin not in ALLOWED_ORIGINS:
        await websocket.close(code=1008)
        return

    await websocket.accept()

    try:
        # the first message must be a valid auth message, within 10sec 
        try:
            first = await asyncio.wait_for(websocket.receive_json(), timeout=10)
        except json.JSONDecodeError:
            await websocket.close(code=1008)
            return

        if not isinstance(first, dict) or first.get("type") != "auth":
            await websocket.close(code=1008)
            return
        try:
            user_id = decode_token(first.get("token", ""))
        except HTTPException:
            await websocket.close(code=1008)
            return

        await websocket.send_json({"type": "ready"})

        #chat loop
        while True:
            try:
                data = await websocket.receive_json()
            except json.JSONDecodeError:
                await websocket.send_json({"type": "error",
                                            "detail": "Invalid JSON"})
                continue

            if not isinstance(data, dict) or data.get("type") != "message":
                await websocket.send_json({"type": "error",
                                            "detail": "Unknown message type"})
                continue

            text = data.get("text", "").strip()
            if not text:
                await websocket.send_json({"type": "error",
                                            "detail": "Empty message"})
                continue

            cid = data.get("conversation_id")
            # Ownership test checks + saves the user's message
            try:
                if cid is None:
                    cid = await asyncio.to_thread(start_conversation, user_id)
                else:
                    owner_id = await asyncio.to_thread(get_conversation, cid)
                    if owner_id != user_id:
                        await websocket.send_json({"type": "error",
                                                    "detail": "You do not have access to this conversation"})
                        continue
                await asyncio.to_thread(save_message, cid, "user", text)
                rows = await asyncio.to_thread(get_message, cid)
            except WebSocketDisconnect:
                raise
            except Exception:
                logging.exception("ws_chat database step failed")
                traceback.print_exc()
                await websocket.send_json({"type": "error", "detail": "Could not load conversation"})
                continue
            history =[
                {"role": "user" if r[0] == "user" else "bot",
                  "content": r[1]}
                for r in rows
            ]

            # stream Gemini's reply
            parts = []
            try:
                stream = ask_gemini_stream(history)
                while True:
                    chunk = await asyncio.to_thread(next, stream, None)
                    if chunk is None:
                        break
                    parts.append(chunk)
                    await websocket.send_json({"type": "token",
                                                "text": chunk})
            except WebSocketDisconnect:
                raise
            except Exception:
                if not parts:
                    #nothing sent yet, so the rule-based reply is a safe fallback
                    fallback = bot.response(text)
                    parts.append(fallback)
                    await websocket.send_json({"type": "token", "text": fallback})
                else:
                    await websocket.send_json({"type": "error",
                                                "detail":"Reply was interrupted"})

            #save the reply anf finish
            reply = "".join(parts)
            if reply:
                await asyncio.to_thread(save_message, cid, "bot", reply)
            await websocket.send_json({"type": "done",
                                        "conversation_id": cid})

    except asyncio.TimeoutError:
        await websocket.close(code=1008)       
    except WebSocketDisconnect:
        pass

#gets user requests from the api chat endpoint
@app.post("/chat")
def chat (request: ChatRequest, user_id: int = Depends(get_current_user)):
    conversation_id = request.conversation_id
    if request.conversation_id is None:
        conversation_id = start_conversation(user_id)
    else:
        owner_id = get_conversation(conversation_id)
        if owner_id != user_id:
            raise HTTPException(status_code=403, detail="You do not have access to this conversation. ")
        
    save_message(conversation_id, "user", request.message)
    rows = get_message(conversation_id)
    history =[
        {"role": "user" if r[0] == "user" else "bot",
          "content": r[1]}
        for r in rows
    ]
    print("History:", history)
    reply = ask_gemini(history)
    if reply is None:
        reply = bot.response(request.message)

    save_message(conversation_id, "bot", reply)
    return{
        "reply": reply,
        "conversation_id": conversation_id}


# gets history of a particular conversation pia the conversation id 
@app.get("/history/{conversation_id}")
def history(conversation_id: int, user_id: int = Depends(get_current_user) ):
    owner = get_conversation(conversation_id)

    if owner is None:
        raise HTTPException(status_code=404, detail="Conversation not found")

    if owner != user_id:
        raise HTTPException(status_code=403, detail="You do not have access to this conversation")

    
    messages = get_message(conversation_id)
    return {"messages": messages}


# controls registration request from users
class RegisterRequest(BaseModel):
    username: str
    email: str
    password: str


@app.post("/register")
# registers new users and hashes passwords
def register(request: RegisterRequest):
    hashed = hash_password(request.password)
    try:
       user_id = create_user(request.username, request.email, hashed)
    except psycopg2.errors.UniqueViolation:
        raise HTTPException(status_code=409, detail="Username or email already exists")
    
    code = generate_verification_code()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    save_verification_code(user_id, code, expires_at)
    send_verification_email(request.email, code)

    return{
        "message": "Registration complete. check your email for verification code.",
        "user_id": user_id}


#controls login request from user
class loginRequest(BaseModel):
    username : str
    password : str


# verifies user login via JWT and database connection
@app.post("/login")
def login(request: loginRequest):
    user = get_user_by_username(request.username)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username or password")

    user_id, hash_password, verification_code, code_expires_at, is_verified = user

    if not check_password(request.password, hash_password):
        raise HTTPException(status_code=401, detail="Invalid username or password")

    if not is_verified:
        raise HTTPException(status_code=403, detail="please verify your email first")
    
    token = create_access_token(user_id)

    refresh_token, refresh_hash, refresh_expires = create_refresh_token()
    save_refresh_token(user_id, refresh_hash, refresh_expires)

    return {
        "message": "login sucessfully",
        "access_token": token,
        "refresh_token": refresh_token,
        "user_id": user_id
        }

class verifyRequest(BaseModel) :
    username : str
    code : str

@app.post("/verify")
def verify (request: verifyRequest):
    user = get_user_by_username(request.username)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user_id, password_hash, verification_code, code_expires_at, is_verified = user

    if is_verified:
        return {"message": "Account is already verified"}

    if verification_code is None or request.code != verification_code:
        raise HTTPException(status_code=400, detail="Invalid verification code")

    if code_expires_at is None or datetime.now(timezone.utc) > code_expires_at.replace(tzinfo=timezone.utc):
        raise HTTPException(status_code=400, detail="Verification code expired") 

    mark_user_verified(user_id)
    return {"message": "Account Verified sucessfully"}

@app.get("/conversations")
# allows logged in users to retrieve their conversations
def list_conversations(user_id: int = Depends(get_current_user)):
    rows = get_user_conversations(user_id)
    return{
        "conversations": [{"id": r[0], "started_at": r[1], "preview": r[2]}
        for r in rows]
    }

class ResendRequest (BaseModel):
    username: str

@app.post("/resend-code")
def resend_code (request: ResendRequest):
    user = get_user_by_username(request.username)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    user_id, password_hash, verification_code, code_expires_at, is_verified = user
    if is_verified:
        return {"message": "Account already verified"}

    code = generate_verification_code()
    expires_at = datetime.now(timezone.utc) + timedelta(minutes=10)
    save_verification_code(user_id, code, expires_at)

    email = get_user_email(user_id)
    send_verification_email(email, code )

    return {"message": "A new verification code has been sent. "}

@app.get("/me")
def me(user_id: int = Depends(get_current_user)):
    #adds each users profile to the api and shows logged in users
    profile = get_user_profile(user_id)
    if not profile:
        raise HTTPException(status_code=404, detail="User not found")
    return{
        "id": profile[0],
        "username": profile[1],
        "email": profile[2],
        "is_verified": profile[3],
    }

class ForgotRequest(BaseModel):
    email : str

@app.post("/forgot-password")
def forgot_password(request: ForgotRequest):
    user = get_user_by_email(request.email)
    if user:
        user_id = user[0]
        code = generate_verification_code()
        expires_at = datetime.now(timezone.utc)+ timedelta(minutes=10)
        save_reset_code(user_id, code, expires_at)
        send_verification_email(request.email, code)
    return {"message": "A code has been sent to your email. "}

class ResetRequest(BaseModel):
    email: str
    code: str
    new_password: str

@app.post("/reset-password")
def reset_password (request: ResetRequest):
    user = get_user_by_email(request.email)
    if not user:
        raise HTTPException(status_code=400, detail="Invalid or expired code")

    user_id, reset_code, reset_expires_at = user

    if reset_code is None or request.code != reset_code:
        raise HTTPException(status_code=400, detail="Invalid or expired code.")

    if reset_expires_at is None or datetime.now(timezone.utc) > reset_expires_at.replace(tzinfo=timezone.utc):
        raise HTTPException(status_code=400, detail="Invalid or expired code.")
    update_password(user_id, hash_password(request.new_password))
    return {"message": "password reset sucessful"}

class RenameRequest(BaseModel):
    title: str


@app.patch("/conversations/{conversation_id}")
def rename(conversation_id: int, body: RenameRequest, user_id: int = Depends(get_current_user)):
    owner = get_conversation(conversation_id)
    if owner is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if owner != user_id:
        raise HTTPException(status_code=403, detail="You do not have access to this conversation")

    title = body.title.strip()
    if not title or len(title) > 100:
        raise HTTPException(status_code=400, detail="Title must be 1 to 100 characters")

    rename_conversation(conversation_id, title)
    return {"id": conversation_id, "title": title}


@app.delete("/conversations/{conversation_id}")
def remove(conversation_id: int, user_id: int = Depends(get_current_user)):
    owner = get_conversation(conversation_id)
    if owner is None:
        raise HTTPException(status_code=404, detail="Conversation not found")
    if owner != user_id:
        raise HTTPException(status_code=403, detail="You do not have access to this conversation")

    delete_conversation(conversation_id)
    return {"message": "Conversation deleted"}

class RefreshRequest(BaseModel):
    refresh_token: str


@app.post("/refresh")
def refresh(body: RefreshRequest):
    token_hash = hash_refresh_token(body.refresh_token)
    row = get_refresh_token(token_hash)
    if row is None:
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")

    user_id, expires_at = row 
    if datetime.now(timezone.utc) > expires_at.replace(tzinfo=timezone.utc):
        delete_refresh_token(token_hash)
        raise HTTPException(status_code=401, detail="Invalid or expired refresh token")

    # rotation: the 0ld token is used up, a new pair is issued
    delete_refresh_token(token_hash)
    new_refresh, new_hash, new_expires = create_refresh_token()
    save_refresh_token(user_id, new_hash, new_expires)
   
    return{
        "access_token": create_access_token(user_id),
        "refresh_token": new_refresh,
    }

@app.post("/logout")
def logout(body: RefreshRequest):
    delete_refresh_token(hash_refresh_token(body.refresh_token))
    return {"message": "Logged out "}