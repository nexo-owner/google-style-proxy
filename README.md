# Search — Google-style proxy demo

A clean, Google-inspired search homepage with a small Node.js server and a **fixed local demo route**. This is a starter project for learning how browser requests and server-side routing work.

## Run in GitHub Codespaces

1. Open the repository in Codespaces.
2. Open **Terminal → New Terminal**.
3. Run:

```bash
npm start
```

4. Open the **Ports** tab. If port **3000** is not listed, forward port 3000.
5. Click the forwarded address. The homepage is served by `main.js`.

## Local run

Requires Node.js 18 or newer:

```bash
npm start
```

Then visit http://localhost:3000.

## Included routes

- `/` — search homepage
- `/health` — server health check
- `/demo` — local example page
- `/proxy/demo` — fixed local demonstration route

The demo route is intentionally fixed to this application. It does not accept arbitrary destination URLs or act as an open proxy.

## Search

The search form opens results through Google Search. It is a search shortcut, not a Google service or an impersonation of Google's website.

## Safety and deployment

- Only use proxy functionality with sites and systems you own or have permission to test.
- Do not add arbitrary-URL forwarding, login/session capture, or access-control bypasses.
- This starter is for local learning. Do not expose it as a public proxy service.
