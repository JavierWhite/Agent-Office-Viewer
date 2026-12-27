#!/bin/bash
# Supply an official local Node archive and a fresh output path outside the checkout.
set -euo pipefail
cd -- "$(dirname -- "$0")/../.."
[[ $# == 2 && $1 == /* && $2 == /* && ! -e $2 && ! -L $2 && $(realpath -m "$2") != "$PWD"/* ]] || exit 1
archive=$1
output=$2
expected=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17
[[ $(sha256sum < "$archive") == "$expected  -" ]] || { echo 'Node.js archive mismatch' >&2; exit 1; }
version=$(node -p "require('./package.json').version")
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || exit 1
node scripts/audit.mjs
node scripts/audit.mjs --build
mkdir "$output"
stage="$output/Agent-Office"
mkdir "$stage"
node scripts/package-files.mjs "$stage" ubuntu
mkdir "$stage/runtime"
base=node-v24.24.0-linux-x64
tar -xJOf "$archive" "$base/bin/node" > "$stage/runtime/node"
tar -xJOf "$archive" "$base/LICENSE" > "$stage/runtime/LICENSE"
chmod +x "$stage/runtime/node" "$stage/Agent-Office.sh"
cd "$output"
name="Agent-Office-$version-ubuntu-x64.tar.gz"
# Assign modes explicitly so Windows-mounted WSL directories cannot mark data executable.
tar --sort=name --owner=0 --group=0 --numeric-owner --mode=755 -cf package.tar Agent-Office/Agent-Office.sh Agent-Office/runtime/node
tar --sort=name --owner=0 --group=0 --numeric-owner --mode=644 --exclude='Agent-Office/Agent-Office.sh' --exclude='Agent-Office/runtime/node' -rf package.tar --no-recursion --null -T <(find Agent-Office -type f -print0 | sort -z)
gzip -n package.tar
mv -n package.tar.gz "$name"
sha256sum "$name" > SHA256SUMS.txt
cat SHA256SUMS.txt
