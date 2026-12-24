# Pitch textures

| File | What it is | Source | Licence |
| --- | --- | --- | --- |
| `grass_albedo.jpg` | Short lawn, colour (1024 px) | "Grass 008" by ambientCG, https://ambientcg.com/a/Grass008, taken from Patch's asset library (`ambientcg:Grass008`, 1K maps) | CC0 1.0 Universal, https://creativecommons.org/publicdomain/zero/1.0/ |
| `grass_normal.jpg` | The same lawn's normal map (OpenGL convention) | as above | CC0 1.0 |
| `grass_orh.jpg` | Packed from the same material: red = ambient occlusion, green = roughness, blue = height | as above | CC0 1.0 |

Changes made here: re-encoded as JPEG, and the occlusion, roughness and height maps packed into one file.
No credit is required by the licence; this file is the record of where the maps came from.

Everything else on the pitch (mowing pattern, line markings, glass, nets, boards, light strips, the large-scale
turf noise) is drawn in code in `src/render/pitch/` and `src/render/arenaMesh.ts`.

The sky (`public/stadium/sky.jpg`, `sky_1k.hdr`) and the stadium model belong to the stadium work; see its notes.
