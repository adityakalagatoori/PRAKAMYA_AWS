# Idea Brief: Sarkari Saathi

## The problem

Government schemes exist for people who need them, but many eligible people never learn that a scheme applies to them, or do not know which papers to bring or where to go. Eligibility depends on a mix of income, land, category, area, family situation and documents. The rules are written for officers, not for households.

The Techfest brief names everyday systems such as government portals and scholarship schemes as places where people need better tools. This project starts from that point.

The evidence for the awareness gap comes from a national audit. The Comptroller and Auditor General (CAG) Report No. 10 of 2023 on the National Social Assistance Programme (NSAP), covering 2017-18 to 2020-21, says that "the eligible beneficiaries who were unaware/lack resources to apply for the benefits were left out of ambit of NSAP", and that the scheme paid only those who applied. See [PROBLEM_EVIDENCE.md](PROBLEM_EVIDENCE.md) for the exact figures and sources.

## Who it is for

- Low-income households in India who may qualify for one or more schemes.
- Farmers and rural families, where land ownership and area often decide eligibility.
- Women-headed households and Scheduled Caste and Scheduled Tribe households, whose scheme rules can differ.
- People who read Hindi more easily than English. The app opens in Hindi and also offers English, Telugu, Tamil, Kannada, Bengali, Malayalam and Gujarati (the last six machine-translated, not yet reviewed).
- People with low vision or who find dense screens hard to use. The app offers large text, high contrast and calm motion settings.

## How the solution works

1. **Consent.** The user reads a notice that nothing they enter is stored.
2. **Answers.** The user answers a short form, or a yes/no guided journey. Every question is optional except annual household income. The app never asks for Aadhaar, PAN, ration card number, bank account, name, phone or address.
3. **Matching.** For each scheme in the data set, the app checks every rule against the answers and gives one of three results:
   - **Likely eligible:** all known rules pass and no documents are missing.
   - **Check documents:** the known rules pass, but some answers or documents are missing.
   - **Not eligible:** a rule clearly fails.
4. **Documents.** For each scheme, the app lists the documents still needed and where to get them. A picture guide and a printable checklist are available.
5. **Income cliff.** For schemes with an official income ceiling, the app shows the ceiling and the room left below it. A rupee loss is shown only when the official yearly amount is known. A two-scheme comparison is also available.
6. **Official source.** Every result links to the official source and shows the clause that was read and the date it was read.
7. **Source watcher.** A daily job compares official documents with reference copies. At present it can check 2 of the 11 schemes, and the website says so.
8. **Outputs.** The user can save and reload their results, print a summary and a document checklist, and have results read aloud in the browser.

The matcher keeps no record of the answers. Each request is handled and then forgotten. The app does not decide eligibility. It helps people prepare for the official process.

## Expected impact

This is the expected impact, not a measured one. Nothing has been measured yet, because the app stores no user data and no outcome data exists.

- **What the evidence shows.** The CAG audit found that eligible people who were unaware of NSAP, or lacked the means to apply, were left out. The scheme reached about 2.83 crore beneficiaries a year through central allocations and 1.82 crore through State and UT funds (averages for 2017-21).
- **What the evidence does not show.** The number of eligible people who were excluded is unknown. The CAG report does not give it, and the 2.83 and 1.82 crore figures count people who were reached, not people who were eligible. This project does not state how many people it excludes or helps.
- **What is a separate problem.** The audit also found Rs 61.71 crore short-paid to 92,602 beneficiaries in 11 States and UTs because pensions were identified or sanctioned late. That is a delivery delay, not an awareness gap. Sarkari Saathi does not address it.
- **Expected effect.** If awareness and missing documents are a real barrier, a household that can see which schemes to check, which papers to gather and where to go should be able to apply more quickly. This is a hypothesis to test. It is not a result.
- **Limits.** The data set has 8 central schemes and 3 Tamil Nadu state schemes. Their clauses were read from official documents (see the [README](../README.md) Status section). Other states have no state schemes yet.

## Fit with the judging criteria

The Round 1 brief sets the weights below. This is how the project addresses each one.

| Criterion | Weight | How Sarkari Saathi addresses it |
|---|---|---|
| Bharat Impact | 30% | Built for Indian households, in Hindi first, around scheme rules taken from official sources, with the evidence above. |
| Working AWS Build | 25% | Serverless design on AWS (Lambda, API Gateway, S3, EventBridge, CloudWatch, Budgets), deployed with SAM. See [BUILD_SUMMARY.md](BUILD_SUMMARY.md). |
| Innovation | 25% | Shows how far a household is from each income ceiling, with the source for every rule, and checks suspicious scheme messages. |
| Demo and Storytelling | 20% | One household example can show the whole flow within the 3-minute limit. |

## What is not yet done

- The post-matric SC rule must be re-checked for 2026-27. The Hindi wording needs review, and the six machine-translated languages have had no native-speaker review.
- Nothing has been tested with real households yet. The live site is https://main.d1t88ynufeottb.amplifyapp.com

## Is this scheme message real?

People who need a scheme are also targets for messages that imitate one. A user pastes such a message, and the app lists common warning signs in Hindi or English and reads them aloud: requests for an OTP, PIN, money or an app, pressure to act, web addresses that are not gov.in or nic.in, and a PM-KISAN amount that differs from the official guideline. It points to the 1930 helpline. It uses fixed rules, can miss scams, and never says a message is safe. Expected impact: a person can pause and check before sharing an OTP or paying. This has not been measured with users.
