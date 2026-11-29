# Sarkari Saathi: shared contract (all agents must follow this)

## Purpose
Hindi-first web app that helps low-income Indian households find government schemes they may qualify for, lists missing documents, and shows an income "cliff" (the income at which a scheme stops applying, and the rupee value lost).

## Non-negotiable rules
1. No Aadhaar, PAN, ration card number, bank account, name, phone or address is ever accepted, stored or logged.
2. No personal data is persisted. The matcher is stateless. No user input or profile data is written to a database. The only table is the change history, which holds watcher results about public official sources.
3. Scheme facts come only from data/schemes/*.json. Never invent a threshold, amount or rule.
4. Every scheme record has `status`: `"confirmed"` (clause read on an official page) or `"to_verify"`. Unverified records are shown with an "unverified" label in the UI.
5. A cliff is shown only when the scheme has `income_limit_rs` set. Its `status` is passed through to the UI.
6. Input is validated strictly. Unknown fields are rejected. Max request body 4 KB.
7. Errors return generic messages. Stack traces are never returned.

## Scheme record (data/schemes/<id>.json)
```json
{
  "id": "pm-kisan",
  "name_en": "PM-KISAN",
  "name_hi": "पीएम-किसान",
  "level": "central",
  "state": null,
  "benefit_text_en": "Income support payment to eligible farmer families",
  "benefit_text_hi": "पात्र किसान परिवारों को आय सहायता",
  "benefit_inr_per_year": null,
  "income_limit_rs": null,
  "status": "to_verify",
  "source_url": "https://pmkisan.gov.in",
  "source_clause": "Cultivable land in family name (PIB guidelines)",
  "last_checked": "2026-11-21",
  "rules": [
    {"field": "owns_land", "op": "eq", "value": true}
  ],
  "documents": [
    {"code": "land_record", "name_en": "Land ownership record", "name_hi": "भूमि अभिलेख", "where_en": "Revenue / land records office", "where_hi": "राजस्व / भूमि अभिलेख कार्यालय"}
  ]
}
```
- `benefit_inr_per_year`: number or null. Use null unless the official amount was read.
- `income_limit_rs`: number or null. Set only when an official income ceiling was read.
- `rules[].op` ∈ {`eq`, `neq`, `lte`, `gte`, `in`}. Missing profile field = unknown (not a failure).

## Profile input (POST /match and POST /cliff)
All fields optional except `income_annual_rs`. Unknown fields → 400.
```json
{
  "state": "MH",
  "age": 52,
  "gender": "female",
  "category": "sc",
  "income_annual_rs": 120000,
  "area": "rural",
  "occupation": "farmer",
  "owns_land": true,
  "education": "primary",
  "has_ration_card": true,
  "has_bank_account": true,
  "women_headed": true,
  "documents_held": ["land_record"],
  "lang": "hi"
}
```
Allowed enums: gender ∈ {male, female, other}; category ∈ {general, sc, st, obc, ews, other} (self-declared); area ∈ {rural, urban}; lang ∈ {hi, en}. `state` is a 2-letter code or null. `age` 0–120. `income_annual_rs` 0–100000000 (integer). `documents_held` is a list of document codes (max 20).

## API (backend, Python 3.12 Lambda behind API Gateway HTTP API)
- `GET /health` → `{"ok": true}`
- `GET /schemes` → list of scheme summaries (id, name_en, name_hi, status, source_url).
- `POST /match` → body = profile. Response:
```json
{
  "results": [
    {
      "id": "pm-kisan",
      "name_en": "...", "name_hi": "...",
      "tag": "likely | check_documents | not_eligible",
      "status": "confirmed | to_verify",
      "source_url": "...", "source_clause": "...", "last_checked": "...",
      "missing_documents": [{"code": "...", "name_en": "...", "name_hi": "...", "where_en": "...", "where_hi": "..."}],
      "failed_rules": ["owns_land"]
    }
  ],
  "profile_echo_count": 9
}
```
- `POST /cliff` → body = profile. Response, one entry per scheme with `income_limit_rs` set:
```json
{
  "current_income_rs": 120000,
  "cliffs": [
    {"id": "...", "name_en": "...", "name_hi": "...", "threshold_rs": 250000,
     "status": "to_verify", "source_url": "...", "source_clause": "...",
     "currently_eligible": true, "benefit_inr_per_year": null,
     "headroom_rs": 130000}
  ],
  "stacked_loss_rs": null
}
```
`stacked_loss_rs` = sum of `benefit_inr_per_year` for schemes that drop if income rises past their threshold, only when every such amount is known; else null.

## Matching logic
- For each scheme, evaluate every rule. If the profile field is missing, that rule is "unknown".
- `tag`: `not_eligible` if any rule is definitively false, or the income is above `income_limit_rs`; `check_documents` if all known rules pass but some are unknown, any documents are missing, or the scheme has `needs_manual_check` true; `likely` only if all rules pass, no documents are missing, and `needs_manual_check` is false or absent.
- `needs_manual_check` (bool, optional): the scheme has conditions the form cannot check. Those conditions are listed in `extra_conditions_en` and `extra_conditions_hi` and returned with the result. A scheme with a manual check is never `likely`.
- `missing_documents` = scheme documents whose `code` is not in `documents_held`.
- Income rule for cliff: currently eligible if `income_annual_rs <= income_limit_rs`.
- `internal_note` (scheme data only): maintainers' research notes. Validated but never returned by any route.
- `level` `state` schemes appear only when the profile's `state` matches the scheme's `state` code.
- `/compare` verdict: two `likely` results say "may apply", never "apply".

## Frontend
- Static single page in `web/`: `index.html`, `app.js`, `styles.css`, `config.js` (holds only `API_BASE`, set at deploy).
- Hindi default, English toggle. Icon-first large tap targets (min 48px). Works without JS for the consent note only.
- Shows the "unverified" label on every `to_verify` item. Shows the source link on every card.
- Consent screen before the form: nothing is stored.

## Infra
- `infra/template.yaml` (AWS SAM): Lambda (Python 3.12, 256 MB, 10 s timeout, reserved concurrency 5), HTTP API with throttling (rate 10, burst 20), private S3 bucket with CloudFront OAC, CloudFront response headers policy with CSP and HSTS, AWS Budgets $5 alarm, no VPC, no NAT.
- `scripts/deploy.sh`: checks tools, runs `sam build` and `sam deploy`, writes the API URL into `web/config.js`, uploads `web/` to S3, prints the site URL.

## Tests
- `backend/tests/`: pytest. Cover matching tags, missing documents, cliff math, validation rejects unknown fields and bad enums, oversized body, data schema validity, every scheme has a source_url on a .gov.in or nic.in domain, no PII field names accepted.

## Routes added on 28 November 2026

- `POST /scamcheck` body `{"text": "..."}` (1 to 1000 characters, no other fields). Returns `level` (`danger`, `caution`, `no_signs`), `signals`, `links` (host and kind), `schemes`, advice and disclaimer in `_hi` and `_en`. Nothing is stored.
- `GET /watch` returns per scheme: `status`, `checked_at`, `changed`, `last_ok_at`, `rules_read_on`.
- `GET /history` returns `entries` (newest first, at most 55: `scheme_id`, `name_en`, `name_hi`, `level`, `checked_at`, `status`, `changed`, `hash`), `central_total` and `retention_days`. `changed` and `hash` are null when there was nothing to compare or read. 503 if the history cannot be read.
