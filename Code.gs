// =============================================================================
// EMAIL TRIAGE — Auto-star important emails using Vertex AI (Gemini)
// Runs on a schedule (every 8 hours) via Apps Script time-based trigger.
// =============================================================================


// ── CONFIG ────────────────────────────────────────────────────────────────────

const GCP_PROJECT_ID = 'your-gcp-project-id';   // ← change this
const GCP_REGION     = 'us-central1';
const MODEL_NAME     = 'gemini-3.1-flash-lite-preview';

// How many hours back to look on each run (should match your trigger interval)
const LOOKBACK_HOURS = 8;

// Max emails to process per run (safety cap — avoids runaway API costs)
const MAX_EMAILS_PER_RUN = 100;

// Max characters of email body sent to the LLM (keeps tokens low)
const MAX_BODY_CHARS = 1500;


// ── SKIP RULES ────────────────────────────────────────────────────────────────
// Emails matching ANY of these rules are skipped entirely — no LLM call made.
// Add new strings freely; matching is case-insensitive substring/prefix check.

const SKIP_SUBJECT_CONTAINS = [
  'sign in to',
  'your verification code',
  'your otp',
  'otp:',
  'confirm your email',
  'email confirmation',
  'verify your email',
  'activate your account',
  'password reset',
  'unsubscribe',
];

const SKIP_FROM_CONTAINS = [
  'noreply@',
  'no-reply@',
  'donotreply@',
  'notifications@',
  'mailer@',
  'bounce@',
  'automated@',
];

// Regex patterns applied to subject (case-insensitive)
// Example: 6-digit OTP codes like "[123456]" or "Code: 123456"
const SKIP_SUBJECT_REGEX = [
  /\b\d{6}\b/,          // any standalone 6-digit number (OTP)
  /\[?\d{4,8}\]?/,      // 4-8 digit codes in optional brackets
];


// ── SKIP LOGIC ────────────────────────────────────────────────────────────────

/**
 * Returns true if this email should be skipped without calling the LLM.
 * @param {GoogleAppsScript.Gmail.GmailMessage} message
 * @returns {boolean}
 */
function shouldSkip(message) {
  const subject = message.getSubject().toLowerCase();
  const from    = message.getFrom().toLowerCase();

  for (const pattern of SKIP_SUBJECT_CONTAINS) {
    if (subject.includes(pattern)) return true;
  }

  for (const pattern of SKIP_FROM_CONTAINS) {
    if (from.includes(pattern)) return true;
  }

  for (const regex of SKIP_SUBJECT_REGEX) {
    if (regex.test(subject)) return true;
  }

  return false;
}


// ── EMAIL BODY EXTRACTION ─────────────────────────────────────────────────────

/**
 * Returns the best available plain text body for a message.
 * Prefers the plain text part; falls back to HTML with tags stripped.
 * @param {GoogleAppsScript.Gmail.GmailMessage} message
 * @returns {string}
 */
function getEmailBody(message) {
  const plain = message.getPlainBody();
  if (plain && plain.trim().length > 0) {
    return plain.substring(0, MAX_BODY_CHARS);
  }

  // HTML-only email — strip tags to get readable text
  const html = message.getBody();
  if (!html) return '';

  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .substring(0, MAX_BODY_CHARS);
}


// ── VERTEX AI ─────────────────────────────────────────────────────────────────

/**
 * Builds the classification prompt for a single email.
 * @param {string} subject
 * @param {string} from
 * @param {string} body  (already truncated)
 * @returns {string}
 */
function buildPrompt(subject, from, body) {
  return `You are an email importance classifier and reply drafter. Analyze the email below.

Reply ONLY with valid JSON — no explanation, no markdown, no extra text:
{
  "important": true or false,
  "reason": "<one short sentence explaining why>",
  "needs_reply": true or false,
  "draft_reply": "<a professional draft reply, or null if needs_reply is false>"
}

An email IS important if it:
- Requires a reply from me
- Is waiting for my response or action
- Schedules or requests a meeting or call
- Contains time-sensitive information I need to act on
- Is a direct personal message needing attention

An email is NOT important if it is:
- Marketing, newsletter, or promotional
- Automated notification or system alert
- Social media update or digest
- Shipping/order/receipt confirmation
- General FYI with no action needed

Set needs_reply to true only if the email is directly asking me a question,
requesting a response, or needs me to confirm/schedule something.

When drafting a reply:
- Be professional but concise
- If the email involves scheduling a call, meeting, or interview, mention that
  I am available Monday through Thursday, 11 AM to 4 PM CST
- Do not invent specific details not present in the email
- Sign off as "Siddharth"

Email:
From: ${from}
Subject: ${subject}
Body: ${body}`;
}

/**
 * Calls Vertex AI Gemini and returns parsed JSON result.
 * Returns null if the call fails or response is unparseable.
 * @param {string} prompt
 * @returns {{important: boolean, reason: string} | null}
 */
function classifyWithVertexAI(prompt) {
  const model = `projects/${GCP_PROJECT_ID}/locations/${GCP_REGION}/publishers/google/models/${MODEL_NAME}`;

  const payload = {
    contents: [{
      role: 'user',
      parts: [{ text: prompt }]
    }],
    generationConfig: {
      temperature: 0.1,
      maxOutputTokens: 2000,
      responseMimeType: 'application/json',
    }
  };

  try {
    const response = VertexAI.Endpoints.generateContent(payload, model);
    const text = response?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) {
      Logger.log(`[Vertex AI error] Empty response: ${JSON.stringify(response)}`);
      return null;
    }

    // Strip markdown code fences if model wraps response anyway
    const cleaned = text.replace(/```json|```/g, '').trim();
    return JSON.parse(cleaned);
  } catch (e) {
    Logger.log(`[Vertex AI error] ${e.message} | Details: ${JSON.stringify(e)}`);
    return null;
  }
}


// ── STATE ─────────────────────────────────────────────────────────────────────

/**
 * Returns the ISO timestamp of the last successful run,
 * or a timestamp LOOKBACK_HOURS ago if this is the first run.
 * @returns {Date}
 */
function getLastRunTime() {
  const stored = PropertiesService.getScriptProperties().getProperty('LAST_RUN');
  if (stored) return new Date(stored);

  // First run — look back LOOKBACK_HOURS
  const fallback = new Date();
  fallback.setHours(fallback.getHours() - LOOKBACK_HOURS);
  return fallback;
}

/**
 * Saves the current time as the last run timestamp.
 */
function saveLastRunTime() {
  PropertiesService.getScriptProperties().setProperty('LAST_RUN', new Date().toISOString());
}

/**
 * Appends a failed email entry to the FAILED_EMAILS script property (JSON array).
 * @param {string} messageId
 * @param {string} subject
 * @param {string} reason
 */
function recordFailure(messageId, subject, reason) {
  const raw = PropertiesService.getScriptProperties().getProperty('FAILED_EMAILS') || '[]';
  const failures = JSON.parse(raw);
  failures.push({
    id: messageId,
    subject: subject,
    reason: reason,
    at: new Date().toISOString(),
  });
  // Keep only last 100 failures to avoid hitting property size limits
  const trimmed = failures.slice(-100);
  PropertiesService.getScriptProperties().setProperty('FAILED_EMAILS', JSON.stringify(trimmed));
}


// ── MAIN ──────────────────────────────────────────────────────────────────────

/**
 * Main entry point — called by the time-based trigger every 8 hours.
 * Fetches recent unread emails, skips noise, classifies the rest with Gemini,
 * and stars emails that are important.
 */
function triageEmails() {
  const runStart = new Date();
  const lastRun  = getLastRunTime();

  // Gmail search: unread emails received after last run
  // "after:" in Gmail search accepts Unix epoch seconds
  const afterEpoch = Math.floor(lastRun.getTime() / 1000);
  const query = `after:${afterEpoch}`;

  Logger.log(`[triageEmails] Running at ${runStart.toISOString()}`);
  Logger.log(`[triageEmails] Fetching emails after ${lastRun.toISOString()} (query: ${query})`);

  const threads = GmailApp.search(query, 0, MAX_EMAILS_PER_RUN);
  Logger.log(`[triageEmails] Found ${threads.length} thread(s)`);

  let skipped = 0, starred = 0, notImportant = 0, failed = 0;

  for (const thread of threads) {
    // Process only the first (most recent) message in each thread
    const message = thread.getMessages()[0];

    // ── Skip rules (free, no LLM) ──────────────────────────────────────────
    if (shouldSkip(message)) {
      skipped++;
      continue;
    }

    const subject = message.getSubject();
    const from    = message.getFrom();
    const body    = getEmailBody(message);

    // ── Vertex AI classification ───────────────────────────────────────────
    const prompt = buildPrompt(subject, from, body);
    const result = classifyWithVertexAI(prompt);

    if (result === null) {
      // LLM call failed — record for debugging, do not star
      recordFailure(message.getId(), subject, 'Vertex AI call failed or returned unparseable response');
      failed++;
      Logger.log(`[FAILED] ${subject}`);
      continue;
    }

    if (result.important === true) {
      message.star();
      starred++;
      Logger.log(`[STARRED] ${subject} — ${result.reason}`);
    } else {
      notImportant++;
      Logger.log(`[SKIP] ${subject} — ${result.reason}`);
    }

    if (result.needs_reply === true && result.draft_reply) {
      message.createDraftReply(result.draft_reply);
      Logger.log(`[DRAFT CREATED] ${subject}`);
    }
  }

  // Save run time only after successful completion
  saveLastRunTime();

  Logger.log(
    `[triageEmails] Done — starred: ${starred}, not important: ${notImportant}, ` +
    `skipped (rules): ${skipped}, failed: ${failed}`
  );
}


// ── DEBUG HELPERS ─────────────────────────────────────────────────────────────
// Run these manually from the Apps Script editor to inspect state.

/** Logs all failed email records stored in script properties. */
function showFailedEmails() {
  const raw = PropertiesService.getScriptProperties().getProperty('FAILED_EMAILS') || '[]';
  Logger.log(raw);
}

/** Clears the failed emails log. */
function clearFailedEmails() {
  PropertiesService.getScriptProperties().deleteProperty('FAILED_EMAILS');
  Logger.log('Cleared FAILED_EMAILS.');
}

/** Resets the last run timestamp (next trigger run will look back LOOKBACK_HOURS). */
function resetLastRun() {
  PropertiesService.getScriptProperties().deleteProperty('LAST_RUN');
  Logger.log('LAST_RUN reset. Next run will look back ' + LOOKBACK_HOURS + ' hours.');
}

/** Dry-run: logs what would be starred without actually starring anything. */
function dryRun() {
  const lastRun    = getLastRunTime();
  const afterEpoch = Math.floor(lastRun.getTime() / 1000);
  const threads    = GmailApp.search(`after:${afterEpoch}`, 0, MAX_EMAILS_PER_RUN);

  Logger.log(`[dryRun] ${threads.length} thread(s) found`);

  for (const thread of threads) {
    const message = thread.getMessages()[0];
    if (shouldSkip(message)) {
      Logger.log(`[SKIP-RULE] ${message.getSubject()}`);
      continue;
    }

    const prompt = buildPrompt(
      message.getSubject(),
      message.getFrom(),
      getEmailBody(message)
    );
    const result = classifyWithVertexAI(prompt);

    if (result === null) {
      Logger.log(`[FAILED] ${message.getSubject()}`);
    } else if (result.important) {
      Logger.log(`[WOULD STAR] ${message.getSubject()} — ${result.reason}${result.needs_reply ? ' | WOULD CREATE DRAFT' : ''}`);
    } else {
      Logger.log(`[WOULD SKIP] ${message.getSubject()} — ${result.reason}`);
    }
  }
}
