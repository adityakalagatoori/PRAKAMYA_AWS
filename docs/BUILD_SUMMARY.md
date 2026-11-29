# Build Summary: Sarkari Saathi

## AWS services used, and why

| Service | Role in this build | Why |
|---|---|---|
| AWS Lambda (Python 3.12) | Runs the matcher, cliff, compare and state endpoints, and the daily Rule Watch job | No servers to manage. The request functions are stateless, which fits the no-storage rule. Set to 256 MB, 10 s timeout, reserved concurrency 5. The Rule Watch function has a 120 s timeout. |
| Amazon API Gateway (HTTP API) | Public routes: `GET /health`, `GET /schemes`, `GET /watch`, `POST /match`, `POST /cliff`, `POST /compare` | A lower-cost HTTP front door for Lambda than the REST API type. Throttling is set to rate 10 and burst 20. CORS allows only this project's two site addresses. |
| Amazon S3 (static website) | `SiteBucket` serves the frontend in `web/` | Cheap, simple hosting for a static single page. The bucket is public read. It is reachable over HTTPS through the S3 object endpoint (open `/index.html`) and over HTTP through the website endpoint (see [SECURITY.md](SECURITY.md)). |
| Amazon S3 (private) | `WatchBucket` holds Rule Watch state under `watch/<scheme_id>.json` | Keeps the daily check's state out of the public site. Encrypted with SSE-S3 (AES-256), with all public access blocked. |
| Amazon EventBridge | A scheduled rule, `rate(1 day)`, starts the Rule Watch Lambda | Runs the daily official-clause check without a server. SAM creates it from the function's `Schedule` event. |
| Amazon CloudWatch Logs | Lambda logs | Lambda sends logs here by default. The code logs only exception types, scheme IDs and statuses, never request bodies or profile values. |
| Amazon CloudWatch dashboard and alarms | Dashboard `sarkari-saathi-prod` (API requests, errors and latency; Lambda invocations, errors, throttles and duration) and three alarms: matcher errors, watcher errors, API 5xx | One screen to see the service is healthy, and an email if it breaks. Missing data counts as healthy. |
| Amazon SNS | One email topic for the alarms and for source changes | The watcher emails the scheme ID, source URL and time when an official source it can read has changed, once per change. It can currently read only 2 of the 8 schemes. |
| AWS X-Ray | Active tracing on both Lambda functions | Shows how long each invocation takes. HTTP APIs do not support X-Ray, so API Gateway is not traced. Request bodies are not recorded. |
| AWS Budgets | A $5 monthly cost budget | Emails an alert at 80% of actual spend and at 100% of forecast spend. It is an alert, not a spending cap. |
| AWS CloudFormation, via AWS SAM | Defines and deploys the stack in `infra/template.yaml` | One template makes the stack repeatable, and `sam delete` removes it. SAM also creates the Lambda execution roles, which are scoped per function. |

### Not used

- **AWS Amplify Hosting:** serves the public site at https://main.d1t88ynufeottb.amplifyapp.com over HTTPS, published with `scripts/deploy_amplify.sh` (manual deployment, created outside the SAM stack). CloudFront is not configured directly: the account is not verified for creating distributions.
- **Amazon Polly:** not used. The read-aloud feature uses the browser's built-in speech synthesis. Polly has no Hindi voice in ap-southeast-2, the region this project must use.
- **Amazon Transcribe and Amazon Translate:** not used. Hindi and English text is written in the frontend and the scheme data. Telugu, Tamil, Kannada, Bengali, Malayalam and Gujarati are machine translations held as static files (`web/lang/`), not yet reviewed by native speakers.
- **RDS** and **a VPC or NAT gateway:** not used. A NAT gateway is a common hidden cost. DynamoDB holds only the watcher's change history, never user data.

## Region

The stack deploys to **ap-southeast-2 (Sydney)**. The account's organisation policy allows only this region, so `scripts/deploy.sh` fixes it.

## Architecture

```
                 User's browser (8 languages)
                       |                       |
            static files (HTTPS)          API calls (HTTPS)
                       |                       |
                       v                       v
      +-----------------------------+   +------------------------------------+
      | S3 static website (public)  |   | API Gateway HTTP API               |
      | index.html, app.js, ...     |   | throttle: rate 10, burst 20        |
      | web/config.js (no-store)    |   | GET /health /schemes /watch        |
      +-----------------------------+   | POST /match /cliff /compare        |
                                        +-----------------+------------------+
                                                          |
                                                          v
                                        +------------------------------------+
   EventBridge                          | Lambda: matcher API (Python 3.12)  |
   rate(1 day)                          | 256 MB, 10 s, reserved concurrency |
        |                               | 5                                  |
        v                               | - strict input validation          |
   +------------------------------+     | - stateless rules engine           |
   | Lambda: Rule Watch (daily)   |     | - reads bundled scheme JSON        |
   | 120 s timeout                |     +------------------+-----------------+
   | fetches each scheme's        |                        |
   | official .gov.in / .nic.in   |                        | GET /watch reads state
   | page, hashes the clause      |                        v
   +--------------+---------------+     +------------------------------------+
                  |                     | S3 private bucket (WatchBucket)    |
                  +-- writes state ---> | watch/<scheme_id>.json             |
                                        +------------------------------------+

   CloudWatch Logs: Lambda logs (no request bodies, no profile values)
   AWS Budgets: $5 monthly alert (email)
   AWS SAM template (infra/template.yaml) defines and deploys all of the above
```

## Data flow

1. **Page load.** The browser loads the static files from the S3 website endpoint.
2. **Consent and form.** The user reads the consent notice, then answers the form or the guided questions in the browser.
3. **Request.** The browser sends the answers as JSON to `/match`, `/cliff` or `/compare`. API Gateway applies the rate limit and forwards the request to Lambda.
4. **Validation.** Lambda rejects bodies over 4 KB and any unknown field. It checks every enum and number range against the rules in CONTRACT.md.
5. **Matching.** Lambda runs the rules against the scheme data bundled in the function package and returns the result.
6. **Forget.** Nothing is written to a database or to S3 for these requests. The answers exist only in the request and, in the browser, in memory until the page is closed.
7. **Rule Watch.** Once a day, EventBridge starts the Rule Watch function. For each scheme it reads only pages on `.gov.in` or `.nic.in` hosts, extracts the clause text by a fixed anchor phrase, compares its SHA-256 hash with the stored state, and writes the new state to the private `WatchBucket`. The `/watch` route reports that state. The function never logs page text.

## Deployment

`scripts/deploy.sh` runs two deploy passes, because CORS needs the site address:

1. The first pass creates the stack and reads the `SiteUrl` output.
2. The second pass sets `SiteOrigin` to that address, so the API accepts requests only from the site.

After the passes, the script writes the API address into `web/config.js`, uploads `web/` to S3, and checks `/health`. The full steps are in [DEPLOY.md](DEPLOY.md).

## Free Tier note

The AWS Free Tier offers monthly allowances for many services, and some are time-limited. Allowances and terms change, so check them in the AWS console before you rely on them. In particular:

- Open the **Billing and Cost Management** console and the **Free Tier** page to see your current credits and usage.
- Check the Free Tier terms for each service above.
- Keep the $5 budget alert enabled and check Cost Explorer after each deploy.

This document does not state specific Free Tier amounts, so that nothing goes out of date here.

## Added: message check and source watcher

- POST /scamcheck (API Gateway, the matcher Lambda): rule-based warning signs. The text is not stored or logged.
- Source watcher (scheduled Lambda, private S3 state): compares official PDF files with a reference fingerprint. As of 28 November 2026 it can check 2 of 11 schemes (PM Awas Yojana Gramin and Urban); the other sources cannot be read from the deployment region or do not contain the expected wording. The website states this.
- The API accepts browser calls only from this project's website (CORS).
