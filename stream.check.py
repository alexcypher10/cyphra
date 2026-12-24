from src.llm import ask_gemini_stream

for chunk in ask_gemini_stream([{"role": "user", "content": "Count from 1 to 5, one number per line."}]):
    print(chunk, end="", flush=True)
print()