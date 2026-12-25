# STAR SMP Dashboard — Paper plugin

Paper **1.21.11**, Java **21**.

## Build
Run from this folder with Gradle installed:

```bash
gradle build
```

The plugin JAR is created at `build/libs/star-smp-dashboard-1.0.0.jar`.

## Install
1. Add the JAR to the Paper server's `plugins/` folder.
2. Start the server once, then stop it.
3. Open `plugins/StarSmpDashboard/config.yml`.
4. Set `dashboard-url` to your Render service URL.
5. Set `ingest-secret` to the exact `SERVER_INGEST_SECRET` value from Render.
6. Start Paper again.

The plugin reports join, quit, death, player-kill, advancement, online-player count, max players and uptime. It does not collect IP addresses, chat messages, passwords, or command contents.

Keep config.yml private: it contains the server's ingest credential. Never commit your real secret.
