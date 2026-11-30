# Security

This document describes the security posture of the prototype as it is built today. It does not describe a finished production system. The shared design rules are in [CONTRACT.md](../CONTRACT.md).

## Current posture at a glance

- **HTTPS through AWS Amplify Hosting.** The address to share is https://saathi.d1t88ynufeottb.amplifyapp.com ; it redirects `http` to `https`. The older S3 addresses (HTTP website endpoint and HTTPS object endpoint) are still open. The API is served over HTTPS by API Gateway.
- **Public read bucket.** The site bucket allows public `s3:GetObject`. This is a prototype choice, because the account is not yet verified for CloudFront, which would allow a private bucket with Origin Access Control.
- **No personal data stored.** The request handlers are stateless. The one database table (change history) holds only watcher results about public official sources.
- **Strict validation** on every request body (see below).
- **Content Security Policy** set by a `<meta http-equiv>` tag in `web/index.html`. S3 sends no security headers, so there is no HSTS and no `frame-ancestors` protection.

## Data handling

- **No personal identifiers are accepted.** Aadhaar, PAN, ration card number, bank account, name, phone number and address are not allowed fields, and the API returns 400 if they are sent.
- **No personal data is stored.** The matching, cliff, compare and state routes do not write to any store. The watcher also writes one change history item per scheme per run to DynamoDB (see Change history below). The only writes to S3 are Rule Watch state files, which hold scheme IDs, check status, a hash and the public clause text of each official page.
- **Nothing from user input is logged.** Logs may record that a request happened and its status. The validation errors name the field, not the value, and internal errors log only the exception type.
- **Consent first.** The user sees a notice before the form, stating that nothing is stored.
- **Results stay on the user's device.** The "download results" and "compare with a saved file" features run in the browser. The file is the user's own, and nothing is sent to the server.
- **Read-aloud uses the browser's speech feature.** No text is sent to an AWS service for speech.

## Input validation

- Only the profile fields in CONTRACT.md are accepted. Any unknown field returns HTTP 400.
- Enumerated fields accept only their allowed values: `gender`, `category`, `area`, `lang`, and `state` (a 2-letter code or null).
- Numbers have bounds: `age` 0 to 120, and `income_annual_rs` an integer from 0 to 100,000,000.
- `documents_held` is a list of document codes, with at most 20 entries.
- The request body is limited to 4 KB (4096 bytes). Larger bodies are rejected.
- Errors return generic messages. Stack traces are never returned.
- Rule Watch fetches only `http(s)` URLs whose host ends in `.gov.in` or `.nic.in`. The host is checked before any socket opens. Responses are capped at 2 MB.

The tests in `backend/tests/` check these rules, including rejection of unknown fields, bad enums, oversized bodies and PII field names.

## Content Security Policy

`web/index.html` sets this policy with a meta tag:

- `default-src 'self'`
- `script-src 'self'`, `style-src 'self'`, `img-src 'self' data:`
- `connect-src 'self'` plus the API host for `ap-southeast-2` (`https://*.execute-api.ap-southeast-2.amazonaws.com`)
- `base-uri 'self'`, `form-action 'self'`

Because it is a meta tag, a browser ignores `frame-ancestors` and `report-uri`, so the page can still be framed by another site. The CSP also depends on the region in the API host. If the region changes, update the tag.

## Least privilege

- The deployment IAM user should not be the root user.
- Each Lambda function has its own role. The Rule Watch function can get and put objects only under `watch/*` in the watch bucket. It has no list, delete or bucket-level permission. The matcher can read the watch bucket for `GET /watch`.
- The watch bucket is private, with all public access blocked and SSE-S3 encryption.
- The stack has no VPC, so there are no network routes into a private network.
- Deployment needs broad permissions to create the stack. After the first deploy, consider narrowing the deployment user's permissions.

## Change history

- One DynamoDB table holds, per scheme per watcher run: scheme ID, time, check status, whether a change was found and the first 12 characters of a content hash. No user data and no page text.
- On-demand billing, encrypted at rest with the AWS managed DynamoDB key, and items expire after 90 days through TTL (AWS deletes expired items some time after, not instantly).
- The watcher may only `dynamodb:PutItem` and the matcher (for `GET /history`) only `dynamodb:Query`, both on this table alone.
- A history write failure is logged by error type and does not stop the check or the alert. The rest of that run is then not recorded.

## Rate limits and concurrency

- The HTTP API throttles requests to a steady rate of 10 per second with bursts up to 20.
- Lambda reserved concurrency is 5, so at most five copies of each function run at once. This caps parallel calls and their cost.

## Budget alert

An AWS Budgets alert at $5 per month emails `BUDGET_EMAIL` when actual spend reaches 80% or forecast spend reaches 100%. **It does not stop spending.** If automatic action is needed, it must be built separately, and it is not part of this design.

## Alerts and tracing

- The watcher may only `sns:Publish` to the project's one topic. Its messages hold the scheme ID, source URL and time.
- The topic has one email subscriber, given at deploy time and not stored in any file. It receives nothing until the confirmation link is clicked, and a change detected before then is not sent again.
- The topic is not KMS-encrypted, because CloudWatch alarms cannot publish to a topic that uses the AWS-managed SNS key. No personal data is published to it.
- X-Ray records timing and status for the Lambda functions. The code adds no annotations and sends no request body, profile value or message text.

## Known weaknesses

These are known and accepted for the prototype. Fixing them is listed in the order we would do it.

1. **The old S3 addresses are still open,** including a plain `http://` one. Traffic to that one can be read or changed on the network path. Fix: close public access to the bucket once only the Amplify address is used.
2. **Public read bucket.** Anyone can read the site files directly from the bucket. The site files are meant to be public, and the bucket policy grants read only. The weakness is that nothing sits in front of the bucket (no CDN, no WAF, no access logs).
3. **CSP is a meta tag only.** It cannot set `frame-ancestors`, HSTS or reporting, and it does not protect a page loaded over plain HTTP from being modified in transit.
4. **No authentication.** Anyone can call the API. Rate limits reduce abuse but do not remove it.
5. **Self-declared category.** Category (SC, ST, OBC and so on) is self-declared. The app cannot check it.
6. **Scheme data may be out of date.** Each record has a `last_checked` date. Records marked `to_verify` have not been confirmed against an official clause. Rule Watch detects text changes on official pages, but a change is a signal to re-check, not an update of the rules.
7. **Not a legal decision.** Results are a first check and do not confirm eligibility.
8. **Unknown answers.** Missing profile fields are treated as unknown, not as failures. A household may see "check documents" when it is ineligible, until more answers are given.
9. **Budget alert is not a cap.** Costs can still rise above $5.
10. **No monitoring of user outcomes.** Because nothing is stored, the team cannot see how well results match real outcomes.

## Reporting a problem

If you find a security problem in this project, do not post it in a public issue. Share it privately with the project maintainers.

## Message check

Pasted messages may contain personal details. They are used only to compute the response, are not stored, logged or echoed, and suspicious links are shown as plain text, never as clickable links.
