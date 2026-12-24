#!/bin/bash
# The pad stills, one state and a few views at a time, retried when another helper's save reloads the page:
#   bash scripts/padset.sh shots/vq2/pads/after "ready taken dead charge:0.5" ["&nobloom"]
dir=$1
states=${2:-"ready taken dead charge:0.5"}
query=${3:-}
groups="ref07_small,ref08_small_car,ref09_big,ref10_big_car big_close,small_close,top_big,top_small big_5m,big_20m,small_5m,small_20m small_30m,shade_big_5m,chase_side,high"
for s in $states; do
  for g in $groups; do
    for try in 1 2 3 4 5; do
      node scripts/padshots.mjs --dir "$dir" --states "$s" --only "$g" --query "$query" > /tmp/padset.log 2>&1 && break
      echo "retry $s $g ($try)"
    done
  done
done
