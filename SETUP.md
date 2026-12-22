# Setup

You need three things: the website running, its settings pasted into your game server, and the mod on that server. Playing alone on PC? See [Singleplayer on PC](#singleplayer-on-pc). It does not matter which one starts first.

## 1. Start the website

1. Install **Node.js 18 or newer** from https://nodejs.org (the LTS version is fine).
2. Put the `website` folder somewhere permanent. Do not put it inside a public web folder.
3. Start it:
   - **Windows:** double-click `start-website.cmd`
   - **Linux:** `sh start-website.sh`

The first start creates `server-config.json` with a random secret. Close the window (or press Ctrl+C) and go to step 2.

## 2. Fill in your settings

Open `website/server-config.json` in a text editor. It looks like this:

```
{
  "publicUrl": "http://127.0.0.1:8787",
  "servers": [
    { "id": "my-server", "name": "My server", "collectorSecret": "created for you" }
  ]
}
```

- **`publicUrl`**: the address players will open. See the table below.
- **`servers`**: one entry for each game server.
  - `id`: short and unique, using only a-z, 0-9, `-` and `_`
  - `name`: what players see in the list
  - `collectorSecret`: leave it out for a new server and one is created

A cluster looks like this:

```
"servers": [
  { "id": "the-island", "name": "The Island" },
  { "id": "dragontopia", "name": "Dragontopia" }
]
```

### Servers that share one `GameUserSettings.ini`

Give them the same `"cluster"` name. The website then writes one `GameUserSettings-<cluster>.txt` for all of them, and you paste it once:

```
"servers": [
  { "id": "the-island", "name": "The Island", "cluster": "my-cluster" },
  { "id": "dragontopia", "name": "Dragontopia", "cluster": "my-cluster" }
]
```

The map tells the servers apart, so each needs a different map. The `id` or `name` has to be the map's name. If neither is, add `"map"` with its level name, such as `"map": "Svartalfheim_WP"`. The website window shows the exact name when a map is not listed. Two servers on the same map need separate ini files and no shared `cluster`.

Players link once for the whole cluster.

### Which address to use

| Where the website runs | Set this |
|---|---|
| Only testing, on the same PC as the game server | Leave `publicUrl` as `http://127.0.0.1:8787` |
| Your home network only | `"publicUrl": "http://192.168.1.20:8787"` (that PC's own address) and add `"host": "0.0.0.0"` next to it. Allow port 8787 in the firewall. |
| Open to all your players | A web host, VPS or Docker with an `https://` address. Follow `HOSTING.md`. |

Use `https://` for anything outside your own network, because link codes and the server secret travel over that connection.

Start the website again after changing this file. It now writes one `GameUserSettings-<id>.txt` for each server.

## 3. Connect each game server

1. **Stop the game server.** It overwrites its settings file when it closes.
2. Open the server's `GameUserSettings.ini`, normally in `ShooterGame\Saved\Config\WindowsServer`.
3. Copy everything from that server's `GameUserSettings-<id>.txt` (or `GameUserSettings-<cluster>.txt`) and paste it at the end:

```
[CompanionTracker]
WebsiteURL="https://tracker.example.com"
WebsiteQR=...
ServerID=the-island
ServerSecret=...
```

4. Add the mod to the server: `-mods=<your mod's CurseForge project ID>` in its launch options, with other mod IDs separated by commas.
5. Start the game server.

**Keep the quotes** around `WebsiteURL`. Without them the game cuts the address off at `//`.

If you change `publicUrl` later, start the website again and paste the new text: the QR code changes too.

## 4. Link a survivor

1. Join the server. Press **F10** or pick **Companion Tracker** on the multi-use wheel.
2. Choose **Open companion website**. Console players get a QR code to scan instead.
3. Pick the server on the website and enter the six digit code.

To use another account or start over, press **Unlink** on the website and enter the new code.

The first data arrives within about 30 seconds. Watchtowers, terminals and creature spawn areas follow soon after. Maps that come with a finished resource list (every official map) need no resource scan. On other maps the resources are scanned once, beginning after 60 seconds, and the website keeps the list. The scan runs at full speed while nobody is connected, which can make the server lag briefly, and slower when players are online. Update the mod and the website together: an older website cannot read the newer mod's resource scan.

## Singleplayer on PC

Singleplayer works too, with the website running on the same PC as the game. Consoles cannot do this.

1. Follow step 1 above and leave `publicUrl` as `http://127.0.0.1:8787`.
2. Close the game. Open `ShooterGame\Saved\Config\Windows\GameUserSettings.ini` in your ARK: Survival Ascended folder, and paste the text from `GameUserSettings-my-server.txt` at the end.
3. Turn on the mod in the game's mod list.
4. Disable hibernation. Otherwise the game only keeps the area around you active, and the map will be missing things further away.
5. Start the website, then your game, and link your survivor as in step 4 above.

Nothing leaves your PC. Because the address only works on that PC, a phone cannot open it unless you use your home network address from step 2.

## Keeping it running

The website has to stay running. On Windows, leave its window open, or put a shortcut to `start-website.cmd` in the Startup folder (press Win+R and type `shell:startup`). `HOSTING.md` shows how to run it as a service on Linux or with Docker.

**Updating:** update the website and the mod together. Stop the website and copy the new files over the old ones. Your settings and data are not in this package, so they stay.

**Backing up:** keep copies of `server-config.json` and `server-data.json`.

**Private files:** never share `server-config.json`, `server-data.json` or any `GameUserSettings-*.txt`. They hold your secrets and player links.

## If something is wrong

| Problem | Fix |
|---|---|
| In game it says the website is not configured | The `[CompanionTracker]` text is missing, or was pasted while the server was running. Stop the server, paste it again and start it. |
| "The website is not receiving data from this server yet" | Wait 30 seconds. If it stays, check that the website is running, that the game server can open `WebsiteURL`, and that `ServerID` and `ServerSecret` match `server-config.json`. |
| "Code not found" | Stay in game and read the code from the panel again. Check that you picked the right server. |
| Resources or creatures are missing | The game server is still scanning. Resources are only searched over the whole map while nobody is connected, and big maps take a long time; the website shows the percentage. Check that the website and the mod are both up to date. To scan resources again, add `"resourceScan": "always"` to that server in `server-config.json`, then restart the website and the game server. |
| "Port 8787 is already in use" | Another copy is open. Close it, or add `"port": 8788` to `server-config.json` and use that port in `publicUrl`. |
| Map locations are hidden | The game gave no usable map scale. See "Map coordinates" in `README-website.md`. |
| A change does not show | Press Ctrl+F5 on the website. |
