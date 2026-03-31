# Email Triage

A Google Apps Script that runs every 8 hours, reads your Gmail inbox, and uses
Gemini (via Vertex AI) to automatically star emails that need your attention —
and creates draft replies for emails that need a response.

---

## What it does

- Fetches emails from the last 8 hours on a schedule
- Skips obvious noise (OTPs, notifications, newsletters) locally — no LLM cost
- Sends the rest to Gemini for classification
- Stars emails that are important (require action, reply, or scheduling)
- Creates a draft reply in the same thread for emails that need a response
- Logs failed calls and stores them for debugging

The result: instead of scanning 100 emails a day, you open Gmail and check only
the starred ones.

---

## Files

| File | Purpose |
|---|---|
| `Code.gs` | The entire script — paste this into Apps Script |
| `SETUP.md` | Step-by-step setup guide from zero |
| `README.md` | This file |

---

## Quick start

See `SETUP.md` for the full walkthrough. The short version:

1. Create a new GCP project and enable Vertex AI API
2. Go to [script.google.com](https://script.google.com) → New project
3. Paste `Code.gs` contents, set your `GCP_PROJECT_ID` at the top
4. Link the script to your GCP project, add Vertex AI as an Advanced Service
5. Run once to authorize, then set a time-based trigger for every 8 hours

---

## Configuration

All settings are at the top of `Code.gs`:

```javascript
const GCP_PROJECT_ID = 'your-gcp-project-id';  // your GCP project
const GCP_REGION     = 'us-central1';
const MODEL_NAME     = 'gemini-3.1-flash-lite-preview';
const LOOKBACK_HOURS = 8;    // how far back each run looks
const MAX_EMAILS_PER_RUN = 100;
const MAX_BODY_CHARS = 1500;  // email body characters sent to LLM
```

**Skip rules** — emails matching these never reach the LLM:
```javascript
const SKIP_SUBJECT_CONTAINS = [
  'sign in to',
  'your verification code',
  // add your own...
];

const SKIP_FROM_CONTAINS = [
  'noreply@',
  'no-reply@',
  // add your own...
];
```

---

## Customizing the prompt

The classification logic lives in the `buildPrompt()` function in `Code.gs`.
You can edit it freely to match your needs. For example:

- Change what counts as "important" for your inbox
- Update the availability window for scheduling (currently Mon-Thu 11AM-4PM CST)
- Change the sign-off name
- Add context about your role or preferences so the draft replies are more relevant

```javascript
function buildPrompt(subject, from, body) {
  return `You are an email importance classifier and reply drafter...
  
  // ← edit the rules here to match your situation
  `;
}
```

The model expects a strict JSON response — keep the output format intact:
```json
{
  "important": true,
  "reason": "one sentence",
  "needs_reply": true,
  "draft_reply": "draft text or null"
}
```

---

## Debug functions

Run any of these manually from the Apps Script editor:

| Function | What it does |
|---|---|
| `dryRun()` | Shows what would be starred/drafted without doing anything |
| `showFailedEmails()` | Prints emails where the Vertex AI call failed |
| `clearFailedEmails()` | Clears the failure log |
| `resetLastRun()` | Resets timestamp so next run looks back `LOOKBACK_HOURS` |

---

## Cost

Using `gemini-3.1-flash-lite-preview` at ~150 emails/day: approximately **$0.01/day**.
Well within the $300 GCP free credit period for new accounts.
