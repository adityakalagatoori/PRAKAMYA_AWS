# Sarkari Saathi: project checklist

Last updated: 2026-11-24. Round 1 submission deadline: 30 November 2026, 11:59 PM IST.

Legend: [x] done and verified, [~] done but not verified in a browser, [ ] not started, [!] blocked.

## 1. Product and data
- [x] Eight central schemes in data/schemes, all marked confirmed from official text (PM-KISAN, PM SVANidhi, PM Ujjwala, PM Vishwakarma, PM Awas Yojana Gramin and Urban, post-matric SC and ST scholarships).
- [x] Benefit amounts and income limits from official text added where stated (PM-KISAN Rs 6,000 per year; SC and ST income limit Rs 2,50,000; PMAY-U EWS band up to Rs 3 lakh).
- [x] Backend returns benefit_inr_per_year, benefit_text_en/hi and income_limit_rs in /match (fix from the audit).
- [ ] Contract document (CONTRACT.md) updated for the new /match fields and the existing ones it omits (rules, profile_fields, source_quote, source_fragment).
- [ ] Post-matric SC guideline covers up to 2025-26; check the 2026-27 cycle before the demo.
- [ ] Hindi wording of rule explanations reviewed by a native speaker.

## 2. Backend (AWS Lambda, API Gateway)
- [x] Routes: GET /health, GET /schemes, POST /match, POST /cliff, POST /compare, GET /watch.
- [x] Strict validation; unknown fields rejected; no personal data stored or logged.
- [x] 256 backend tests pass.
- [x] Live smoke test: 25 of 25 checks pass.
- [x] Live income what-if test: 9 of 9 checks pass.
- [x] Rule Watch daily job and status endpoint deployed.
- [ ] Re-run the live smoke and what-if tests after the latest deploy.

## 3. Hosting and security
- [x] Static site on S3 website hosting, Sydney region (ap-southeast-2), deployed by scripts/deploy.sh.
- [x] Budget alert ($5) set; BUDGET_EMAIL required by the deploy script.
- [ ] HTTPS through CloudFront: blocked until AWS verifies the account (you need to open an AWS Support case: Account and billing, verify CloudFront in ap-southeast-2).
- [ ] Public bucket and plain HTTP accepted as a prototype weakness; state it in SECURITY.md.

## 4. Redesign: pages
- [x] Landing and consent (holo hero, how-it-works cards, privacy band, "Built on AWS" footer).
- [x] Household profile workspace (section rail, progress, summary, inline reveals).
- [x] Results dashboard (groups, emblems, status text and shape, explanations, source links).
- [x] Income analysis (slider, gauge, cliff cards, stacked loss only when the API gives a number).
- [x] Documents centre, compare and export layout.
- [~] State picker, guided questions, reminders, display switches: functional, unstyled or old palette (being fixed).
- [ ] Holographic and isometric treatment applied to every page (holo.css and new iso illustrations exist; not yet placed on the pages).
- [ ] Export report: explanations and income comparison added; print still needs the blank-print fix.

## 5. Redesign: fixes from audits (in progress when rate-limited)
- [ ] Status honesty: only API status "confirmed" may show a verified label; to-verify schemes never get the positive pill without their label (naksha.js and others).
- [ ] Error state with retry on API failure (no 0/0/0 counts).
- [ ] Blank print of the export sheet (kagaz.css print rule hides everything).
- [ ] Document progress count reversed ("1 of 4").
- [ ] Compare shows names, not raw ids; no blank rows.
- [ ] English mode: every module switches language; lang attributes on mixed-language text.
- [ ] Income field error next to the field (aria-invalid, aria-describedby).
- [ ] Large numbers formatted with Indian grouping, no mid-digit wrap.
- [ ] Phone back gesture moves between screens without losing the profile.
- [ ] Shared page width and left edge across screens; results capped at the same width.
- [ ] Hindi heading line-height about 1.3.
- [ ] Mobile: hover rules limited to pointer devices; input font size 16px or more; dvh for full-height; safe-area insets; slider thumb styling applies; sticky bar does not cover the focused field.
- [ ] Motion: remove endless hero loops; remove the costly blur on the sticky summary; remove hover lift on non-clickable cards; shared press feedback on buttons; card entrances play once.
- [ ] Design system: control borders at 3:1 contrast; aria-pressed and aria-checked both styled; dark panels use the shared tokens; remove duplicate and unused CSS (81 duplicates, 34 unused selectors found).
- [ ] High-contrast display mode keeps selected states and the likely marker (saaf.css).
- [ ] Viewport and theme-color meta tags; checkbox colour-scheme fix.
- [ ] Button hierarchy: one primary per view (Export is primary on results).

## 6. Holographic, glass, clay and isometric
- [x] web/holo.css: iridescent glass, holographic edges, light sweeps, clay tiles, isometric stages, hover depth, with high-contrast, forced-colours and print fallbacks.
- [~] Isometric illustrations: hero, emblems, documents, gauge, empty state done; the per-page set (profile desk, results hub, income scale, document cabinet, compare balance, export printer, holo ring) was interrupted by the rate limit.
- [ ] Place the illustrations in each page header and the holo classes on key cards.

## 7. Demo and submission (Round 1)
- [ ] Browser click-through of the full flow on phone and desktop, including keyboard use of the income slider.
- [ ] Final deploy and live check after the fixes.
- [ ] Rehearse the three-minute demo on the live site; keep a recorded backup.
- [ ] Idea brief (docs/IDEA_BRIEF.md) and build summary (docs/BUILD_SUMMARY.md) reviewed against the final product.
- [ ] Remove the stray file C:\profile-390.png (created by an agent; you need to delete it yourself).
- [ ] Submit by 30 November 2026, 11:59 PM IST, with the live URL, repo, and build summary.

## 8. Decisions needed from you
- [ ] Build the Rule Transparency Log (designed, not built), or keep the current feature set.
- [ ] Open the AWS Support case for HTTPS.
- [ ] Confirm the 2026-27 SC scholarship cycle, or accept the 2025-26 guideline with a label.

## 9. Blocked or waiting
- [!] Three fix agents and the illustration agent hit the 5-hour usage limit. Resets at 3:30 pm IST. They can resume from saved work once it resets.
