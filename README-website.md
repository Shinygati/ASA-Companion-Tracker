# ASA Companion Tracker

The website and gateway for the ASA Companion Tracker mod. Each server owner runs their own copy; one copy can run a whole cluster.

## Set up

New here? `SETUP.md` in the full package has every step in order. In short:

Runs on Windows, Linux, Docker and web hosts that support Node.js apps. See [HOSTING.md](HOSTING.md) for hosts; on your own PC:

1. Install Node.js 18 or newer and run `start-website.cmd` (Windows) or `sh start-website.sh` (Linux). The first run creates `server-config.json` with a random secret.
2. In that file set `publicUrl` to the address players will use and list your servers, each with a unique `id` and a `name`. `server-config.example.json` shows the options. Leave `collectorSecret` out and it is generated.
3. Start it again. It writes a `GameUserSettings-<id>.txt` for each server, including the QR code for your server address.
4. Paste that text into the matching server's `GameUserSettings.ini` while the server is stopped, then start it.
5. For players outside your network use a `https://` address.

Keep the quotes around `WebsiteURL`. Without them the game treats `//` as a comment and cuts the address down to `http:`.

`ServerSecret` belongs only in the server's ini and `server-config.json`. Keep the generated text files private.

## Map coordinates

The mod samples the game's own GPS calculation and the website works out the scale of any map from that. If it cannot, the website hides that map's locations and prints a warning instead of showing wrong positions; you can then set `mapBounds` (the world X/Y at GPS 0 and 100) in the server entry. `mapBounds` always wins over the automatic value.

## Watchtowers

On maps that have them (Dragontopia), the mod lists every watchtower and checks which ones each online player has unlocked. Unlocked watchtowers are yellow, locked ones are grey.

## Creatures

The **Creatures** tab lists the creatures that can spawn on the map, including any that mods add. Choosing one marks the areas where it can spawn; a dashed outline means a cave. These are spawn areas, not live creatures. The mod reads them from the game's own spawn managers, so a map or mod that spawns creatures in another way will not show them.

## Outposts

Lost Colony's outposts are missions in the game, but have their own button, **Outposts**, with the names players see: Molten Works, Marksman's Hold, Breeding Pits, Gladiator's Keep, Outpost Defense and Resource Cache, with their size and difficulty. Other maps get the button only once the game server has sent one. The difficulty filter works here too.

## Orbital supply drops

Orbital supply drops have their own button, **Orbital supply drops**. It is always there on Extinction and Astraeos. On any other map it appears once the game server has sent a drop, and then stays for that map. The drops themselves are shown only while they are in the game.

## Deep sea loot crates

Supply crates and orbital supply drops disappear when the game server restarts, so they are taken off the map about 90 seconds after the server goes offline and come back when it is running.

Many deep sea loot crates spawn inside or below the ground, where nobody can reach them. `deep-sea-crates.json` lists the spots players can reach, as `[latitude, longitude]` for each map.

- **Ragnarok** is marked `"complete": true`: only the five known desert spots are shown, bright when a crate is there and faded when not.
- **The Island, The Center and Scorched Earth** have lists that may miss some spots, so every crate stays on the map and the others say "may be out of reach".
- Maps that are not in the file show every crate.

You can add spots or maps to the file and restart the website. Set `complete` to `true` once a list is right for your map. The spots come from the ARK Official Community Wiki and player guides.

## Items

The **Items** tab lets players search for an item, such as a weapon, armour, saddle or structure, and shows where it can be found: supply crates and missions that are on the map now, and faded pins where such a crate can appear. Sources without a known place are listed by name.

The mod reads the loot of each kind of crate and mission while the server runs, so custom loot in `Game.ini` and loot changed by other mods is followed. Items from mods show their own name and get their icon from the game. A kind of crate is listed once it has appeared since the website first ran, so the list fills up over time.

Players never see what is inside a particular crate. An item that is only known from crate contents stays hidden until at least three crates of that kind were read. Creature and boss drops are not included. The list is kept in `loot-<id>.json`.

## Scanning

Watchtowers, terminals, spawn areas and resources are scanned when the website asks for it. The game server checks in every 10 seconds and the website's answer carries the request, so it does not matter which of the two starts first, and either can restart on its own.

- **The website started:** the game server scans watchtowers, terminals and spawn areas again. Resources are skipped when the website already has a finished list for this map.
- **The game server started:** everything is scanned, resources included.
- **The map changed since the last scan:** the old lists are cleared and everything is scanned, resources included.

## Terminals

Places to transfer between servers: City Terminals on Extinction and obelisk terminals on other maps. They are found in the same scan as watchtowers. Only the classes listed in the `Get Terminals` event of `BP_CompanionWebBridge` are included. That covers the obelisks of every official map that has them and Extinction's city terminals, but not terminals that only summon a boss.

## Missions

Missions show while they are active and can be filtered by difficulty: Gamma, Beta and Alpha. Genesis has no such filter, because its missions always start at the same map location; each one is a single marker. Missions without one, such as gold islands, are under **No set difficulty**.

## Nests

Nests come and go, so the map shows every spot where a creature can nest, and what is there right now: a nest with an egg, a nest without one, or nothing. The possible spots come from the map's own nest lists (any `CustomActorList` whose tag contains "Nest") in the same scan as watchtowers. Nests and eggs are checked every 20 seconds. Each one is named after its creature, such as Wyvern, Rock Drake, Magmasaur or Deinonychus.

Dragontopia's dragon nests are missions, so only the active ones are shown. The game moves them to new places over time.

Gigantoraptor nests are left out. To hide nests from players, set `"nests": false` under `enabled`.

## Tracking in game

Select a location on the website and press **Track in game**. The game server asks the website every few seconds for new requests, then shows a waypoint to that player only. Tracking ends when the player presses **Stop**, or comes within 25 m of the spot. Resources lead to a real node in the chosen area.

## Map pictures and icons

`art/maps` holds the in-game map for The Island, The Center, Scorched Earth, Ragnarok, Aberration, Extinction, Valguero, Astraeos, Genesis, Lost Colony and Dragontopia. The website picks one from the map name the server reports. Other maps, such as mod maps, get theirs from the game automatically: while a player is online, that player's game sends the map's own minimap picture, slowly, over about four minutes, and the website keeps it in `maps/` next to `server-config.json`. If the player leaves, the next one sends the rest. When a map goes on outside GPS 0 to 100, the page shows all of it. Delete the files there to get a new one. This needs a map with a minimap in the game. To use a picture of your own, add a square one that covers GPS 0 to 100 and either:

- save it as `art/maps/<MapName>.webp`, where a map called `MyMap_WP` needs `MyMap.webp`, or
- set `"mapImageFile": "my-map.png"` for that server in `server-config.json` (PNG, JPG or WebP).

`"mapArt": "TheIsland"` forces one of the included pictures.

Genesis is two maps on top of each other: the ocean lies high above the other biomes, at the same coordinates. The page has a **Main map / Ocean** switch there, opens on the part the player is in, and turns to the right part when you choose a location. `layers.js` holds the edges of both. With your own `mapImageFile` or `mapArt`, Genesis stays one map.

`art/icons` holds the item icons. Resources and item finder items without one, such as modded ones, get theirs from the game automatically. While a player is online, that player's game draws the missing icons in the background, one after the other, and the website keeps them in `icons/` next to `server-config.json`. Nobody has to open anything on the website. Icons of items someone is looking at come first. A new server can need hundreds, so this takes a while the first time; it continues whenever someone is online. Each icon is made once. Delete a file there and restart to have it made again. Until then the item shows the fiber icon.

You can also add one yourself. A resource gets its own icon when a file with its name is there, such as `art/icons/my-resource.webp` for "My Resource". See [CREDITS.md](CREDITS.md) for where the art comes from.

## Explorer notes

The mod sends each note's index and location. Titles come from `note-titles.json`, which is keyed by that index (from Primal Game Data, Explorer Note Entries) plus the named Dear Jane notes. Notes added by other mods use the title the game gives them. When the base game adds notes, that file needs new entries.

## Resources

The mod goes through all harvestable foliage when the website has no complete list for the map. Once every part of the map was scanned, that list is used for 30 days before a server start scans again. Set `"resourceScan": "always"` for a server in `server-config.json` to scan after every server start instead. An ARK server only loads parts of its map, so after the parts that are loaded already, the mod moves an invisible loading point over the whole map, waits for each area to load and scans it. That only happens while **nobody is connected**, because loading areas costs server time. It pauses when someone joins and goes on when the server is empty again. With players online it scans, in small steps, only the areas they load themselves, once a minute. Very dense foliage is sampled, so its counts are estimates. It counts nodes per 70 m square and sends those counts with the position of one node per square, never single nodes. The website keeps the list in `resources-<id>.json`. Later scans add what is new and never remove anything; to start over, stop the website, delete that file and start it again. Under **Resources**, players pick a resource to see a soft heat map of where it grows: yellow where there is some, red where there is most. Up to 24 pins mark the best spots, which can be tracked in game. The map never draws single nodes, so it stays fast on phones. For a resource that is nearly everywhere, only its richer parts stand out.

In singleplayer the game only loads the part of the map around the player, so the list only covers the places that were loaded during a scan. On a dedicated server the scan visits the whole map, as described above. A big map takes a long time: Dragontopia has about 3,000 points to visit. The **Scanner** tab shows where on the map the scan is now, how far it is and when it is paused. Keep the website running meanwhile, because what is found while it is off is only sent again after the next server start. A server restart begins the round again, but everything found before is kept.

### Maps that come with a finished scan

`scans` holds finished resource scans of official maps: The Island, Scorched Earth, The Center, Aberration, Extinction, Astraeos, Ragnarok, Valguero, Genesis (both its main map and its ocean), Lost Colony and Dragontopia. A server on such a map has all its resources as soon as it sends its first data, and does not scan at all, unless it has `"resourceScan": "always"`. To add another map, let a scan finish, then run `node make-scan.js resources-<id>.json` and raise `SHIPPED` in `resources.js`.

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

`enabled` can switch off `missions`, `outposts` (Lost Colony outposts), `nests`, `veins`, `loot`, `drops` (orbital supply drops), `dams` (beaver dams), `artifacts`, `notes`, `glitches`, `watchtowers`, `terminals`, `spawns` (the creature tracker), `items` (the item finder), `resources` or `playerLocation`. `catalogFile` adds fixed markers; see `catalog.example.json`. `mapImageFile` sets the map picture. `resourceScan` set to `"always"` scans the resources after every server start.

## Known limits

- Only foliage resources are scanned. Resources from structures or creatures are not.
- Missions and crates appear only while the server has them loaded.
