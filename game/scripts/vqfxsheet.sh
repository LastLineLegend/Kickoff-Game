#!/usr/bin/env bash
# Sheets from the stills of scripts/vqfx.sh.
#   bash scripts/vqfxsheet.sh review vqa|vqb   -> shots/vq/effects/raw/<prefix>_{1..4}.png, every still of one run
#   bash scripts/vqfxsheet.sh pairs            -> shots/vq/effects/<effect>.png, before (top row) over after (bottom row)
cd "$(dirname "$0")/.."
S=shots/vq/effects
C="@320,240,640,360"   # the car, playing camera
H="@320,200,640,360"
mkdir -p $S/raw
if [ "$1" = "review" ]; then
  f=shots/fx/$2
  python scripts/fxsheet.py $S/raw/$2_1.png 4 480 "boost 8=${f}_boost_0008.png$C" "boost 40=${f}_boost_0040.png$C" "boost 150=${f}_boost_0150.png$C" "side=${f}_boostside_0120.png" "orange=${f}_orange_0150.png$C" "orange side=${f}_orangeside_0120.png" "far=${f}_boostfar_0150.png" "shade=${f}_boostshade_0150.png$C" "sonic 236=${f}_sonic_0236.png$C" "sonic 250=${f}_sonic_0250.png$C" "sonic 330=${f}_sonic_0330.png$C" "sonic far=${f}_sonicfar_0330.png"
  python scripts/fxsheet.py $S/raw/$2_2.png 4 480 "slide 250=${f}_slide_0250.png" "slide 275=${f}_slide_0275.png" "slide 300=${f}_slide_0300.png" "slide chase=${f}_slidechase_0275.png$H" "jump 250=${f}_jump_0250.png$H" "jump 262=${f}_jump_0262.png$H" "dbl 294=${f}_jump_0294.png$H" "dbl 304=${f}_jump_0304.png$H" "dodge 294=${f}_dodge_0294.png$H" "dodge 304=${f}_dodge_0304.png$H" "land 132=${f}_land_0132.png" "land 140=${f}_land_0140.png" "land 160=${f}_land_0160.png" "land chase=${f}_landchase_0140.png$H" "scrape 62=${f}_scrape_0062.png" "scrape 80=${f}_scrape_0080.png"
  python scripts/fxsheet.py $S/raw/$2_3.png 4 480 "hit 208=${f}_ballhit_0208.png$H" "hit 212=${f}_ballhit_0212.png$H" "hit 220=${f}_ballhit_0220.png$H" "hit 240=${f}_ballhit_0240.png@240,60,800,450" "bounce 48=${f}_bounce_0048.png" "bounce 54=${f}_bounce_0054.png" "bounce 70=${f}_bounce_0070.png" "bwall 36=${f}_bwall_0036.png" "bwall 42=${f}_bwall_0042.png" "bwall 56=${f}_bwall_0056.png" "carwall 42=${f}_carwall_0042.png" "carwall 48=${f}_carwall_0048.png" "carwall 60=${f}_carwall_0060.png" "bump 86=${f}_bump_0086.png$H" "bump 90=${f}_bump_0090.png$H" "bump 100=${f}_bump_0100.png$H"
  python scripts/fxsheet.py $S/raw/$2_4.png 4 480 "demo 226=${f}_demo_0226.png" "demo 232=${f}_demo_0232.png" "demo 244=${f}_demo_0244.png" "demo 290=${f}_demo_0290.png" "demochase 232=${f}_demochase_0232.png" "demochase 250=${f}_demochase_0250.png" "goal 30=${f}_goal_0030.png" "goal 40=${f}_goal_0040.png" "goal 90=${f}_goal_0090.png" "goal 150=${f}_goal_0150.png" "goal 260=${f}_goal_0260.png" "goalmid 44=${f}_goalmid_0044.png" "goalmid 110=${f}_goalmid_0110.png" "goalmid 220=${f}_goalmid_0220.png" "orange 44=${f}_goalorange_0044.png" "orange 110=${f}_goalorange_0110.png" "far 44=${f}_goalfar_0044.png" "far 110=${f}_goalfar_0110.png" "trail 20=${f}_trail_0020.png" "trail 50=${f}_trail_0050.png"
  exit 0
fi
# pairs: each sheet is one effect, the before copy on the top row and the live game on the bottom row
pair() { # name cols width "label=file-suffix[@crop]" ...
  local name="$1" cols="$2" w="$3"; shift 3
  local args=()
  for which in vqb vqa; do
    for it in "$@"; do
      local label="${it%%=*}" rest="${it#*=}"
      args+=("$([ $which = vqb ] && echo BEFORE || echo AFTER) $label=shots/fx/${which}_$rest")
    done
  done
  python scripts/fxsheet.py "$S/$name.png" "$cols" "$w" "${args[@]}"
}
pair boost 4 480 "ignition=boost_0008.png$C" "0.3 s=boost_0040.png$C" "steady=boost_0150.png$C" "close=boostside_0120.png"
pair boost_orange_far_shade 4 480 "orange=orange_0150.png$C" "orange close=orangeside_0120.png" "from 30 m=boostfar_0150.png" "roof shadow=boostshade_0150.png$C"
pair supersonic 4 480 "reached=sonic_0236.png$C" "0.1 s on=sonic_0250.png$C" "steady=sonic_0330.png$C" "from 25 m=sonicfar_0330.png"
pair slide 4 480 "0.4 s=slide_0250.png" "0.6 s=slide_0275.png" "0.8 s=slide_0300.png" "playing camera=slidechase_0275.png$H"
pair jump_dodge 6 320 "jump=jump_0250.png$H" "jump +0.1 s=jump_0262.png$H" "double=jump_0294.png$H" "double +0.1 s=jump_0304.png$H" "dodge=dodge_0294.png$H" "dodge +0.1 s=dodge_0304.png$H"
pair landing 4 480 "touch=land_0132.png" "+0.07 s=land_0140.png" "+0.25 s=land_0160.png" "playing camera=landchase_0140.png$H"
pair ball_hit 4 480 "hit=ballhit_0208.png$H" "+0.03 s=ballhit_0212.png$H" "+0.1 s=ballhit_0220.png$H" "+0.27 s=ballhit_0240.png@240,60,800,450"
pair ball_floor_wall 6 320 "floor=bounce_0048.png" "floor +0.05 s=bounce_0054.png" "floor +0.2 s=bounce_0070.png" "wall=bwall_0036.png" "wall +0.05 s=bwall_0042.png" "wall +0.17 s=bwall_0056.png"
pair car_wall_scrape_bump 4 480 "car on wall=carwall_0042.png" "car on wall +0.05 s=carwall_0048.png" "scrape along wall=scrape_0062.png" "bump=bump_0090.png$H"
pair demolition 6 320 "hit=demo_0226.png" "+0.05 s=demo_0232.png" "+0.15 s=demo_0244.png" "+0.5 s=demo_0290.png" "playing camera=demochase_0232.png" "playing camera +0.15 s=demochase_0250.png"
pair goal 5 384 "0.07 s=goal_0030.png" "0.15 s=goal_0040.png" "0.55 s=goal_0090.png" "1.05 s=goal_0150.png" "2 s=goal_0260.png"
pair goal_distance 5 384 "midfield 0.2 s=goalmid_0044.png" "midfield 0.7 s=goalmid_0110.png" "midfield 1.6 s=goalmid_0220.png" "far end 0.2 s=goalfar_0044.png" "far end 0.7 s=goalfar_0110.png"
pair goal_orange_trail 4 480 "orange 0.2 s=goalorange_0044.png" "orange 0.7 s=goalorange_0110.png" "ball trail=trail_0020.png" "ball trail later=trail_0050.png"
pair goal_in_match 4 480 "0.4 s=goalmatch_0060.png" "0.9 s=goalmatch_0120.png" "1.5 s=goalmatch_0190.png" "1.8 s=goalmatch_0230.png"
pair dust_in_shadow 1 800 "hard landing under the roof=landshade_0140.png"
