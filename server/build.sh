#!/bin/sh
# Run `npm install` in the repo root first; the server shares the app's layout math.
set -e
cd "$(dirname "$0")"
ESBUILD=../node_modules/.bin/esbuild
$ESBUILD src/lambda.ts --bundle --platform=node --format=cjs --target=node24 --external:@aws-sdk/* --outfile=dist/lambda.js
$ESBUILD src/local.ts --bundle --platform=node --format=cjs --outfile=out/local.js
$ESBUILD test/api.test.ts --bundle --platform=node --format=cjs --outfile=out/api.test.js
$ESBUILD free/lambda.ts --bundle --platform=node --format=cjs --target=node24 --outfile=free/dist/lambda.js
$ESBUILD free/local.ts --bundle --platform=node --format=cjs --outfile=out/gate-local.js
$ESBUILD free/gate.test.ts --bundle --platform=node --format=cjs --outfile=out/gate.test.js
node --test out/api.test.js out/gate.test.js
