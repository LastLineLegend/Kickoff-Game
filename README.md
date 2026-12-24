---
kind: game
engine: three.js
---

# KICKOFF

> **This is our own remix of [KICKOFF](https://patch.gg/games/blendi/kickoff) by @blendi.** Thank you for sharing the
> code! The original's source is at https://git.patch.gg/blendi/kickoff.git. We changed the cars, ball, menus, modes and
> online play, and it now runs on its own small server (`game/server/`). Build and start it with
> `npm run build && npm run serve` inside `game`. The rest of this page is from the original.

Rocket-car football in the browser: drive, jump, boost and fly into a giant ball, 1v1 to 3v3, alone against the
computer or online with friends. A stadium on the edge of a city, a full match with replays and a crowd, and free
play to practise.

On Patch as `blendi/kickoff`: https://patch.gg/games/blendi/kickoff

> **Most of the game's sounds aren't in this repo.** They are cut from recordings whose licence allows them inside a
> game but not as files anyone can download. Without them the game builds and plays with its music and its ball
> sounds. [MISSING_ASSETS.md](MISSING_ASSETS.md) says where each comes from and how to put them all back.

> **Fantasy mode's character isn't in this repo either.** With his files in `game/public/panda/` the title menu has a Fantasy
> mode switch, which puts characters on foot on the pitch; without them the game is the cars alone
> ([MISSING_ASSETS.md](MISSING_ASSETS.md#the-panda-fantasy-mode)).

## What's in it

- **Its own simulation**, fixed at 120 steps a second, in TypeScript with nothing random in it: cars that drive up
  walls and across the roof, jump, double jump, dodge and fly on boost; a ball with spin; 34 boost pads. The
  handling follows [RocketSim](https://github.com/ZealanL/RocketSim) (MIT).
- **A full match**: kickoff countdown, goals with replays, overtime, stats, MVP, a crowd that reacts, bots on three
  levels.
- **Online play on Patch's rooms**, up to six: one player's page runs the match and the others predict their own car
  and catch up to it, so driving never waits on the network. Invite links, room codes, quick match; people can join
  part-way, and the match carries on when the host leaves.
- **A controller first**, keys and mouse too, every button rebindable; a ball camera, swivel and the usual camera
  settings.
- **Graphics that fit the PC**: High, Medium, Low, or Auto, which picks a tier and draws fewer pixels when frames
  come too slowly. Loading never freezes the page: every shader is built in the background behind the loading
  screen, so the first frame you see is like every other.

## Run it

It takes Node 22 or newer.

```sh
cd game
npm ci
npm run dev        # http://127.0.0.1:5580, reloads as you edit
npm run build      # makes game/dist/, the game as Patch serves it
npx vite preview   # serves game/dist/
```

Online play needs Patch's rooms; open the game with `?localrooms` in two windows of the same browser to play online
between them on your own PC.

## Controls

| | Controller | Keys and mouse |
| --- | --- | --- |
| Drive, brake and reverse | Right trigger, left trigger | W, S |
| Steer, and aim in the air | Left stick | A, D (W and S in the air) |
| Jump (twice to double jump, with a direction to dodge) | Cross / A | K or right mouse button |
| Boost | Circle / B | Left mouse button or J |
| Powerslide, air roll | Square / X, left trigger in the air | Shift |
| Air roll left, right | L1, R1 | Q, E |
| Ball camera | Triangle / Y | Space |
| Look around, rear view | Right stick, press it | Arrows, C or middle mouse button |
| Scoreboard | Press the left stick | Tab |
| Menu | Options / Menu | Esc |

All of them are on the Controls page in the game's settings, where they can be changed.

## How it's built

A browser game in TypeScript on [three.js](https://threejs.org) (WebGL) and
[postprocessing](https://github.com/pmndrs/postprocessing), bundled by Vite into a folder of static files.

- `game/src/sim/`: the simulation, which knows nothing of drawing and runs in Node (the tests play it there).
- `game/src/game/`: the match, input, camera, bots, replays and settings.
- `game/src/net/`: online play: the wire format, the host, the client with prediction and rewind.
- `game/src/render/`: the pitch, stadium, cars, ball, effects, the finishing pass and the loading warm-up.
- `game/src/audio/`, `game/src/ui/`: sound and the interface.
- `assets-src/`: how the assets were made: the stadium (a Blender script), the cars, the trees and shrubs (baked from
  Poly Haven models), the ball, and the tools that cut the sounds.

[AGENTS.md](AGENTS.md) says how to check and change it. [CREDITS.md](CREDITS.md) lists the work of others it uses.

## Licence

The code is MIT ([LICENSE](LICENSE)). Our own art is CC0, and the rest keeps the licence it came with
([LICENSE-ART](LICENSE-ART)).
