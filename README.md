# Sarkari Saathi

Sarkari Saathi is a Hindi-first web app in 8 languages that helps low-income households in India find government schemes they may qualify for. For each scheme it shows:

- whether the household is likely eligible, should check documents, or is not eligible;
- which documents are still missing, and where to get them;
- the income "cliff" for schemes with an income ceiling: the income at which the scheme stops applying, and how much support would be lost.

Every scheme links to its official source page and shows the clause it is based on. A scheme whose clause has not been read is labelled "unverified". The app can also check a suspicious scheme message for common scam signs.

It is built on AWS, for the Techfest 2026-27 Campus to Cloud Hackathon sponsored by AWS, and it is designed to run within the AWS Free Tier. See [docs/build_summary.pdf](docs/build_summary.pdf) for the services used.

## Who it helps

- Farmers, daily-wage workers, and families who may not know which schemes apply to them.
- Women-headed households, Scheduled Caste and Scheduled Tribe households, and other groups for whom scheme rules differ by category, area and income.
- Anyone who wants a quick first check before visiting a government office.

The app does not replace official eligibility decisions. It gives a first check and points to the official source.

## Privacy in brief

- No Aadhaar, PAN, ration card number, bank account, name, phone number or address is accepted.
- Nothing the user enters is stored or logged. The matching API is stateless. The only database table records the daily checks of official sources, never anything you enter.
- A consent notice appears before the form.

See [docs/SECURITY.md](docs/SECURITY.md) for the full security posture, including the known weaknesses.

## Repository layout

| Path | Purpose |
|---|---|
| `backend/src/` | Python 3.12 matching, cliff, compare, validation and Rule Watch code (AWS Lambda) |
| `backend/tests/` | pytest test suite |
| `data/schemes/` | One JSON file per scheme (the only source of scheme facts) |
| `web/` | Static single-page frontend (`index.html`, `app.js`, and feature scripts) |
| `infra/template.yaml` | AWS SAM template |
| `infra/samconfig.toml` | SAM settings (no account IDs or emails) |
| `scripts/deploy.sh` | Deployment script (bash) |
| `scripts/check_env.sh` | Checks the local tools that the deploy needs |
| `docs/` | Idea brief, build summary, security notes, deployment guide, problem evidence |
| `CONTRACT.md` | Shared rules for the data, API and security design |

## Running the tests

You need Python 3.12.

```bash
python3.12 -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r backend/requirements-dev.txt
python -m pytest backend/tests
```

The tests cover matching tags, missing documents, cliff calculations, income limits, state filtering, comparison, Rule Watch, strict input validation, the request size limit, rejection of personal-data fields, scheme data validity, and a check that every scheme links to a `.gov.in` or `.nic.in` source.

## Deploying

The deployment is a two-pass SAM deploy run by `scripts/deploy.sh`. It is a bash script, so on Windows run it from Git Bash or WSL.

The region is fixed to **ap-southeast-2 (Sydney)**, because the account's organisation policy allows only that region.

1. Install AWS CLI v2, AWS SAM CLI, Python 3.12 and curl. Configure credentials for an IAM user (not the root user) with `aws configure`.
2. Set the budget alert address, which is required, and run the script from the repository root:
   ```bash
   export BUDGET_EMAIL="you@example.com"
   bash scripts/deploy.sh
   ```

The script checks the tools, copies the scheme data, builds and deploys the stack twice (the second pass sets the CORS origin to the site), writes the API address into `web/config.js`, uploads `web/` to S3, checks `/health`, and prints the API and site URLs.

For a step-by-step guide for a fresh AWS account, including billing alerts and teardown, see [docs/DEPLOY.md](docs/DEPLOY.md).

## Scheme data: confirmed and to_verify

Each scheme file in `data/schemes/` has a `status` field:

- `confirmed`: the eligibility clause was read on an official page. The `source_clause` field quotes or names it.
- `to_verify`: the clause has not yet been confirmed against an official page. The app shows the scheme with an "unverified" label.

A cliff is shown only when `income_limit_rs` is set, which happens only when an official income ceiling was read. A benefit amount is shown only when `benefit_inr_per_year` is set from an official source; otherwise it is null.

## Status

This is a working prototype, not a finished product.

**Built and in the repository:**

- Matching, cliff, comparison and state-filter API (Python on AWS Lambda, behind API Gateway).
- Source watcher: a daily job, run by an EventBridge schedule, compares official documents with reference copies. It can currently check 2 of the 16 schemes (PMAY-G and PMAY-U).
- Monitoring: a CloudWatch dashboard, three alarms and X-Ray tracing on the Lambda functions. Alarms and source changes are emailed through Amazon SNS, once the subscription is confirmed.
- Hindi-first frontend in 8 languages (Hindi, English, Telugu, Tamil, Kannada, Bengali, Malayalam, Gujarati). The last six are machine translations that no native speaker has reviewed, and the app says so on screen. Also guided questions, document guide, printable checklist, calendar reminders and accessibility settings.
- AWS SAM template, deploy script and test suite.

**Scheme status (16 schemes: 8 central and 8 state across 6 states):** all are marked `confirmed`. The central clauses were read from official documents on 22 November 2026 and the Tamil Nadu ones on 28 November 2026. State schemes appear only when the matching state is chosen. Points to re-check:

- The Kalaignar Magalir Urimai rules come from a State Planning Commission report that summarises the July 2023 Government Order, not from the order itself. Several of its conditions cannot be checked by the form, so the Tamil Nadu schemes are never shown as plainly "likely".
- The post-matric SC guideline covers up to 2025-26. The 2026-27 cycle has not been checked.
- The PM-KISAN guideline read is the revision dated 29 March 2020.
- Most schemes have no confirmed yearly benefit amount, so the app does not show one for them.

**Live URL:** https://saathi.d1t88ynufeottb.amplifyapp.com (AWS Amplify Hosting). The same files are also in the S3 bucket that `scripts/deploy.sh` uploads to.

**Known limits:**

- Share the Amplify address above; it redirects `http` to `https`. The older S3 addresses are still open. CloudFront is not configured directly by this project.
- The S3 site bucket is public read, by design of this prototype.
- The API has no authentication. Rate limits apply.
- Results are a first check. They are not legal decisions.

Free Tier coverage and costs must be checked in the AWS console. See [docs/build_summary.pdf](docs/build_summary.pdf).

## More documentation

- [Links](docs/LINKS.md)
- [Idea brief](docs/idea_brief.pdf)
- [Build summary](docs/build_summary.pdf)
- [Security](docs/SECURITY.md)
- [Deployment guide](docs/DEPLOY.md)
- [Problem evidence](docs/PROBLEM_EVIDENCE.md)
