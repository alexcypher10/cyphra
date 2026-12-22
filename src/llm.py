import os
import time 
import logging
from dotenv import load_dotenv
from google import genai
from google.genai import types
from pathlib import Path

load_dotenv()

MODEL = os.getenv("GEMINI_MODEL")
SYSTEM_PROMPT = (Path(__file__).parent / "system_prompt.md").read_text(encoding="utf-8")
MAX_HISTORY = 100

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

def ask_gemini(messages, retries=3):
    # messages: [{"role": "user" or "bot", "content": "...."}]
    contents = [
        {
            "role": "user" if m["role"] == "user" else "model",
            "parts": [{"text": m["content"]}],
        }
        for m in messages[-MAX_HISTORY:]
    ]
    for attempt in range(retries):
        try:
            response = client.models.generate_content(
                model=MODEL,
                contents=contents,
                config=types.GenerateContentConfig(system_instruction=SYSTEM_PROMPT) ,

            )
            return response.text
        except Exception as e:
            logging.warning(f"Gemini attempt {attempt + 1} failed: {e}")
            time.sleep(2 ** attempt)  # Exponential backoff
        return None
