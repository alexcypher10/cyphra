# Cyphra

Cyphra is an AI chatbot backend built with Python, FastAPI and PostgreSQL. It provides user accounts, email verification, JWT authentication and persistent conversation storage, and is designed to grow into a full AI assistant.

## Features

- User registration with bcrypt-hashed passwords
- Email verification codes
- JWT (Bearer token) authentication
- Persistent conversations and message history
- Per-user access control (users can only read their own conversations)
- Auto-generated interactive API docs

## Tech Stack

- **Backend:** Python, FastAPI, Uvicorn
- **Database:** PostgreSQL (psycopg2)
- **Auth:** bcrypt, PyJWT
- **Email:** smtplib (Gmail SMTP)
- **Tools:** Git, GitHub, Python virtual environment
- **Planned deployment:** Railway

## Project Structure

```
cyphra/
├── src/
│   ├── __init__.py
│   ├── api.py            # FastAPI routes
│   ├── auth.py           # JWT creation and verification
│   ├── cyphra.py         # Chatbot engine
│   ├── database.py       # PostgreSQL access functions
│   └── mail_service.py   # Verification code generation and email
├── tests/
│   └── __init__.py
├── main.py               # Terminal (CLI) interface
├── schema.sql            # Database schema
├── requirements.txt
├── .env.example
├── .gitignore
└── README.md
```

## Installation

```bash
git clone https://github.com/alexcypher10/cyphra.git
cd cyphra
python -m venv venv
```

Activate the virtual environment:

```bash
# Windows PowerShell
venv\Scripts\Activate.ps1

# Windows CMD
venv\Scripts\activate
```

Install dependencies:

```bash
pip install -r requirements.txt
```

## Environment Variables

Create a `.env` file in the project root (see `.env.example`):

```
DB_NAME=
DB_USER=
DB_PASSWORD=
DB_HOST=localhost
DB_PORT=5432
JWT_SECRET=
GMAIL_ADDRESS=
APP_PASSWORD=
```

`APP_PASSWORD` is a Gmail App Password, not your normal Gmail password. `.env` is listed in `.gitignore` and must never be committed.

## Database Setup

1. Create a PostgreSQL database (for example `cyphra_db`).
2. Run `schema.sql` against it to create the `users`, `conversations` and `messages` tables.

## Running Cyphra

Start the API server:

```bash
uvicorn src.api:app --reload
```

The API runs at `http://127.0.0.1:8000`. Interactive documentation is at `http://127.0.0.1:8000/docs`.

To use the terminal version instead:

```bash
python main.py
```

## API Reference

All request and response bodies are JSON. Errors return `{"detail": "message"}`.

### Authentication flow

1. `POST /register` creates the account and emails a 6-digit code.
2. `POST /verify` confirms the code.
3. `POST /login` returns an `access_token`.
4. Send the token on protected routes: `Authorization: Bearer <access_token>`. Tokens expire after 1 hour.

### Endpoints

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | / | No | Health check |
| POST | /register | No | Create an account |
| POST | /verify | No | Verify email with code |
| POST | /resend-code | No | Send a new verification code |
| POST | /login | No | Get an access token |
| POST | /forgot-password | No | Email a password reset code |
| POST | /reset-password | No | Set a new password using the code |
| GET | /me | Bearer | Current user's profile |
| POST | /chat | Bearer | Send a message |
| GET | /conversations | Bearer | List your conversations |
| GET | /history/{conversation_id} | Bearer | Get a conversation's messages |

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| GET | `/` | No | Health check |
| POST | `/register` | No | Create an account |
| POST | `/verify` | No | Verify email with code |
| POST | `/login` | No | Get an access token |
| POST | `/chat` | Bearer | Send a message |
| GET | `/history/{conversation_id}` | Bearer | Get a conversation's messages |
| GET | `/conversations `| Bearer | get conversation history

POST /register
{ "username": "alex", "email": "alex@example.com", "password": "secret123" }
Returns { "message": "...", "user_id": 1 }. A 6-digit code is emailed (expires after 10 minutes).
Errors: 409 username or email already in use.

POST /verify
{ "username": "alex", "code": "483921" }
`code must be a **string**. Errors: 404 user not found, 400 invalid or expired code.

**POST /resend-code**
``json
{ "username": "alex" }
Emails a fresh code and invalidates the old one. Errors: `404` user not found.

**POST /login**
json
{ "username": "alex", "password": "secret123" }
Returns `{ "message": "...", "access_token": "eyJ...", "user_id": 1 }`.
Errors: `401` invalid username or password, `403` email not verified yet.

**POST /forgot-password**
json
{ "email": "alex@example.com" }
Always returns the same message, whether or not the email exists. If it does, a reset code is emailed (expires after 10 minutes).

**POST /reset-password**
json
{ "email": "alex@example.com", "code": "483921", "new_password": "newsecret456" }
Returns `{ "message": "Password reset successful" }`. Error: `400` invalid or expired code. A code works only once.

**GET /me** (Bearer token required)

Returns `{ "id": 1, "username": "alex", "email": "alex@example.com", "is_verified": true }`.

**POST /chat** (Bearer token required)
json
{ "message": "hello", "conversation_id": null }
Omit `conversation_id` (or send `null`) to start a new conversation. Send an existing ID to continue one. Returns `{ "reply": "...", "conversation_id": 12 }`.

**GET /conversations** (Bearer token required)

Returns your conversations, newest first:
json
{ "conversations": [ { "id": 12, "started_at": "2026-10-30T12:33:47", "preview": "hello" } ] }
`
`preview` is the first message you sent in that conversation. Use `id` to open it with `/history`.

GET /history/{conversation_id} (Bearer token required)

Returns `{ "messages": [["user", "hello", "<timestamp>"], ["bot", "Hi...", "<timestamp>"]] }`, oldest to newest.
Errors: `401` bad token, `403` not your conversation, `404` conversation not found.

## Testing

```bash
pytest
```

## Roadmap

- Google sign-in (OAuth)
- LLM integration for real AI responses
- Long-term memory and user preferences
- Web frontend (HTML/CSS/JavaScript)
- Docker and deployment (Railway)
- Rate limiting and production hardening

## Goal

Cyphra is more than a chatbot. It's the foundation of an AI system built to evolve: one that understands users, maintains conversation context, works with stored data, and keeps gaining new capabilities.

## Author

Cypher — Software Engineering student and Python developer
FUTURE PLANS
Cyphra is designed to grow over time.
planned improvments include:
    voice conversations
    image understanding
    file/document analysis
    improved long term memory
    personalized user profiles
    Authentication and authrization
    mobile application
    web interface
    real time conversations
    usage analytics
    more AI model integration

GOAL
The goal of Cyphra is to build a powerful, intelligent and extensible AI assistant that can understand users, maintain conversations context, interact with stored data, and continuosly gain new capabilities

it isn't just a chatbot 
    its the beginning of an AI system built to evolve.

AUTHOR
Cypher
Software ENgineering student & Python Developer
         