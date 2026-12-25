# STAR SMP Dashboard

A public Minecraft server activity website with a separate private admin dashboard.

## Architecture

- One Render Web Service: React frontend + Express API + Socket.IO
- Firebase Firestore for persistent activity and statistics
- Separate custom admin login (not Firebase Authentication)
- A secure Paper plugin will send server events to the API

## Development

Node.js 22 is recommended. Run `npm install`, then `npm run dev`.

See the deployment and configuration guide as the project is built.


## Phase 4 — Admin dashboard

Visit `/admin`. Configure these Render environment variables:
- `ADMIN_USERNAME`: your chosen admin username.
- `ADMIN_PASSWORD_HASH`: a scrypt password hash (never store a plain password).
- `ADMIN_SESSION_SECRET`: a long random secret (Render can generate this).

Generate a password hash locally with Node.js 22 (replace the prompt value with your own password; do not share it):

```bash
node --input-type=module -e "import{ scryptSync,randomBytes }from'node:crypto';const p=process.env.ADMIN_PASSWORD;const s=randomBytes(16).toString('hex');console.log('scrypt$'+s+'$'+scryptSync(p,s,64).toString('hex'))"
```

Set the temporary `ADMIN_PASSWORD` environment variable in your local shell before running the command, then remove it. The generated output is the value for `ADMIN_PASSWORD_HASH`. Do not commit it.

## Phase 5 — Render deployment

The deployment remains exactly **one Render Web Service** for the React site, Express API and Socket.IO. Firestore remains the database; the Minecraft server stays on its existing host.

- Build: `npm install --include=dev && npm run build`
- Start: `npm start`
- Health check: `/api/health`
- Region: Singapore

Required Render values: `FIREBASE_SERVICE_ACCOUNT_BASE64`, `SERVER_INGEST_SECRET`, `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`, and `ADMIN_SESSION_SECRET`. `NODE_ENV` and `MC_SERVER_NAME` are set by render.yaml. Keep service-account JSON and secrets out of GitHub.

## Phase 6 — Paper plugin

The Paper 1.21.11 plugin source and build files are in `paper-plugin/`. See [paper-plugin/README.md](paper-plugin/README.md) for building and installation. Configure its ingest secret to exactly match Render's `SERVER_INGEST_SECRET`.

The plugin sends joins, leaves, deaths, player kills, advancements and periodic online/max-player/uptime status. It intentionally does not collect IP addresses, chat, passwords or command contents.

## Current limitations

- TPS, RAM and CPU are shown as awaiting plugin metrics; this plugin version does not yet transmit those metrics.
- Moderation records can be written to the protected API, but a full moderation-management UI is not included yet.
- Public visibility switches are stored for the next public-API enforcement pass; do not treat them as access control until that enforcement is deployed.
- Build and live Render/Firestore tests must still be run after configuring secrets.
