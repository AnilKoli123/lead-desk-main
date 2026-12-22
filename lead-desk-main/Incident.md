# Incidents

I used an AI assistant (Claude) to investigate these issues and suggest the code and tests. I applied the changes and ran the final tests.

**Final result:** `npm test` on Windows ran 10 tests: 10 passed, 0 failed (22 December 2026).

The six new tests are in `test/incidents.test.js`. They were also run against the original code in the AI workspace, using a temporary stand-in for Express, where all six failed.

## 1. Late-night leads missing from the daily summary

- **Reported problem:** Leads arriving late at night were missing from the next morning's summary.
- **Investigation:** Checked the date range in `digestWindow` with a UTC clock.
- **Root cause:** The start time had no timezone. On a UTC server, the day began at 05:30 IST.
- **Files:** `server/lib/digest.js`
- **Fix:** Added `+05:30` to the start time.
- **Regression test:** Test 1 checks that the window starts at IST midnight.
- **Result:** Passed.

## 2. "Leads today" counter resets to zero

- **Reported problem:** The counter sometimes dropped to zero on the live site.
- **Investigation:** Read the counter code and the production notes in the README.
- **Root cause:** Each server copy kept its own count in memory, which was lost when the copy shut down.
- **Files:** `server/app.js` (`/api/stats`, `POST /api/leads`)
- **Fix:** The count now comes from the database, starting at IST midnight.
- **Regression test:** Test 2 checks that a lead saved elsewhere is counted.
- **Result:** Passed.

## 3. Slow leads list

- **Reported problem:** The list took several seconds with a few hundred leads.
- **Investigation:** Read the queries used by `GET /api/leads`.
- **Root cause:** Two extra database queries ran for every lead.
- **Files:** `server/app.js`, `server/migrations/004_notes_index.sql`
- **Fix:** Used one query for the list and added an index on `notes.lead_id`.
- **Regression test:** Test 3 checks that the query count does not grow per lead.
- **Result:** Passed.

## 4. Managers could see other teams' leads

- **Reported problem:** A sales manager could see Accounts leads.
- **Investigation:** Read the access rules and the lead routes.
- **Root cause:** Managers had no team filter. The detail and add-note routes had no access check.
- **Files:** `server/lib/access.js`, `server/app.js`
- **Fix:** Filtered managers by team and applied the same rule to list, detail and add-note.
- **Regression test:** Test 4 checks all three routes.
- **Result:** Passed.

## 5. Lead notes appeared empty

- **Reported problem:** Notes appeared empty after a database migration.
- **Investigation:** Migrated a test database containing an old note.
- **Root cause:** Migration 003 used `IS NOT NULL` instead of `IS NULL`, so nothing was copied. The text was still in `body`.
- **Files:** `server/migrations/005_notes_backfill.sql`, `server/seed.js`
- **Fix:** A new migration copies `body` into `content`. The seed script now fills both.
- **Regression test:** Test 5 checks that an old note keeps its text.
- **Result:** Passed.

## 6. Duplicate leads and thank-you messages

- **Reported problem:** Some people got two messages and appeared twice.
- **Investigation:** Read the enquiry form and `POST /api/leads`.
- **Root cause:** `submission_id` was never checked, and the Send button stayed enabled.
- **Files:** `server/app.js`, `web/src/EnquiryForm.jsx`, `server/migrations/006_unique_submission.sql`
- **Fix:** Made `submission_id` unique, saved the lead before emailing, and disabled Send while sending.
- **Regression test:** Test 6 sends the same request twice at once.
- **Result:** Passed.

## Known limitations

- There is no real login; the `x-user-id` header is trusted.
- `/api/internal/digest` needs no sign-in and returns lead emails.
- A failed thank-you email is logged but not retried.
