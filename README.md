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
