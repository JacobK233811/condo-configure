# Condo Configure accounts

Pro: Cognito sign-in, DynamoDB for each account's workspace, S3 for photos under the account prefix, one Lambda behind an HTTP API.
Nothing here has been deployed.

Test (no AWS needed): run `npm install` in the repo root, then in this folder `SAMPLE=path/to/backup.json sh build.sh`.

## Two apps from one codebase

### Free: passcode gated
The same local-first app, served only after one shared passcode (`free/gate.ts`). No account, and no user data reaches the server.
It lives at a secret path you choose at deploy time. The path, the passcode and its hash are never committed.

`ALERT_EMAIL=you@example.com sh server/free/deploy.sh` asks for the passcode and prints the link. Run it again to change the passcode, which signs everyone out.
To try it locally: `node server/out/gate-local.js` after `sh server/build.sh` and `npm run build`.

### Pro: accounts
Opens on a sign-in, on S3 and CloudFront (`template.yaml`): `ALERT_EMAIL=you@example.com sh server/deploy-pro.sh`.
To try it without AWS: `node server/out/local.js serve`, then
`VITE_EDITION=pro VITE_API_URL=http://localhost:4600 VITE_COGNITO_CLIENT_ID=dev VITE_COGNITO_URL=http://localhost:4600/cognito npm run dev`.

Both scripts need the AWS and SAM CLIs signed in to the right account.

## Cutover

Nothing changes for the public address until the last step.

1. `sh server/free/deploy.sh`, then `sh server/deploy-pro.sh`. Check both.
2. Back up anything saved at the old address (menu, Back up everything) and restore it into a Pro project or the free app.
3. Merge to main, then set the repository variable `PRO_URL` (Settings, Secrets and variables, Actions, Variables) and re-run the deploy workflow.

Browser storage belongs to one address, so saved work does not follow to a new one by itself.

New accounts can save by default. To approve them one by one, deploy with `DefaultPlan=free`, then add a DynamoDB item pk `USER#<cognito sub>`, sk `PROFILE`, plan `paid`.

Not done: billing, per-user storage quota, cleanup of old large-job files and unused photos, SES for email above Cognito's small daily default.
