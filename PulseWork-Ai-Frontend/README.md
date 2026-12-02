# PulseWork AI frontend

## Run locally

```sh
npm install
npm run dev
```

The frontend calls `http://localhost:5000/api` by default. To use another backend, create `.env.local` with:

```env
VITE_API_URL=http://localhost:5000/api
```

Start the backend separately; setup instructions are in [../PulseWork-Ai-Backend/README.md](../PulseWork-Ai-Backend/README.md). Register and sign in through the API. Tasks and uploaded files are stored by the backend, and API requests use the saved login token.
