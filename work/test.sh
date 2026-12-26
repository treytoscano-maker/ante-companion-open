#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
mkdir -p evidence dist
node adapters/chatgpt/package.cjs
node --test tests/assembly.cjs tests/buttonfit.cjs tests/word-repairs.cjs tests/small.cjs tests/rowparts.cjs tests/symbols.cjs tests/wordgap.cjs tests/foreground.cjs tests/room.cjs tests/designcheck.cjs tests/engine.cjs tests/host/*.test.cjs
python3 -B -m unittest discover -s tests -p 'test_*.py'
node work/build.cjs
node work/demo.cjs
node tests/precision.cjs faint paste
node tests/direct.cjs
node tests/backdrop.cjs
node tests/registration.cjs
node tests/corner-choice.cjs
node tests/small-select.cjs
node tests/layerstyle.cjs
node tests/typelayout.cjs
node tests/edit-snapshot.cjs
node tests/manual-host.cjs
node tests/baseline.cjs
node tests/word-space.cjs
node tests/clearance.cjs
node tests/selection-sequence.cjs
node tests/first-pick.cjs
node tests/cropped-controls.cjs
node tests/card-drag.cjs
node tests/layout-groups.cjs
node tests/paired-layout.cjs
node tests/mass-selection.cjs
node tests/group-bounds.cjs
node tests/group-history.cjs
node tests/button-grips.cjs
node tests/trials.cjs
node tests/ante.cjs
node tests/heading-check.cjs
node tests/toolbar-width.cjs
if [ -n "${PHOTO_EXAMPLES:-}" ]; then node tests/photopick.cjs; fi
node work/inline.cjs
for t in exercise deep photo; do node work/check.cjs "$t.cjs"; done
