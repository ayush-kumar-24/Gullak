# 🐷 Gullak

A personal monthly money planner for Android. Plan your month, log expenses and income, and get reminders. It works fully offline.

- **Offline first:** all data stays on the phone. No server, no laptop needed.
- **Plan:** expected income plus a budget for each category. Copy last month's plan in one tap.
- **Log:** expenses and income with category, note and date. Tap a category tile to add quickly.
- **Dashboard:** balance, budget vs spent, a daily safe-spend amount and status for each category.
- **Gullak AI (optional):** chat about your money or get a full budget plan and apply it in one tap. It runs on Google Gemini's free tier, using your own API key from aistudio.google.com/apikey. A summary of your budget is sent to Gemini only when you ask something.
- **Notifications:** a daily reminder, a month-end planning nudge, and alerts at 80% and 100% of a budget.
- **Backup:** JSON backup and restore, plus CSV export that opens in Excel.

## Getting the APK

Every push to `main` triggers GitHub Actions. It builds a signed APK and publishes it under **Releases**.
To install, open the repo's Releases page on your phone and download the latest `Gullak.apk`.

The workflow needs two repo secrets: `KEYSTORE_BASE64` and `KEYSTORE_PASSWORD`. Every update must be signed with the same key, or Android will refuse to install it over the old version.

## Local development

To preview, serve `www/` with any static server. Push to `main` to get a new APK.
