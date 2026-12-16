# ASA Companion Tracker

A live map website for ARK: Survival Ascended servers. A mod on the game server sends locations to a website that the server owner hosts. Players link their survivor with a six digit code and then see the map, their own position and their own progress, and can mark a spot in game.

One website can list every server in a cluster.

## What is in this package

| Folder | What it is |
|---|---|
| `website` | The finished website, ready to run. This is also its full source code: there is no build step and nothing to download apart from Node.js. |
| `SETUP.md` | How to set up and run everything. **Start here.** |

## What players see

Missions (with a difficulty filter), nests (and whether they hold an egg), element veins, watchtowers, city and obelisk terminals, supply crates, artifacts, explorer notes, glitches and resources, plus their own position. A separate **Creature tracker** tab shows where each creature, modded ones included, can spawn. A category only shows if the map has it.

## More documents

- `website/README.md`: how it works, map pictures, icons and every setting
- `website/HOSTING.md`: web hosts, Docker and Linux servers
- `website/CREDITS.md`: where the map and icon art comes from. Keep it with the website.
