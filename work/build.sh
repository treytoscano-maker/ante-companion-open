#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p dist evidence
node work/build.cjs
node work/demo.cjs
bash native.sh
