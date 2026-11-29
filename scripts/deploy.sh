#!/usr/bin/env bash
# Deploys Sarkari Saathi (prototype): Lambda + HTTP API + public S3 website bucket.
# PROTOTYPE WEAKNESS: no CloudFront (account not verified for it), so the site is
# public and served over HTTP. See infra/template.yaml and docs/SECURITY.md.
#
# Region is fixed to ap-southeast-2 (Sydney; the only region the account's organisation policy allows).
# The CSP connect-src allow-list in web/index.html assumes this region.
#
# Required environment variables:
#   BUDGET_EMAIL  email for AWS Budgets alerts. Passed to the stack as a
#                 parameter override. Not stored in any file. The script
#                 refuses to run without it.
#
# Two-pass deploy (needed for CORS):
#   Pass 1 creates the stack without SiteOrigin and reads SiteUrl from the outputs.
#   Pass 2 redeploys with SiteOrigin=<SiteUrl>, so the API allows only the site.
#   Both passes run on every invocation. The second pass is a no-op if nothing changed.
#
# Output: account IDs and stack ARNs are never printed. sam deploy output is
# filtered (arn:aws... and 12-digit numbers are replaced), and this script prints
# only the stack name and the URLs.
set -euo pipefail

STACK_NAME="sarkari-saathi"
REGION="ap-southeast-2"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$ROOT"
# SAM CLI on Windows does not resolve relative --config-file paths reliably, so use absolute paths.
HERE="$(pwd -W 2>/dev/null || pwd)"
TEMPLATE="$HERE/infra/template.yaml"
SAMCONFIG="$HERE/infra/samconfig.toml"

echo "==> [0/10] Checking BUDGET_EMAIL"
if [ -z "${BUDGET_EMAIL:-}" ]; then
  echo "ERROR: BUDGET_EMAIL is not set. It is required for AWS Budgets alerts. Refusing to deploy." >&2
  exit 1
fi
if ! [[ "$BUDGET_EMAIL" =~ ^[^@[:space:]]+@[^@[:space:]]+$ ]]; then
  echo "ERROR: BUDGET_EMAIL is not a valid email address." >&2
  exit 1
fi

echo "==> [1/10] Checking prerequisites (region $REGION)"
bash "$SCRIPT_DIR/check_env.sh"

echo "==> [2/10] Copying scheme data into backend/schemes"
rm -rf backend/schemes
mkdir -p backend/schemes
shopt -s nullglob
scheme_files=(data/schemes/*.json)
shopt -u nullglob
if [ "${#scheme_files[@]}" -eq 0 ]; then
  echo "ERROR: no data/schemes/*.json files found. Refusing to deploy without scheme data." >&2
  exit 1
fi
cp "${scheme_files[@]}" backend/schemes/
echo "    Copied ${#scheme_files[@]} scheme file(s)."

echo "==> [3/10] Building with SAM"
sam build -t "$TEMPLATE" --config-file "$SAMCONFIG"

# Runs sam deploy. Usage: deploy_stack [site_origin]
# With no argument (pass 1), SiteOrigin is not overridden, so CloudFormation keeps
# its current value (the empty default on the first deploy).
# Output is filtered so the stack ARN and account IDs are not printed.
deploy_stack() {
  local deploy_args=(
    --template-file .aws-sam/build/template.yaml
    --config-file "$SAMCONFIG"
    --stack-name "$STACK_NAME"
    --region "$REGION"
    --capabilities CAPABILITY_IAM
    --resolve-s3
    --no-confirm-changeset
    --no-fail-on-empty-changeset
    --parameter-overrides "BudgetEmail=$BUDGET_EMAIL"
  )
  if [ "$#" -ge 1 ]; then
    deploy_args+=("SiteOrigin=$1")
  fi
  sam deploy "${deploy_args[@]}" 2>&1 \
    | sed -E 's#arn:aws[^[:space:]]*#<stack ARN hidden>#g; s#[0-9]{12}#<account ID hidden>#g'
}

echo "==> [4/10] Deploy pass 1: creating or updating stack $STACK_NAME in $REGION"
deploy_stack

echo "==> [5/10] Reading stack outputs"
get_output() {
  aws cloudformation describe-stacks \
    --stack-name "$STACK_NAME" \
    --region "$REGION" \
    --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" \
    --output text
}
API_URL="$(get_output ApiUrl)"
SITE_URL="$(get_output SiteUrl)"
BUCKET="$(get_output BucketName)"
API_URL="${API_URL%/}"
SITE_URL="${SITE_URL%/}"

if [ -z "$API_URL" ] || [ -z "$SITE_URL" ] || [ -z "$BUCKET" ] || [ "$BUCKET" = "None" ]; then
  echo "ERROR: could not read ApiUrl, SiteUrl or BucketName from stack outputs." >&2
  exit 1
fi
case "$API_URL" in
  https://*) ;;
  *) echo "ERROR: ApiUrl is not an https URL." >&2; exit 1 ;;
esac
case "$SITE_URL" in
  # Prototype: S3 website endpoints are HTTP only (see infra/template.yaml).
  http://*|https://*) ;;
  *) echo "ERROR: SiteUrl is not an http(s) URL." >&2; exit 1 ;;
esac

echo "==> [6/10] Deploy pass 2: setting SiteOrigin for CORS"
deploy_stack "$SITE_URL"

echo "==> [7/10] Writing web/config.js"
# Only the API base is written. No secrets go in the site.
printf 'window.API_BASE = "%s";\n' "$API_URL" > web/config.js

echo "==> [8/10] Uploading web/ to S3 bucket"
aws s3 sync web/ "s3://$BUCKET/" --delete --region "$REGION"
# config.js must never be served stale from the browser or CloudFront.
aws s3 cp web/config.js "s3://$BUCKET/config.js" \
  --cache-control "no-store" --content-type "application/javascript" \
  --region "$REGION"

echo "==> [9/10] Cache: no CDN in this prototype (S3 website hosting, no CloudFront)"
echo "    Nothing to invalidate. config.js is uploaded with no-store."

echo "==> [10/10] Smoke test: GET API /health"
ok=0
for attempt in 1 2 3; do
  body="$(curl -fsS --max-time 15 "$API_URL/health" || true)"
  if printf '%s' "$body" | grep -Eq '"ok"[[:space:]]*:[[:space:]]*true'; then
    ok=1
    break
  fi
  echo "    Attempt $attempt failed, retrying in 5s..."
  sleep 5
done
if [ "$ok" -ne 1 ]; then
  echo "ERROR: health check did not return \"ok\": true." >&2
  exit 1
fi
echo "    Health check passed."

echo "Done."
echo "Stack: $STACK_NAME"
echo "API URL: $API_URL"
echo "Site URL: $SITE_URL"
