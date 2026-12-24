#!/bin/bash
# Third visual pass (2026-11-23): close views of the stadium's parts and of the city beyond it.
#   bash scripts/stadium3.sh <dir> [extra query]     e.g. bash scripts/stadium3.sh shots/vq3/stadium/after "&stadium=v5.glb"
#   GAME_URL=http://127.0.0.1:5581/ bash scripts/stadium3.sh shots/vq3/stadium/before
# Positions are simulation centimetres (x across, y goal to goal, z up).
dir=${1:-shots/vq3/stadium/now}
Q="&noui&nobot${2:-}"
mkdir -p "$dir"
v() { node scripts/view.mjs --width 1600 --height 900 --query "$Q" --steps 4 "$@"; }
# the city through each open corner, from the pitch
v --out "$dir/sky_ne.png" --pos "-2000,-3000,150" --at "30000,30000,5000" --fov 70
v --out "$dir/sky_nw_landmark.png" --pos "2000,-3000,150" --at "-23100,23600,9000" --fov 70
v --out "$dir/sky_sw.png" --pos "2000,3000,150" --at "-30000,-30000,5000" --fov 70
v --out "$dir/sky_se.png" --pos "-2000,3000,150" --at "30000,-30000,5000" --fov 70
# the city from high on a wall, and from outside
v --out "$dir/sky_wall_high.png" --pos "3800,-4000,1700" --at "-30000,30000,3000" --fov 90
v --out "$dir/aerial.png" --pos "26000,-26000,10000" --at "0,0,1500" --fov 60
v --out "$dir/landmark_near.png" --pos "-11000,11000,4000" --at "-23100,23600,12000" --fov 65
# the stands: low by the side wall (the chase camera's band above the wall), the roof's underside, a corner, an end
v --out "$dir/wall_low.png" --pos "3300,-1200,80" --at "4500,600,700" --fov 90
v --out "$dir/roof_under.png" --pos "0,-1000,300" --at "4200,800,4200" --fov 100
v --out "$dir/corner.png" --pos "-1500,-2500,200" --at "4400,5600,1800" --fov 90
v --out "$dir/end_stand.png" --pos "0,1500,250" --at "0,6500,1600" --fov 90
v --out "$dir/boxes_close.png" --pos "3600,-300,900" --at "5600,200,1400" --fov 60
