#!/usr/bin/env bash
# Publish web/ to AWS Amplify Hosting (manual deployment, no git connection).
# Run scripts/deploy.sh first: it writes the API address into web/config.js.
set -euo pipefail
cd "$(dirname "$0")/.."
REGION="ap-southeast-2"
NAME="sarkari-saathi"
BRANCH="${BRANCH:-main}"
export AWS_PAGER=""

grep -q "execute-api" web/config.js || { echo "web/config.js has no API address. Run scripts/deploy.sh first."; exit 1; }

aws_() { aws --region "$REGION" "$@" | tr -d '\r'; }

APP_ID="$(aws_ amplify list-apps --query "apps[?name=='$NAME'].appId | [0]" --output text)"
if [ "$APP_ID" = "None" ] || [ -z "$APP_ID" ]; then
  APP_ID="$(aws_ amplify create-app --name "$NAME" --query app.appId --output text)"
  echo "Created Amplify app."
fi
if ! aws_ amplify get-branch --app-id "$APP_ID" --branch-name "$BRANCH" >/dev/null 2>&1; then
  aws_ amplify create-branch --app-id "$APP_ID" --branch-name "$BRANCH" >/dev/null
fi

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
python - "$(command -v cygpath >/dev/null && cygpath -w "$TMP/site.zip" || echo "$TMP/site.zip")" <<'PY'
import pathlib, sys, zipfile
root = pathlib.Path("web")
with zipfile.ZipFile(sys.argv[1], "w", zipfile.ZIP_DEFLATED) as archive:
    for path in sorted(root.rglob("*")):
        if path.is_file():
            archive.write(path, path.relative_to(root).as_posix())
PY

read -r JOB_ID UPLOAD_URL < <(aws_ amplify create-deployment --app-id "$APP_ID" --branch-name "$BRANCH" \
  --query "[jobId, zipUploadUrl]" --output text)
curl --fail --silent --show-error -X PUT -T "$TMP/site.zip" "$UPLOAD_URL" >/dev/null
aws_ amplify start-deployment --app-id "$APP_ID" --branch-name "$BRANCH" --job-id "$JOB_ID" >/dev/null

for _ in $(seq 1 60); do
  STATUS="$(aws_ amplify get-job --app-id "$APP_ID" --branch-name "$BRANCH" --job-id "$JOB_ID" --query job.summary.status --output text)"
  case "$STATUS" in
    SUCCEED) echo "Amplify URL: https://$BRANCH.$APP_ID.amplifyapp.com"; exit 0 ;;
    FAILED|CANCELLED) echo "Amplify deployment $STATUS"; exit 1 ;;
  esac
  sleep 5
done
echo "Amplify deployment still running"; exit 1
