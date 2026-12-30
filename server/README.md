# Condo Configure accounts

Cognito sign-in, DynamoDB for job layouts, S3 for photos and floor plans, one Lambda behind an HTTP API.
Nothing here has been deployed.

Test (no AWS needed): run `npm install` in the repo root, then in this folder `SAMPLE=path/to/backup.json sh build.sh`.

Deploy, once the account is confirmed: `sh build.sh && sam deploy --guided --capabilities CAPABILITY_IAM`
(it asks for AlertEmail). Then build the app with VITE_API_URL, VITE_COGNITO_CLIENT_ID and VITE_AWS_REGION set from the ApiUrl, WebClientId and Region outputs.

Mark a shop paid: add a DynamoDB item pk `USER#<cognito sub>`, sk `PROFILE`, plan `paid`.

Not done: billing, per-user storage quota, cleanup of old large-job files and unused photos, SES for email above Cognito's small daily default.
