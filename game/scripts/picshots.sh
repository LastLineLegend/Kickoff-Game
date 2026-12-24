#!/bin/bash
# The picture helper's stills: the vqref cameras, any subset, into any folder, with any query.
#   bash scripts/picshots.sh <out dir> "<cams, e.g. 01 03 05>" ["&extra=query"]
# Prefix GAME_URL=http://127.0.0.1:5581/ for the untouched "before" copy.
out=${1:-shots/vq2/picture/now}
cams=${2:-"01 03 05"}
Q="&noui&nobot${3:-}"
mkdir -p "$out"
# (a still that comes out blank, as happens now and then while other work is hot-reloading, is taken again)
v() {
  for try in 1 2 3; do
    node scripts/view.mjs --width 1600 --height 900 --query "$Q" --steps 4 "$@"
    [ "$(stat -c %s "$2" 2>/dev/null || echo 0)" -gt 60000 ] && return
    echo "blank still, again: $2"; sleep 4
  done
}
P() { echo "const g=window.__game; g.world.ball.pos={x:$4/50,y:$5/50,z:93/50}; g.world.ball.vel={x:0,y:0,z:0}; g.world.ball.angVel={x:0,y:0,z:0}; g.player.place($1,$2,17,$3);"; }
for c in $cams; do
  case $c in
    01) v --out "$out/01_chase_sideline.png" --eval "$(P 2600 -1500 1.5708 0 0)" --pos "2600,-1770,117" --at "2600,-1500,95" --fov 110 ;;
    02) v --out "$out/02_wall_bigpad.png" --eval "$(P 0 -3000 1.5708 0 0)" --pos "2300,-150,60" --at "3584,0,160" --fov 75 ;;
    03) v --out "$out/03_high_pitch.png" --eval "$(P 0 -3000 1.5708 0 0)" --pos "3900,-1500,900" --at "0,600,0" --fov 100 ;;
    04) v --out "$out/04_chase_wall.png" --eval "$(P 2000 0 0 0 0)" --pos "1730,0,117" --at "2000,0,95" --fov 110 ;;
    05) v --out "$out/05_goal_front.png" --eval "$(P 300 3600 1.5708 -2500 0)" --pos "300,3330,117" --at "300,3600,95" --fov 110 ;;
    06) v --out "$out/06_stadium_wide.png" --eval "$(P 0 -3000 1.5708 3000 1500)" --pos "-3300,3600,250" --at "3000,-600,700" --fov 100 ;;
    07) v --out "$out/07_smallpad.png" --eval "$(P 0 -3000 1.5708 0 0)" --pos "-220,-1280,90" --at "0,-1024,10" --fov 50 ;;
    09) v --out "$out/09_bigpad.png" --eval "$(P 0 -3000 1.5708 0 0)" --pos "3250,-330,110" --at "3584,0,40" --fov 50 ;;
    # extra views for light: straight down on the whole pitch (roof hidden), and a car close up for contact shade
    top) v --out "$out/top.png" --eval "$(P 0 -3000 1.5708 0 0) g.bundle.stadium.then(s=>{if(s)s.visible=false}); for(const n of ['pitch-ceiling','pitch-cove','pitch-glass','pitch-net']){const o=g.bundle.scene.getObjectByName(n); if(o)o.visible=false}" --pos "0,0,7000" --at "0,1,0" --fov 75 ;;
    car2) v --out "$out/car2.png" --eval "$(P 1500 -800 0.6 1900 -500)" --pos "2150,-1250,150" --at "1650,-700,40" --fov 55 ;;
    wall) v --out "$out/wall.png" --eval "$(P 3700 -800 1.5708 3500 2000)" --pos "3300,-1500,130" --at "3900,-200,60" --fov 70 ;;
    chase) v --out "$out/chase.png" --eval "$(P 2000 0 0 0 0)" --pos "1830,0,105" --at "2000,0,45" --fov 60 ;;
    chaseo) v --out "$out/chase_orange.png" --eval "$(P 2000 0 0 0 0) g.player.team=1; g.rebuildVisuals();" --pos "1830,0,105" --at "2000,0,45" --fov 60 ;;
    goalin) v --out "$out/goalin.png" --eval "$(P 300 3600 1.5708 -2500 0)" --pos "500,4300,160" --at "-200,5300,120" --fov 80 ;;
    shadow) v --out "$out/shadow.png" --eval "$(P 2000 0 3.1416 1700 300)" --pos "2260,80,120" --at "2000,0,25" --fov 50 ;;
    shadeside) v --out "$out/shadeside.png" --eval "$(P -2600 0 3.1416 -2900 300)" --pos "-2340,80,120" --at "-2600,0,25" --fov 50 ;;
    car) v --out "$out/car.png" --eval "$(P 1500 -800 0.6 1900 -500)" --pos "1150,-1100,120" --at "1600,-720,40" --fov 55 ;;
  esac
done
