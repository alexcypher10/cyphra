# Cyphra UI

Web client for the Cyphra API.

## Run

1. In the backend folder: `uvicorn src.api:app --reload`
2. In this folder: `python -m http.server 5500`
3. Open `http://localhost:5500`

The port must be 5500 because the backend only allows that origin. Opening `index.html` as a file will not work.
The API address is set by `API_URL` at the top of `js/api.js`.

## Files

- `index.html`: page structure
- `css/app.css`: styles, light and dark
- `js/app.js`: screens and actions
- `js/api.js`: HTTP, token refresh and chat WebSocket
- `js/markdown.js`: formats replies
- `assets/images/`: logo and photo assets
