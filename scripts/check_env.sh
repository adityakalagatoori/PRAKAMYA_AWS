#!/usr/bin/env bash
# Verifies the local tools needed by scripts/deploy.sh.
# Prints install hints for anything missing. Never prints account IDs or secrets.
set -euo pipefail

REGION="ap-southeast-2"
missing=0

echo "Checking local prerequisites..."

# AWS CLI, plus working credentials.
if ! command -v aws >/dev/null 2>&1; then
  echo "  [missing] aws (AWS CLI v2)"
  echo "    Install: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
  echo "    Windows: winget install Amazon.AWSCLI"
  missing=1
else
  echo "  [ok] aws"
  if aws sts get-caller-identity --region "$REGION" >/dev/null 2>&1; then
    echo "  [ok] AWS credentials work (sts get-caller-identity succeeded)"
  else
    echo "  [fail] AWS credentials are missing or invalid"
    echo "    Fix: run 'aws configure' or set AWS_PROFILE to a profile that works."
    echo "    Check with: aws sts get-caller-identity"
    missing=1
  fi
fi

# AWS SAM CLI.
if ! command -v sam >/dev/null 2>&1; then
  echo "  [missing] sam (AWS SAM CLI)"
  echo "    Install: https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html"
  echo "    Windows: winget install Amazon.SAM-CLI"
  missing=1
else
  echo "  [ok] sam"
fi

# Python 3 (used by the backend tests and local checks).
if ! command -v python3 >/dev/null 2>&1; then
  echo "  [missing] python3 (Python 3.12 recommended)"
  echo "    Install: https://www.python.org/downloads/ (tick 'Add to PATH')"
  echo "    Windows: winget install Python.Python.3.12"
  missing=1
else
  echo "  [ok] python3"
fi

# curl (used for the smoke test).
if ! command -v curl >/dev/null 2>&1; then
  echo "  [missing] curl"
  echo "    Windows: curl ships with Windows 10/11; check PATH."
  missing=1
else
  echo "  [ok] curl"
fi

if [ "$missing" -ne 0 ]; then
  echo ""
  echo "One or more prerequisites are missing. Fix the items above and re-run."
  exit 1
fi

echo "All prerequisites are present."
