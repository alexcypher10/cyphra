import os
from  dotenv import load_dotenv
from google import genai

load_dotenv()

MODEL = "gemini-3.5-flash-lite"
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
response = client.models.generate_content(
    model=MODEL,
    contents="teach me git and github also drop a youtube video link" 
    
)
print(response.text)

