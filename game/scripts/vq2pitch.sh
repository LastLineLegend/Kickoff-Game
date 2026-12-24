#!/bin/bash
# Stills for the second visual pass on the pitch, the walls and the goals:
#   bash scripts/vq2pitch.sh <tag> [name ...]     writes shots/vq2/pitch/<tag>/<name>.png
#   GAME_URL=http://127.0.0.1:5581/ bash scripts/vq2pitch.sh before
# The first four are the vqref cameras (01, 03, 04, 05); the rest are close-ups. Positions in simulation cm.
tag=${1:-now}
shift
only=" $* "
out=shots/vq2/pitch/$tag
mkdir -p $out
Q=${VQ_QUERY:-"&noui&nobot"}
P() { echo "const g=window.__game; g.world.ball.pos={x:$4/50,y:$5/50,z:${6:-93}/50}; g.world.ball.vel={x:0,y:0,z:0}; g.world.ball.angVel={x:0,y:0,z:0}; g.player.place($1,$2,17,$3);"; }
v() {
  name=$1; shift
  if [ "$only" != "  " ] && [[ "$only" != *" $name "* ]]; then return; fi
  for try in 1 2 3; do
    node scripts/view.mjs --width 1600 --height 900 --query "$Q" --steps 4 --out $out/$name.png "$@" > /dev/null 2>&1 && [ -s $out/$name.png ] && break
    sleep 3
  done
}
v 01_chase_sideline --eval "$(P 2600 -1500 1.5708 0 0)" --pos "2600,-1770,117" --at "2600,-1500,95" --fov 110
v 03_high_pitch --eval "$(P 0 -3000 1.5708 0 0)" --pos "3900,-1500,900" --at "0,600,0" --fov 100
v 04_chase_wall --eval "$(P 2000 0 0 0 0)" --pos "1730,0,117" --at "2000,0,95" --fov 110
v 05_goal_front --eval "$(P 300 3600 1.5708 -2500 0)" --pos "300,3330,117" --at "300,3600,95" --fov 110
# close-ups
v turf_close --eval "$(P -2500 -3000 0 -3000 0)" --pos "600,-1700,95" --at "900,-1250,0" --fov 70
v turf_bands --eval "$(P -2500 -3000 0 -3000 0)" --pos "-1500,-2600,260" --at "-400,-600,0" --fov 75
v line_close --eval "$(P -2500 -3000 0 -3000 0)" --pos "250,-420,70" --at "-40,60,0" --fov 60
v goalmouth_turf --eval "$(P -2500 -3000 0 -3000 0)" --pos "-1400,3500,420" --at "0,4900,0" --fov 70
v wall_panel --eval "$(P -2500 -3000 0 -3000 0)" --pos "3480,1150,170" --at "4000,1010,120" --fov 60
v kick_plate --eval "$(P -2500 -3000 0 -3000 0)" --pos "3690,1000,75" --at "3930,930,95" --fov 50
v wall_run --eval "$(P 3350 600 1.5708 -3000 0)" --pos "3330,330,130" --at "3600,1500,120" --fov 100
v wall_ball --eval "$(P -2500 -3000 0 3899 1700 200)" --pos "3150,1200,160" --at "3950,1750,160" --fov 60
v glass_near --eval "$(P 3600 -800 1.5708 3500 -200 700)" --pos "3300,-1100,250" --at "4000,-200,700" --fov 90
v goal_post --eval "$(P -2500 -3000 0 -3000 0)" --pos "500,4300,500" --at "780,5000,620" --fov 40
v goal_side --eval "$(P -2500 -3000 0 -3000 0)" --pos "1900,4300,260" --at "600,5100,300" --fov 60
v goal_30m --eval "$(P -650 3900 0 320 5000)" --pos "-350,2000,130" --at "100,5000,260" --fov 70
v goal_ball_in --eval "$(P -650 3900 0 450 5350 380)" --pos "-1300,3600,420" --at "300,5300,300" --fov 60
v goal_behind --eval "$(P -250 5300 -1.5708 320 4780)" --pos "420,5945,300" --at "150,4200,150" --fov 90
v goal_blue --eval "$(P 650 -3900 3.1416 -320 -5000)" --pos "350,-2000,130" --at "-100,-5000,260" --fov 70
v ceiling --eval "$(P 0 0 0 0 600 1500)" --pos "0,0,300" --at "3500,4200,1900" --fov 75
