import os
import time
import logging
from pathlib import Path
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

MODEL = os.getenv("GEMINI_MODEL")
SYSTEM_PROMPT = (Path(__file__).parent / "system_prompt.md").read_text(encoding="utf-8")
MAX_HISTORY = 20

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))


def _build_contents(messages):
    # messages: [{"role": "user" or "bot", "content": "..."}]
    return [
        {
            "role": "user" if m["role"] == "user" else "model",
            "parts": [{"text": m["content"]}],
        }
        for m in messages[-MAX_HISTORY:]
    ]


def ask_gemini(messages, retries=3):
    contents = _build_contents(messages)
    for attempt in range(retries):
        try:
            response = client.models.generate_content(
                model=MODEL,
                contents=contents,
                config=types.GenerateContentConfig(system_instruction=SYSTEM_PROMPT),
            )
            return response.text
        except Exception as e:
            logging.warning(f"Gemini attempt {attempt + 1} failed: {e}")
            time.sleep(2 ** attempt)  # Exponential backoff
    return None


def ask_gemini_stream(messages):
    # yields the reply in pieces as Gemini produces them
    contents = _build_contents(messages)
    for chunk in client.models.generate_content_stream(
        model=MODEL,
        contents=contents,
        config=types.GenerateContentConfig(system_instruction=SYSTEM_PROMPT),
    ):
        if chunk.text:
            yield chunk.text
