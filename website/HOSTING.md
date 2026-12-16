# Hosting the website

The website is a small Node.js program with no packages to install. It runs on anything that can run Node.js 18 or newer: Windows, a Linux VPS, Docker, a managed Node.js host, or cPanel/Plesk hosting that offers Node.js apps.

It does **not** run on hosting that only serves static files or PHP, because it has to receive live data from your game server.

Your host must:

- run Node.js 18+ as a long-running app (not "serverless functions")
- keep files between restarts, or give you a persistent disk
- provide an `https://` address

## First run, on any system

1. Upload this folder and start `server.js` (`npm start` does the same).
2. It creates `server-config.json` with a random secret. Set `publicUrl` to your site's address and list your servers. Leave `collectorSecret` out and one is generated for each server.
3. Restart. It writes a `GameUserSettings-<id>.txt` for each server.
4. Stop each game server, paste its text at the end of `GameUserSettings.ini`, and start it again.

Never share `server-config.json` or the `GameUserSettings-*.txt` files: they contain the secrets. The website does not serve them, but do not place this folder inside a public web folder such as `public_html`.

## Settings a host may need (environment variables)

| Variable | Use |
|---|---|
| `PORT` | Port to listen on. Most hosts set this for you. When it is set, the site accepts outside connections and expects one proxy in front. |
| `PUBLIC_URL` | Overrides `publicUrl`. |
| `COMPANION_DATA` | Folder for config and saved data. Point it at your persistent disk. |
| `COMPANION_CONFIG` | The whole config as JSON text, for hosts where you cannot edit files. Each server must include its `collectorSecret`. |
| `COMPANION_HOST` | Address to listen on, if you need a specific one. |

If the disk is wiped on every deploy and you do not set `COMPANION_DATA` or `COMPANION_CONFIG`, a new secret is created each time and your game server stops being accepted.

## cPanel or Plesk (Node.js app)

Upload the folder outside `public_html`, create a Node.js app with that folder as the application root and `server.js` as the startup file, then start it. A sub-folder address such as `https://example.com/tracker` works if `publicUrl` includes `/tracker`.

## Managed Node.js host

Start command `npm start`, no build step, health check `/api/health`. Attach a persistent disk and set `COMPANION_DATA` to its path.

## Docker

```
docker build -t asa-companion .
docker run -d --restart unless-stopped -p 127.0.0.1:8787:8787 -v companion-data:/data -e PUBLIC_URL=https://tracker.example.com asa-companion
```

Config and the generated ini text are in the `/data` volume. Put an HTTPS proxy in front.

## Linux VPS

Run it as a service, `/etc/systemd/system/asa-companion.service`:

```
[Unit]
Description=ASA Companion Tracker
After=network-online.target

[Service]
WorkingDirectory=/opt/asa-companion
ExecStart=/usr/bin/node server.js
Restart=always
User=asacompanion

[Install]
WantedBy=multi-user.target
```

Then put nginx with a certificate in front:

```
server {
  listen 443 ssl;
  server_name tracker.example.com;
  client_max_body_size 10m;
  location / {
    proxy_pass http://127.0.0.1:8787;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  }
}
```

Add `"trustProxy": 1` to `server-config.json` so wrong-code limits apply per visitor. Add one for each extra proxy, for example 2 with Cloudflare in front of nginx.
