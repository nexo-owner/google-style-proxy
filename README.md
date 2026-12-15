# Relay — Spawn domain preview

A polished browser interface with a restricted Node.js HTTPS preview gateway for:

- spawn.co
- *.spawn.co (all subdomains)

The server does **not** accept arbitrary destination websites.

## Run in GitHub Codespaces

1. Open this repository in Codespaces.
2. Open **Terminal → New Terminal**.
3. Run:

   ```bash
   npm start
   ```

4. Open the **Ports** tab and make sure port **3000** is forwarded.
5. Open the forwarded address.

No extra npm packages are required. Node.js 18 or newer is required.

## How to use it

The address bar accepts spawn.co or an HTTPS URL on spawn.co or one of its subdomains, for example:

- https://spawn.co/
- https://www.spawn.co/
- https://subdomain.spawn.co/

The server checks the destination hostname on every request and redirect. It also rejects non-public DNS results, uses HTTPS, limits redirects and response size, and only forwards GET and HEAD requests.

## Important feature limitations

This is a **read-only preview gateway**, not a complete replacement for the official Spawn website. It does not forward:

- passwords, cookies, authorization headers, or account sessions
- form submissions or other POST requests
- redirects to domains outside spawn.co

Because of those restrictions, sign-in, account changes, game creation, real-time multiplayer, and some interactive features may not work in the preview. Use the official site directly for account or interactive features.

## Routes

- / — Relay interface
- /health — service status and current allowlist
- /proxy/spawn.co/ — Spawn preview
- /proxy/<subdomain>.spawn.co/ — allowed subdomain preview

## Security notes

- This project is deliberately restricted to spawn.co and its subdomains. Do not add arbitrary-URL forwarding.
- Do not add cookie, password, or authorization-header forwarding.
- Do not use the gateway to evade school, workplace, website, or network access rules. Only use it where the site owner and the network administrator permit it.
- The repository is public. Never commit passwords, tokens, private keys, or other secrets.
- The preview iframe is sandboxed and does not share its origin with the displayed page.

## Project structure

- main.js — HTTP server, destination allowlist, HTTPS forwarding, and response rewriting
- public/index.html — browser interface
- public/style.css — responsive styling
- public/app.js — address bar and preview controls