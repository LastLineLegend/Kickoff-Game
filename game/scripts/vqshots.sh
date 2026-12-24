#!/bin/bash
# The fixed set of stills for the visual quality pass: bash scripts/vqshots.sh <tag>   (writes shots/vq/<tag>/*.png)
# GAME_URL=http://127.0.0.1:5581/ bash scripts/vqshots.sh before   shoots the stable copy from the same cameras.
tag=${1:-after}
mkdir -p shots/vq/$tag
B="const g=window.__game; g.world.ball.pos={x:300/50,y:4930/50,z:93/50}; g.world.ball.vel={x:0,y:0,z:0}; g.world.ball.angVel={x:0,y:0,z:0}; g.player.place(-600,3600,17,1.2);"
v() { node scripts/view.mjs --width 1600 --height 900 --query "&noui&nobot" --eval "$B" --steps 4 "$@"; }
v --out shots/vq/$tag/padbig.png --pos "3250,-260,120" --at "3500,0,30" --fov 60
v --out shots/vq/$tag/padsmall.png --pos "-150,-1190,70" --at "0,-1024,5" --fov 60
v --out shots/vq/$tag/goal_near.png --pos "-500,4200,160" --at "150,5050,150" --fov 75
v --out shots/vq/$tag/goal_far.png --pos "600,2200,180" --at "0,5000,200" --fov 90
v --out shots/vq/$tag/pitch_high.png --pos "0,-3200,1500" --at "0,800,0" --fov 80
v --out shots/vq/$tag/stadium.png --pos "-3000,-4000,140" --at "1500,2500,700" --fov 100
v --out shots/vq/$tag/wall.png --pos "3300,1500,150" --at "4000,2400,200" --fov 80
v --out shots/vq/$tag/ball.png --pos "100,4600,130" --at "300,4930,93" --fov 50
v --out shots/vq/$tag/car_rear.png --pos "-760,3530,95" --at "-595,3605,25" --fov 60
v --out shots/vq/$tag/car_chase.png --pos "-698,3348,117" --at "-600,3600,103" --fov 110
