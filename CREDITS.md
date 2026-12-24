# Credits

KICKOFF is made by Patch (https://patch.gg). These are the works it uses, by others, with thanks. The game shows the
same list on its Credits screen (`game/public/credits.json`); every sound is credited in detail, library by library,
in `game/public/audio/CREDITS-audio.md`.

## Code

| Work | By | Licence |
| --- | --- | --- |
| [three.js](https://threejs.org) | three.js authors | MIT |
| [postprocessing](https://github.com/pmndrs/postprocessing) | Raoul van Rüschen | Zlib |
| [RocketSim](https://github.com/ZealanL/RocketSim), the reference the car handling was ported from | ZealanL | MIT |

The licences of the libraries in a build are written to `THIRD-PARTY-NOTICES.md` beside it.

## The panda (Fantasy mode)

| Work | By | Licence |
| --- | --- | --- |
| The panda's body (`panda.glb`, not in this repo: see MISSING_ASSETS.md) | AI-generated: Meshy 7.1 image-to-3D with its Mixamo-skeleton rig, from a picture. The character is its owner's | not open source, not ours to license |
| The stand-in panda (`game/public/panda/fighter.glb`) | AI-generated: an original character, Nano Banana 2.1 concept, Meshy 7.1 image-to-3D with its Mixamo-skeleton rig | ours |
| Run, idle and cheer clips (`anims.glb`, not in this repo) | Meshy animation library (run_fast_3, Idle_12, Cheer_with_Both_Hands) | used in-game |
| Sprint clip (`sprint.glb`, not in this repo) | Mixamo (Standard Sprint) | used in-game |
| Footsteps on grass, kicks landing (`game/public/audio/sfx/panda_step_*.opus`, `panda_kick_*.opus`) | Kenney, Impact Sounds: https://kenney.nl/assets/impact-sounds (cut short and made mono) | CC0 1.0 |
| The panda's boost (`game/public/audio/sfx/panda_gas_*.opus`) | Ours, made in code | CC0 1.0 |

## Cars (CC BY 4.0, https://creativecommons.org/licenses/by/4.0/)

| Model | By | Page |
| --- | --- | --- |
| Cartoon Sports Car | Nirvana Studio (modelled by pr1me_3d) | https://sketchfab.com/3d-models/cartoon-sports-car-bd149c9a899d46bfa97326934dfa769c |
| Stylized SUV Car | Nirvana Studio (modelled by pr1me_3d) | https://sketchfab.com/3d-models/stylized-suv-car-b919f6125e0e42d999d27d3a8aa5c0be |
| Placeholder MV6 '83 - Low poly model | Daniel Zhabotinsky | https://sketchfab.com/3d-models/placeholder-mv6-83-low-poly-model-d78bdfc34e024ac7926853f9ae863190 |
| Yellow Muscle Car | animanyarty | https://sketchfab.com/3d-models/yellow-muscle-car-b65fff8a01d34365b8f25025409f8bef |
| LowPoly Offroadcar | Pontene | https://sketchfab.com/3d-models/lowpoly-offroadcar-31eb714969f746a3973671130d270366 |

They were resized, re-centred and given separate wheels for the game (`assets-src/cars/_pipeline/`). The boxy
hatch everyone drives by default is our own.

The Wedge is not from the original game: it is an original design made for this remix, built in code with Claude's help
(`assets-src/cars/wedge/`).

The player banners' car pictures (`game/public/banners/`) are pictures of these same cars, repainted blue and orange, so
each one keeps its car's credit and licence. The banner backgrounds and logos are drawn in code for this remix.

## Music (CC0 1.0, from OpenGameArt)

| Track | By | Page |
| --- | --- | --- |
| Black Diamond | Joth | https://opengameart.org/content/black-diamond |
| Elevate | Fupi | https://opengameart.org/content/elevate-instrument-tracks |
| Liquid Flame | Of Far Different Nature | https://opengameart.org/content/liquid-flame |
| Lost in the Snow Wave | hatmix | https://opengameart.org/content/lost-in-the-snow-wave |
| Hypnotic Chill (Extended 4 minute mix) | cynicmusic (The Cynic Project) | https://opengameart.org/content/hypnotic-chill-extended-4-minute-mix |

## Sound

- Field recordings from the **Sonniss GDC Game Audio Bundles** (2015 to 2020), Sonniss and its contributing
  libraries, under the Sonniss GDC bundle licence (https://sonniss.com/gdc-bundle-license/): use inside a game only.
  They are not in this repository: see MISSING_ASSETS.md.
- Ball, ping, horn and post recordings from **Freesound** contributors, CC0 1.0 (listed in CREDITS-audio.md).

## Pitch, stadium and sky (CC0 1.0)

| Work | By | Page |
| --- | --- | --- |
| Kloofendal 48d Partly Cloudy (Pure Sky) | Poly Haven | https://polyhaven.com |
| Grass 008, Grass 004, Grass 001 | ambientCG | https://ambientcg.com |
| Pine Sapling Medium, Jacaranda Tree, Island Tree 01 | Rob Tuytel and Rico Cilliers (Poly Haven) | https://polyhaven.com |
| Tree Small 02 | Rico Cilliers (Poly Haven) | https://polyhaven.com/a/tree_small_02 |
| Searsia Burchellii, Othonna Cerarioides | James Ray Cock and Jenelle van Heerden (Poly Haven) | https://polyhaven.com |
| Didelta Spinosa | Jenelle van Heerden (Poly Haven) | https://polyhaven.com/a/didelta_spinosa |

## Interface

| Work | By | Licence |
| --- | --- | --- |
| [Barlow Condensed](https://github.com/jpt/barlow) | Jeremy Tribby | SIL Open Font License 1.1 (`game/public/ui/OFL-BarlowCondensed.txt`) |
