#!/bin/sh
# Converts the people in people.txt (12 with varied builds and faces, 4 with added body fat, 4 with other eyes) in 3 versions and checks them with check.mjs.
# Usage: sh check/people.sh <body_gen.bin> <work folder> [light standard original]
set -e
cd "$(dirname "$0")/.."
data=$1 out=$2; shift 2
[ $# -gt 0 ] || set -- light standard original
cargo build --release -q --example convert
mkdir -p "$out"
one() {
    if ./target/release/examples/convert "$1" "$2/$3" triangles="$4" tables=yes $5 > "$2/$3.log" 2>&1 &&
        node --max-old-space-size=4096 check/check.mjs "$2/$3" >> "$2/$3.log" 2>&1; then echo "PASS $3"; else echo "FAIL $3"; fi
    rm -rf "$2/$3.glb" "$2/$3.vrm" "$2/$3.tables" "$2/$3-skin"
}
for size; do while read -r who items; do echo "$who-$size|$size|$items"; done < check/people.txt; done > "$out/list"
n=0; : > "$out/result"
while IFS='|' read -r name size items; do
    one "$data" "$out" "$name" "$size" "$items" >> "$out/result" &
    n=$((n + 1)); [ $((n % 3)) -ne 0 ] || wait
done < "$out/list"
wait
cat "$out/result"
# A person who crashed and has no result line also fails
[ "$(grep -c "^PASS " "$out/result")" -eq "$(grep -c . "$out/list")" ]
echo "all passed"
