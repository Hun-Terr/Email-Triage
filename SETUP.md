# Email Triage — Setup Guide

This guide walks you through everything from zero: creating a new GCP project,
setting up Apps Script, pasting the code, and scheduling it to run automatically.

---

## What you need before starting

- A Google account (the Gmail account you want to triage)
- A browser — everything is done in the browser, no local tools needed

---

## Step 1 — Create a new GCP project

This project will be dedicated to email triage. All Vertex AI charges will appear
here separately from your other projects.

1. Go to https://console.cloud.google.com
2. Click the project dropdown at the top → **New Project**
3. Name it something like `email-triage`
4. Click **Create**
5. Wait ~30 seconds, then select the new project from the dropdown
6. Note down the **Project ID** (shown on the project dashboard, looks like `email-triage-123456`)
   — you will need this later

---

## Step 2 — Enable billing on the new project

Vertex AI requires billing to be enabled, even if you are using free credits.

1. In GCP Console, go to **Billing** (search for it in the top search bar)
2. Click **Link a billing account**
3. Select your existing billing account (the one with your $300 credits)
4. Click **Set account**

Your $300 credits are shared across all projects linked to the same billing account,
so this project will draw from the same credit pool.

---

## Step 3 — Enable the Vertex AI API

1. In GCP Console, search for **Vertex AI API** in the top search bar
2. Click on it → click **Enable**
3. Wait for it to activate (takes about 30 seconds)

---

## Step 4 — Create the Apps Script project

1. Go to https://script.google.com
2. Click **New project** (top left)
3. Click **Untitled project** at the top → rename it to `email-triage`

You will see a code editor with one file called `Code.gs` and some placeholder code.

---

## Step 5 — Paste the code

1. Select all the placeholder code in `Code.gs` and delete it
2. Open the `Code.gs` file from this repository
3. Copy the entire contents and paste it into the editor
4. Find this line near the top:
   ```javascript
   const GCP_PROJECT_ID = 'your-gcp-project-id';
   ```
5. Replace `your-gcp-project-id` with the Project ID you noted in Step 1
   Example: `const GCP_PROJECT_ID = 'email-triage-123456';`
6. Click **Save** (Ctrl+S or the floppy disk icon)

---

## Step 6 — Configure the OAuth consent screen

Before you can link Apps Script to your GCP project, Google requires the project
to have an OAuth consent screen configured. This is a one-time formality — since
this is a personal script, it stays in Testing mode and never goes through any
Google review process.

1. In GCP Console, search for **Google Auth Platform** in the top search bar and open it
   (you may also find it under APIs & Services → OAuth consent screen)
2. Click **Get Started**
3. Fill in the following:
   - **App name**: `email-triage` (or anything you like)
   - **User support email**: your Gmail address
4. Click **Next**
5. Under **Audience**, select **External** — this is required even for personal scripts
   (Internal is only available for Google Workspace organization accounts)
6. Click **Next**
7. **Contact email**: your Gmail address
8. Click **Next** → agree to the Google API Services User Data Policy → click **Continue** → **Create**
9. After creation, click **Audience** in the left menu
10. Under **Test users**, click **Add users**
11. Enter your own Gmail address → click **Save**

Your app is now in Testing mode — only you can use it, no Google review needed.

---

## Step 7 — Link the Apps Script project to your GCP project

This is what makes Vertex AI charges go to your GCP project (and use your credits).

1. In the Apps Script editor, click the **gear icon** (Project Settings) on the left sidebar
2. Scroll down to **Google Cloud Platform (GCP) Project**
3. Click **Change project**
4. Enter your GCP **Project Number** (not the Project ID — find it on the GCP dashboard
   under Project info, it is a plain number like `123456789012`)
5. Click **Set project**

---

## Step 8 — Enable the Vertex AI Advanced Service

1. In the Apps Script editor, click the **Editor icon** (`< >`) on the left sidebar
2. In the left panel, find the **Services** section
3. Click the **`+` (Add a service)** button next to Services
4. Scroll through the list and find **Vertex AI API**
5. Click **Add**

The Vertex AI service is now available in your script. Since you already enabled
the Vertex AI API in GCP Console (Step 3), no further action is needed.

---

## Step 9 — Authorize the script

The script needs permission to read your Gmail and call Vertex AI.
You grant this by running it once manually.

1. In the Apps Script editor, make sure `triageEmails` is selected in the function
   dropdown (top toolbar, next to the Run button)
2. Click **Run**
3. A dialog will appear: **Authorization required** → click **Review permissions**
4. Choose your Google account
5. You may see a warning "Google hasn't verified this app" — click **Advanced** →
   **Go to email-triage (unsafe)** (this is your own script, it is safe)
6. Review the permissions (Gmail read/write, Vertex AI) → click **Allow**
7. The script will run once. Check the **Execution log** at the bottom to confirm
   it ran without errors.

---

## Step 10 — Set up the automatic trigger

1. In the Apps Script editor, click **Triggers** on the left sidebar
   (it looks like an alarm clock / timer icon)
2. At the **bottom right** of the Triggers page, click **Add Trigger**
3. Configure it:
   - **Choose which function to run**: `triageEmails`
   - **Choose which deployment should run**: `Head`
   - **Select event source**: `Time-driven`
   - **Select type of time based trigger**: `Hours timer`
   - **Select hour interval**: `Every 8 hours`
4. Click **Save**
5. You may be asked to authorize again — follow the same steps as Step 9

The trigger is now active. It will run `triageEmails` automatically every 8 hours.

Note: Apps Script does not guarantee the trigger fires at an exact time — it picks
a consistent time within the selected interval window and keeps that timing stable.

---

## Step 11 — Customize skip rules (optional)

Open `Code.gs` and find the `SKIP_SUBJECT_CONTAINS` and `SKIP_FROM_CONTAINS` arrays
near the top. Add any subjects or senders you want to always skip without calling
the LLM. For example:

```javascript
const SKIP_SUBJECT_CONTAINS = [
  'sign in to',
  'your verification code',
  'Sign in to Indeed with Code',   // ← add your own here
  'GitHub notification',
];
```

Save after editing. Changes take effect on the next trigger run.

---

## How to monitor it

**View logs:**
1. In the Apps Script editor, click **Executions** (play button icon) on the left sidebar
2. Click any execution to see its log output
3. You will see lines like:
   - `[STARRED] Interview follow-up — requires a reply from you`
   - `[SKIP] LinkedIn weekly digest — marketing newsletter`
   - `[SKIP-RULE] Sign in to Indeed with Code`

**View failed emails:**
1. In the editor, select `showFailedEmails` from the function dropdown
2. Click **Run**
3. Check the Execution log — it will print all emails where the Vertex AI call failed

**Clear failed emails log:**
- Run `clearFailedEmails` the same way

**Test without starring anything:**
- Run `dryRun` — it logs what would be starred without actually doing it

**Reset the last run timestamp:**
- Run `resetLastRun` — the next trigger run will look back 8 hours from that point

---

## Troubleshooting

**"Exception: You do not have permission to call VertexAI"**
- Make sure you completed Steps 6 and 7 (linking GCP project and enabling Advanced Service)
- Re-run the authorization flow (Step 8)

**"Exception: Vertex AI API has not been used in project..."**
- Go back to GCP Console and confirm the Vertex AI API is enabled (Step 3)

**"No emails found" even though you have unread emails**
- Run `resetLastRun` then run `triageEmails` again
- Check that the Gmail search query is correct in the execution log

**Script runs but nothing gets starred**
- Run `dryRun` to see what the LLM is deciding and why
- Check if your emails are matching skip rules unintentionally

**Billing / credits**
- Go to GCP Console → Billing → Credits to see your $300 credit balance
- Go to Billing → Reports → filter by project `email-triage` to see this project's spend

---

## Cost expectation

Using `gemini-3.1-flash-lite-preview` at ~150 emails/day:
- Input: ~400 tokens/email × 150 = 60,000 tokens/day
- Output: ~50 tokens/email × 150 = 7,500 tokens/day
- Cost: approximately **$0.01/day** or **~$3/year**
- Well within the $300 free credit period

---

## Summary of what runs where

| Component | Where it lives |
|---|---|
| Your code | Apps Script (script.google.com) |
| Schedule/trigger | Apps Script (built-in) |
| LLM (Gemini) | Vertex AI on your GCP project |
| Gmail read/star | Apps Script GmailApp (native) |
| State (last run, failures) | Apps Script PropertiesService (built-in) |
| Cost tracking | GCP Billing → filter by project |
