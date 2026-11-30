# Deployment Guide (fresh AWS account)

This guide takes you from a new AWS account to a live prototype, then shows how to remove it. Steps are in order. Do not skip the budget alert step.

Deployment runs `scripts/deploy.sh`, a bash script. On Windows, run it from Git Bash or WSL.

**Region: ap-southeast-2 (Sydney).** The account's organisation policy allows only this region, so the script, the SAM config and the CSP all use it. Do not change the region.

## 1. Create an AWS account

1. Go to the AWS sign-up page and create an account with the root user email.
2. Add a payment method. AWS requires one even for Free Tier use.
3. Verify your phone number and choose a support plan (the Basic plan is free).
4. Sign in to the console.

Keep the root user for account setup and billing only.

## 2. Set up billing alerts

Do this before deploying anything.

1. Sign in as the root user.
2. Open **Billing and Cost Management**.
3. Under **Billing preferences**, turn on **Receive Free Tier alerts** and **Receive CloudWatch billing alerts**.

The stack creates its own $5 monthly budget, with email alerts at 80% of actual spend and 100% of forecast spend. The address comes from `BUDGET_EMAIL` at deploy time (step 8). The budget alerts you. It does not stop spending.

## 3. Create an IAM user (not root)

1. Open **IAM**, then **Users**, then **Create user**.
2. Enter a user name, for example `sarkari-deployer`.
3. Choose **Attach policies directly**. For a first deploy, attach a policy that can create the stack resources: CloudFormation, Lambda, API Gateway, S3, IAM roles, EventBridge, CloudWatch Logs and Budgets. Narrow it later if you wish.
4. Create the user.
5. Open the user, go to **Security credentials**, and create an **access key** for the **Command Line Interface (CLI)** use case.
6. Save the access key ID and secret key. You will not see the secret again. Do not put them in the repository.

Never commit access keys. The `.gitignore` covers `.env` and `*.pem`, but keys can still be pasted into files by mistake.

## 4. Install the tools

Install each tool, then open a new terminal and check it works.

- **AWS CLI v2**: follow the AWS installer for your system (on Windows, `winget install Amazon.AWSCLI`). Check with `aws --version`.
- **AWS SAM CLI**: follow the AWS SAM installer (on Windows, `winget install Amazon.SAM-CLI`). Check with `sam --version`.
- **Python 3.12**: install from python.org or your package manager. Check with `python3 --version` or `py -3.12 --version`.
- **curl**: used for the health check. It ships with Windows 10 and 11.
- **Git Bash** (Windows only): installed with Git for Windows. Use it to run the deploy script.

`scripts/check_env.sh` checks for the AWS CLI, working credentials, SAM CLI, Python 3 and curl. The deploy script runs it for you.

## 5. Configure the AWS CLI

```bash
aws configure
```

Enter:

- AWS Access Key ID and Secret Access Key (from step 3);
- Default region name: `ap-southeast-2`;
- Default output format: `json`.

Check the account is correct:

```bash
aws sts get-caller-identity
```

The output should show your IAM user, not the root user.

## 6. Get the code

```bash
git clone <repository-url> sarkari-saathi
cd sarkari-saathi
```

Or open the folder you already have.

## 7. Run the tests

```bash
python -m pytest backend/tests
```

Do not deploy if the tests fail.

## 8. Deploy

From the repository root, set your budget alert address and run the script. Use your own address in place of the example:

```bash
export BUDGET_EMAIL="you@example.com"
bash scripts/deploy.sh
```

`BUDGET_EMAIL` is required. The script refuses to run without it, and it checks that the value looks like an email address. It is passed to the stack as a parameter and is not written to any file.

The script:

1. checks that `BUDGET_EMAIL` is set and valid;
2. runs `scripts/check_env.sh` (AWS CLI and credentials, SAM CLI, Python 3, curl);
3. copies `data/schemes/*.json` into `backend/schemes/`, which is not committed. The deploy stops if there are no scheme files;
4. runs `sam build` with `infra/samconfig.toml`;
5. **deploy pass 1:** creates or updates the stack `sarkari-saathi` in `ap-southeast-2`, then reads the `ApiUrl`, `SiteUrl` and `BucketName` outputs;
6. **deploy pass 2:** redeploys with `SiteOrigin` set to the site address, so the API accepts cross-origin requests only from the site. On a repeat run, the second pass changes nothing if nothing has changed;
7. writes the API address into `web/config.js`. This file is generated and not committed;
8. uploads `web/` to the S3 site bucket, removing files that are no longer in `web/`, and uploads `config.js` with `no-store`;
9. notes that there is no CDN cache to invalidate in this build;
10. calls `GET /health` on the API, with three attempts, and stops if it does not return `"ok": true`.

The script filters the `sam deploy` output so that stack ARNs and 12-digit account IDs are not printed. Keep the printed site URL. The first deploy can take several minutes.

## 9. Verify

Check the API. Use the `API URL` the script printed:

```bash
curl https://<api-id>.execute-api.ap-southeast-2.amazonaws.com/health
```

Expected response: `{"ok": true}`.

Check the site. Use the `Site URL` the script printed. It is an `http://` S3 website address. The same files are also served over HTTPS at `https://<bucket>.s3.ap-southeast-2.amazonaws.com/index.html`:

1. Open the site URL.
2. Confirm the consent notice appears before the form.
3. Enter a test profile and confirm results appear. Each result should show a source link, and any `to_verify` scheme should show the "unverified" label.
4. Switch between Hindi and English.
5. In the AWS console, open **CloudWatch Logs** for the `sarkari-saathi-prod` function and confirm no answers or personal data appear in the logs.

Confirm the alert email. AWS sends "AWS Notification - Subscription Confirmation" to `BUDGET_EMAIL` (check spam). Click **Confirm subscription**; until then no alarm or change alert arrives. Then, in the console (region ap-southeast-2), open **CloudWatch > Dashboards > sarkari-saathi-prod**, and **CloudWatch > X-Ray traces** after using the site.

Check Rule Watch. The daily EventBridge rule runs the watch function once a day. To see its state, call `GET /watch` on the API. Each scheme shows `not_checked` until the first run. After that it shows `baseline` on the first check, then `unchanged`, `changed`, `anchor_not_found` or `fetch_failed`.

## 10. Keep it up for judging

The Round 1 brief requires the live prototype to stay accessible through Demo Day. Do not run teardown until judging is over.

## 11. Teardown

When you no longer need the prototype, remove the stack so charges stop:

```bash
sam delete --stack-name sarkari-saathi --region ap-southeast-2
```

The stack name is fixed as `sarkari-saathi` in `scripts/deploy.sh`.

If deletion fails because a bucket is not empty, empty the bucket in the S3 console, then run `sam delete` again. Two buckets are involved: the site bucket and the Rule Watch state bucket. The Rule Watch bucket fills after the first daily run.

CloudWatch log groups are created by Lambda and are not removed with the stack. Delete them in the CloudWatch console if you do not need them. The budget is removed with the stack.

After teardown, confirm in the console that no Lambda functions, API Gateway APIs or S3 buckets remain for this project.

## Publishing to Amplify Hosting

After `scripts/deploy.sh`, run:

    bash scripts/deploy_amplify.sh

It uploads `web/` to the Amplify app `sarkari-saathi` and prints the address. If the app is recreated, update the Amplify origin in `infra/template.yaml` and deploy again.

## Translations

Strings live in `i18n/keys.txt` and `i18n/<code>.txt`. After changing them run:

    python scripts/build_lang.py

The build fails if a string is missing or a number changes. Then check every screen:

    SITE_URL=https://saathi.d1t88ynufeottb.amplifyapp.com/ node scripts/e2e_i18n.mjs 390
