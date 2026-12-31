#!/bin/sh
# Puts the free app behind a passcode in whichever AWS account your CLI is signed in to.
# Usage: ALERT_EMAIL=you@example.com sh server/free/deploy.sh
set -eu
cd "$(dirname "$0")/../.."
STACK=${STACK:-condo-configure-free}
: "${ALERT_EMAIL:?Set ALERT_EMAIL for the billing alert}"
# The secret path and signing key stay in this ignored file, so a redeploy keeps the same link.
STATE=server/free/.deploy.env
[ -f "$STATE" ] || (umask 077; node -e 'const c=require("crypto");console.log(`APP_PATH=/free-${c.randomBytes(8).toString("hex")}\nSESSION_SECRET=${c.randomBytes(32).toString("hex")}`)' > "$STATE")
. "./$STATE"

printf 'New passcode (10+ characters, not shown): '
stty -echo; read -r PASSCODE; stty echo; echo
[ ${#PASSCODE} -ge 10 ] || { echo 'Too short.'; exit 1; }
HASH=$(printf %s "$PASSCODE" | node -e 'const c=require("crypto"),p=require("fs").readFileSync(0,"utf8"),s=c.randomBytes(16).toString("hex");process.stdout.write(`scrypt$${s}$${c.scryptSync(p,s,32).toString("hex")}`)')

npm run build
sh server/build.sh
rm -rf server/free/dist/site && cp -R dist server/free/dist/site
(cd server/free && sam deploy --template-file template.yaml --stack-name "$STACK" --resolve-s3 --capabilities CAPABILITY_IAM \
  --parameter-overrides AppPath="$APP_PATH" PasscodeHash="$HASH" SessionSecret="$SESSION_SECRET" AlertEmail="$ALERT_EMAIL")
ORIGIN=$(aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='Origin'].OutputValue" --output text)
echo "Free app: $ORIGIN$APP_PATH/"
