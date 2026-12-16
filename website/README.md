# ASA Companion Tracker

The website and gateway for the ASA Companion Tracker mod. Each server owner runs their own copy; one copy can serve a whole cluster.

## How it works

1. The mod's singleton reads `[CompanionTracker]` from each server's `GameUserSettings.ini`.
2. `BP_CompanionWebBridge` runs on the server only. Every 20 seconds it posts online players (EOS ID, link code, location), missions, supply crates, explorer notes and glitches to `WebsiteURL/api/mod`. One player per second is checked for unlocked notes, so each player sees their own progress. ARK's audit function blocks every other address.
3. Players press F10 (or use the multi-use wheel) to see the site address and a six digit link code. **Open companion website** opens the browser on PC and shows a QR code on console.
4. On the website the player picks the server and enters the code. That ties the browser to their EOS ID, so they see the map and their own **You** marker.

No server plugin is needed.

## Set up

New here? `SETUP.md` in the full package has every step in order. In short:

Runs on Windows, Linux, Docker and web hosts that support Node.js apps. See [HOSTING.md](HOSTING.md) for hosts; on your own PC:

1. Install Node.js 18 or newer and run `start-website.cmd` (Windows) or `sh start-website.sh` (Linux). The first run creates `server-config.json` with a random secret.
2. In that file set `publicUrl` to the address players will use and list your servers, each with a unique `id` and a `name`. `server-config.example.json` shows the options. Leave `collectorSecret` out and it is generated.
3. Start it again. It writes a `GameUserSettings-<id>.txt` for each server, including the QR code for your address.
4. Paste that text into the matching server's `GameUserSettings.ini` while the server is stopped, then start it.
5. For players outside your network use an `https://` address.

Keep the quotes around `WebsiteURL`. Without them the game treats `//` as a comment and cuts the address down to `http:`.

`ServerSecret` belongs only in the server's ini and `server-config.json`. Keep the generated text files private.

## Map coordinates

The mod samples the game's own GPS calculation and the website works out the scale of any map from that. If it cannot, the website hides that map's locations and prints a warning instead of showing wrong positions; you can then set `mapBounds` (the world X/Y at GPS 0 and 100) in the server entry. `mapBounds` always wins over the automatic value.

## Watchtowers

On maps that have them (Dragontopia), the mod lists every watchtower and checks which ones each online player has unlocked. The button is hidden on official maps without watchtowers. Anywhere else it stays on the page and is empty until the game server has sent them.

## Creature tracker

The **Creature tracker** tab lists the creatures that can spawn on the map, including any that mods add. Choosing one marks the areas where it can spawn; a dashed outline means a cave. These are spawn areas, not live creatures. The mod reads them from the game's own spawn managers, so a map or mod that spawns creatures in another way will not show them.

Base game names come from `creature-names.json`. A creature that is not in that file is labelled **Mod creature** and gets its name from its class, so add new base game creatures there. The finished list is kept in `spawns-<id>.json`.

## Scanning

Watchtowers, terminals, spawn areas and resources are scanned when the website asks for it. The game server checks in every 10 seconds and the website's answer carries the request, so it does not matter which of the two starts first, and either can restart on its own.

- **The website started:** the game server scans watchtowers, terminals and spawn areas again. Resources are skipped when the website already has a finished list for this map.
- **The game server started:** everything is scanned, resources included.
- **The map changed since the last scan:** the old lists are cleared and everything is scanned, resources included.

## Terminals

Places to transfer between servers: City Terminals on Extinction and obelisk terminals on other maps. They are found in the same scan as watchtowers, and the button stays on the page, empty until the game server has sent them. Only the classes listed in the `Get Terminals` event of `BP_CompanionWebBridge` are included. That covers the obelisks of every official map that has them and Extinction's city terminals, but not terminals that only summon a boss.

## Missions

Missions show while they are active and can be filtered by difficulty: Gamma, Beta and Alpha. Genesis has no such filter, because its missions always start at the same place; each one is a single marker. Missions without one, such as gold islands, are under **No set difficulty**.

## Nests

Nests come and go, so the map shows every spot where a creature can nest, and what is there right now: a nest with an egg, a nest without one, or nothing. The possible spots come from the map's own nest lists (any `CustomActorList` whose tag contains "Nest") in the same scan as watchtowers. Nests and eggs are checked every 20 seconds. Each one is named after its creature, such as Wyvern, Rock Drake, Magmasaur or Deinonychus.

Dragontopia's dragon nests are missions, so there only the active ones are shown. The game moves them to new places over time.

Gigantoraptor nests are left out. To hide nests from players, set `"nests": false` under `enabled`.

## Tracking in game

Select a location on the website and press **Track in game**. The game server asks the website every few seconds for new requests, then shows a waypoint to that player only. Tracking ends when the player presses **Stop**, or comes within 25 m of the spot. Resources lead to a real node in the chosen area.

## Map pictures and icons

`art/maps` holds the in-game map for The Island, The Center, Scorched Earth, Ragnarok, Aberration, Extinction, Valguero, Astraeos, Genesis, Lost Colony and Dragontopia. The website picks one from the map name the server reports. For any other map, add a square picture that covers GPS 0 to 100 and either:

- save it as `art/maps/<MapName>.webp`, where a map called `MyMap_WP` needs `MyMap.webp`, or
- set `"mapImageFile": "my-map.png"` for that server in `server-config.json` (PNG, JPG or WebP).

`"mapArt": "TheIsland"` forces one of the included pictures.

`art/icons` holds the item icons. A new resource gets its own icon when a file with its name is there, such as `art/icons/my-resource.webp` for "My Resource". See [CREDITS.md](CREDITS.md) for where the art comes from.

## Explorer notes

The mod sends each note's index and location. Titles come from `note-titles.json`, which is keyed by that index (from Primal Game Data, Explorer Note Entries) plus the named Dear Jane notes. Notes added by other mods use the title the game gives them. When the base game adds notes, that file needs new entries.

## Resources

The mod goes through all harvestable foliage in small steps, **once per server start**, or when the website has no finished list for the map. It counts nodes per 70 m square and sends those counts with the position of one node per square, never single nodes. The website keeps the list in `resources-<id>.json`. Later scans add what is new and never remove anything; to start over, stop the website, delete that file and start it again. Players pick a resource type to see its locations.

## Clusters

Give them the same `"cluster"` name. The website then writes one `GameUserSettings-<cluster>.txt` for all of them, and you paste it once:

```
"servers": [
  { "id": "the-island", "name": "The Island", "cluster": "my-cluster" },
  { "id": "dragontopia", "name": "Dragontopia", "cluster": "my-cluster" }
]
```

The map tells the servers apart, so each needs a different map. The `id` or `name` has to be the map's name. If neither is, add `"map"` with its level name, such as `"map": "Svartalfheim_WP"`. The website window shows the exact name when a map is not listed. Two servers on the same map need separate ini files and no shared `cluster`.

Players link once for the whole cluster.

## Settings per server

`enabled` can switch off `missions`, `nests`, `veins`, `loot`, `artifacts`, `notes`, `glitches`, `watchtowers`, `terminals`, `spawns` (the creature tracker), `resources` or `playerLocation`. `catalogFile` adds fixed markers; see `catalog.example.json`. `mapImageFile` sets the map picture.

## Known limits

- "Caves and covered areas" means something solid is above the note, so a note under an arch or roof also counts. "Boss arenas" are the boss holograms.
- Only foliage resources are scanned. Resources from structures or creatures are not.
- Missions and crates appear only while the server has them loaded.
