#!/usr/bin/env bash
# Builds shots/fx/contact.png: one labelled tile per effect, with before/after pairs for the pads and the
# ball marker. Every still is a headless 1280x720 capture; some tiles are crops of it.
# Usage: bash scripts/fxcontact.sh [shoot|sheet]   (default: both)
cd "$(dirname "$0")/.."
Q="&noui"
ADD="const g=window.__game; const c=g.world.addCar(1); g.visuals.push(g.makeVisual(c));"
GOAL0="const g=window.__game; g.world.ball.pos={x:6,y:96,z:5}; g.world.ball.vel={x:0,y:40,z:0};"
GOAL1="const g=window.__game; g.world.ball.pos={x:6,y:-96,z:5}; g.world.ball.vel={x:0,y:-40,z:0};"
PADCAR="const g=window.__game; g.player.body.pos={x:70,y:-50,z:0.34}; g.player.body.setRotation({x:0,y:0,z:0.7071,w:0.7071}); g.player.unlimitedBoost=false; g.player.boost=0;"
JUMP="t<240?{throttle:1}:t<246?{throttle:1,jump:true}:t<286?{throttle:1}:t<290?{throttle:1,jump:true}:{throttle:1}"
DODGE="t<240?{throttle:1}:t<246?{throttle:1,jump:true}:t<286?{throttle:1}:t<290?{throttle:1,jump:true,pitch:-1}:{throttle:1}"
shot() { node scripts/fxshot.mjs "$@" | tail -1 | cut -c1-60; }

if [ "$1" != "sheet" ]; then
  shot --name c_boost --at 6,120 --query "$Q" --script "{throttle:1,boost:true}"
  shot --name c_side --at 120 --side "2.6,0.5,-0.6" --fov 30 --query "$Q" --script "{throttle:1,boost:true}"
  shot --name c_orange --at 120 --side "2.6,0.5,-0.6" --fov 30 --query "$Q" --eval "window.__game.player.team=1" --script "{throttle:1,boost:true}"
  shot --name c_jump --at 250,296 --query "$Q" --script "$JUMP"
  shot --name c_dodge --at 296 --query "$Q" --script "$DODGE"
  shot --name c_sonic --at 200,300 --query "$Q" --script "{throttle:1,boost:true}"
  shot --name c_slide --at 270 --side "3,1.2,-2.5" --fov 45 --query "$Q" --script "t<200?{throttle:1,boost:true}:{throttle:1,steer:1,handbrake:true}"
  shot --name c_land --at 134 --side "2.4,0.9,-1.6" --fov 45 --query "$Q" --eval "window.__game.player.body.pos.z=8"
  shot --name c_ball --at 212,240 --query "$Q" --script "{throttle:1,boost:true,ballCam:true}" --eval "const g=window.__game; g.world.ball.pos={x:0,y:-40,z:1.87};"
  shot --name c_bounce --at 54 --query "$Q" --fixed "5,2.2,-42,0,1,-35" --fov 55 --eval "const g=window.__game; g.world.ball.pos={x:0,y:-70,z:16}; g.world.ball.vel={x:0,y:0,z:-45};"
  shot --name c_bwall --at 40 --query "$Q" --fixed "30,5,-12,39.9,6,-20" --fov 50 --eval "const g=window.__game; g.world.ball.pos={x:66,y:-40,z:12}; g.world.ball.vel={x:60,y:0,z:0};"
  shot --name c_bump --at 88 --query "$Q" --script "{throttle:1,boost:true}" --eval "$ADD c.place(0,-3900,17,Math.PI/2);"
  shot --name c_wall --at 48 --query "$Q" --fixed "36,6.2,-13.5,39.8,6,-16" --fov 50 --eval "const g=window.__game; g.player.body.pos={x:70,y:-40,z:12}; g.player.body.vel={x:30,y:24,z:2};"
  shot --name c_demo --at 230,244 --query "$Q" --script "{throttle:1,boost:true}" --eval "$ADD c.place(0,-1700,17,Math.PI/2); g.world.ball.pos={x:60,y:0,z:1.87};" --fixed "5,2,-22,0,0.8,-17" --fov 55
  shot --name c_respawn --at 66 --query "$Q" --eval "$ADD c.place(0,-1700,17,Math.PI/2); c.demolish(0.5);" --fixed "-22.5,1.5,41.5,-26.25,0.4,45" --fov 50
  shot --name c_goal --at 36,90,130 --eval "$GOAL0" --fixed "14,3.5,26,2,4,50" --fov 60 --query "$Q"
  shot --name c_goalmid --at 90 --eval "$GOAL0" --fixed "-10,2.2,-2,0,7,50" --fov 62 --query "$Q"
  shot --name c_goal1 --at 56,110 --eval "$GOAL1" --fixed "14,3.5,-26,2,4,-50" --fov 60 --query "$Q"
  for q in "" "&nofx"; do
    n=$([ -z "$q" ] && echo after || echo before)
    shot --name c_padbig_$n --at 60 --fixed "31.5,1.3,3.6,35,0.45,0" --fov 40 --query "$Q$q"
    shot --name c_padsmall_$n --at 60 --fixed "8.2,0.9,2.2,10,0.1,0" --fov 40 --query "$Q$q"
    shot --name c_marker_$n --at 30 --query "$Q$q" --eval "const g=window.__game; g.world.ball.pos={x:4,y:-74,z:10};"
    shot --name c_markerwall_$n --at 30 --query "$Q$q" --fixed "30,5,-30,39,0.5,-30" --fov 50 --eval "const g=window.__game; g.world.ball.pos={x:75.5,y:-60,z:9};"
  done
  shot --name c_markerfar --at 30 --query "$Q" --eval "const g=window.__game; g.world.ball.pos={x:10,y:20,z:16};"
  shot --name c_padpick --at 290,560 --query "$Q" --fixed "31.5,1.3,3.6,35,0.45,0" --fov 40 --eval "$PADCAR" --script "t<400?{throttle:1}:{}"
fi

C="@340,230,600,338"
Z="@300,110,700,394"
python scripts/fxsheet.py shots/fx/contact.png 6 512 \
  "1 Boost (playing camera)=shots/fx/c_boost_0120.png$C" "1 Boost, team blue=shots/fx/c_side_0120.png@440,150,840,472" "1 Boost, team orange=shots/fx/c_orange_0120.png@440,150,840,472" "1 Ignition=shots/fx/c_boost_0006.png$C" "2 Supersonic reached=shots/fx/c_sonic_0200.png$C" \
  "2 Supersonic ribbons and streaks=shots/fx/c_sonic_0300.png$C" "3 Powerslide=shots/fx/c_slide_0270.png" "3 Hard landing=shots/fx/c_land_0134.png" "4 Jump=shots/fx/c_jump_0250.png$C" "4 Double jump=shots/fx/c_jump_0296.png$C" \
  "4 Dodge=shots/fx/c_dodge_0296.png$C" "5 Ball hit=shots/fx/c_ball_0212.png$C" "5 Ball glow and trail=shots/fx/c_ball_0240.png@240,60,800,450" "5 Ball bounce=shots/fx/c_bounce_0054.png@240,200,800,450" "5 Ball bounce on a wall=shots/fx/c_bwall_0040.png@100,300,800,450" "6 Marker BEFORE=shots/fx/c_marker_before_0030.png@240,60,800,450" \
  "6 Marker AFTER=shots/fx/c_marker_after_0030.png@240,60,800,450" "6 Marker at the wall BEFORE=shots/fx/c_markerwall_before_0030.png" "6 Marker at the wall AFTER=shots/fx/c_markerwall_after_0030.png" "6 Marker from 58 m=shots/fx/c_markerfar_0030.png@490,230,300,169" "7 Big pad BEFORE=shots/fx/c_padbig_before_0060.png$Z" \
  "7 Big pad AFTER=shots/fx/c_padbig_after_0060.png$Z" "7 Small pad BEFORE=shots/fx/c_padsmall_before_0060.png$Z" "7 Small pad AFTER=shots/fx/c_padsmall_after_0060.png$Z" "7 Pick-up=shots/fx/c_padpick_0290.png$Z" "7 Recharging=shots/fx/c_padpick_0560.png$Z" \
  "8 Goal, blue, 0.3 s=shots/fx/c_goal_0036.png" "8 Goal, blue, 0.75 s=shots/fx/c_goal_0090.png" "8 Goal, blue, 1.1 s=shots/fx/c_goal_0130.png" "8 Goal from midfield=shots/fx/c_goalmid_0090.png" "8 Goal, orange, 0.45 s=shots/fx/c_goal1_0056.png" \
  "8 Goal, orange, 0.9 s=shots/fx/c_goal1_0110.png" "9 Demolition=shots/fx/c_demo_0230.png$Z" "9 Demolition, later=shots/fx/c_demo_0244.png$Z" "9 Respawn=shots/fx/c_respawn_0066.png$Z" "10 Bump=shots/fx/c_bump_0088.png$C" \
  "10 Wall hit=shots/fx/c_wall_0048.png@200,100,880,496"
