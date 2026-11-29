# Filming the message check

Live site: https://main.d1t88ynufeottb.amplifyapp.com

All sample messages are test data written for this prototype, not real messages.
Say so in the video. The dropdown label on screen says it too.

## Shot list (about 60 seconds)

| Step | Do | Say |
|---|---|---|
| 1 | Landing page, scroll to "योजना वाला संदेश मिला? पहले जाँचें", tap the button | "People who look for schemes also receive fake scheme messages." |
| 2 | Pick "किस्त के नाम पर OTP" (hindi) or "हिंदी में OTP की माँग", tap जाँच करें | "A message asks for an OTP. The app says: do not trust it, and why." |
| 3 | Tap सुनिए | "For someone who cannot read well, it reads the warning aloud." |
| 4 | Pick "सरकारी जैसा नकली लिंक" | "It looks like pmkisan.gov.in but ends somewhere else. Suspicious links are never clickable." |
| 5 | Pick "पीएम-किसान की गलत रकम" | "The message claims Rs 12,000. The official guideline says Rs 6,000, so it is flagged." |
| 6 | Pick "चेतावनी वाला बैंक OTP" | "A genuine warning that mentions OTP is not flagged, and the app still does not call it safe." |
| 7 | Show the help box with 1930 | "If money is gone, call 1930." |

## What to say if judges ask

- **How does it decide?** Fixed rules on our AWS Lambda: asking for OTP, PIN or money, app files, pressure, and web addresses that are not gov.in or nic.in. No AI model.
- **How accurate is it?** Not measured on real messages. All 25 test messages give the expected result, but the rules were written with them. On a batch of messages it had not seen, it first caught 5 of 8 scam-like ones with no false alarms on 6 ordinary ones; the rules were then widened.
- **Can it miss a scam?** Yes. That is why it never says "safe".
- **Is the message stored?** No. It is sent to be checked and is not saved or logged.
- **Does it watch my phone?** No. The user pastes the message.

## Before filming

Run both and expect no failures:

    SITE_URL=https://main.d1t88ynufeottb.amplifyapp.com python scripts/smoke_live.py
    SITE_URL=https://main.d1t88ynufeottb.amplifyapp.com/ node scripts/e2e_browser.mjs 390

Use the https:// address above. Hindi read-aloud depends on the device having a Hindi voice.
