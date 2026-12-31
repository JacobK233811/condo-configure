#!/bin/sh
# Creates or updates Pro in whichever AWS account your CLI is signed in to.
# Usage: ALERT_EMAIL=you@example.com sh server/deploy-pro.sh
set -eu
cd "$(dirname "$0")"
STACK=${STACK:-condo-configure-pro}
: "${ALERT_EMAIL:?Set ALERT_EMAIL for the billing alert}"
sh build.sh
# If the free app is deployed (server/free/deploy.sh), serve it at its secret path on this address too.
FREE=''
if [ -f free/.deploy.env ]; then
  . ./free/.deploy.env
  FREE_HOST=$(aws cloudformation describe-stacks --stack-name "${FREE_STACK:-condo-configure-free}" --query "Stacks[0].Outputs[?OutputKey=='Origin'].OutputValue" --output text | sed 's#https://##')
  FREE="FreeAppPath=$APP_PATH FreeAppDomain=$FREE_HOST"
fi
sam deploy --stack-name "$STACK" --resolve-s3 --capabilities CAPABILITY_IAM --parameter-overrides AlertEmail="$ALERT_EMAIL" $FREE
out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
cd ..
VITE_API_URL=$(out ApiUrl) VITE_COGNITO_CLIENT_ID=$(out WebClientId) VITE_AWS_REGION=$(out Region) npm run build:pro
aws s3 sync dist-pro "s3://$(out SiteBucket)" --delete
aws cloudfront create-invalidation --distribution-id "$(out DistributionId)" --paths '/*' >/dev/null
echo "Pro is at $(out SiteUrl)"
