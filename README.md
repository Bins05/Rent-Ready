# Maybunga Rainforest Park (MRP)

[Open the park app](https://rent-ready-kohl.vercel.app/). Administrators and employees use the same Supabase database. The app requires a staff account and a connection to Supabase.

## Daily operations

- **Booking value** includes confirmed and completed bookings linked to customers in the directory. Archiving a booking or its customer removes it from this total. Archiving a contact keeps the reservation, equipment allocation, and receipts. Collections reflect actual payments and refunds.
- In **Bookings**, select **New booking**. Choose a customer or enter a new contact, then add a facility, date, time, guests, equipment, and remarks. Open **Details** to print a reservation slip with signature lines. Complete bookings after their scheduled end in Manila.
- **Calendar** has month, week, and day views. Select a red date to see the holiday name, location and classification. Holidays do not close facilities automatically. Pending and confirmed bookings reserve time and equipment. Back-to-back time slots are allowed. Older date-only reservations block the entire day until edited.
- **Block bookings** by selecting a day in Calendar and choosing **Block date** as an administrator. Choose the entire park or one facility. Leave both dates the same for a single day, or select the last closed day under **Through**. Staff can see the optional reason. **Partial** means some facilities are still open. Move or cancel overlapping pending and confirmed bookings before blocking. To remove a block, select the date and choose **Reopen** or **Reopen date range**. This removes the selected block for its full date range.
- **Bookings**, **Facilities**, and event reports share one event-date filter. It starts on **All dates**. Select a facility’s booking count to open its reservations. Guest totals exclude cancellations. Current counts exclude archived and test bookings.
- In **Facilities**, administrators can set a standard price, guest limit per reservation, and exclusive or shared use. Shared facilities can also have a combined limit on guests present at once. All nine facilities start as exclusive. Prices and guest limits are initially blank. Block dates for one facility or the whole park.
- **Equipment** tracks stock, damaged and missing quantities, assignments, and returns. A return releases equipment without cancelling the facility reservation. Rescheduling checks stock and reserves assigned equipment again.
- **Payments** records funds received outside the app. Copy the OR number and amount from the cashier’s receipt. For a new booking, the total paid includes the deposit. Each positive payment needs a unique OR. One initial receipt may cover both a deposit and a balance. For later payments, record only the new amount and its own OR. Refund references stay separate. Blank amounts show **Not recorded**. Enter 0 or use **Mark unpaid** to confirm that nothing has been paid. Completing a booking leaves its payment status unchanged. Administrators can record refunds. Cancelling a booking does not issue a refund.
- **Reports** supports printing, PDF, and Excel. The Facilities report groups recorded payments by the booking’s current facility and event date, including advance payments. Collections uses Manila payment dates and retains receipts for archived bookings. Undated opening balances count toward paid amounts and are excluded from dated collections.
- **Daily reconciliation** in Reports compares gross receipts and refunds to cashier totals for one Manila day. Enter 0 if none. Positive differences mean the system has a larger amount. Export the comparison before leaving. Entered cashier totals are temporary. **Outstanding** and **Archived balances** separate current and archived bookings.
- **Customers** lets staff edit a contact and review linked bookings, including archived reservations. Matching names and contact details are checked across the directory. Administrators can archive or restore contacts.
- **Settings** lets each user choose 5, 15, 30 or 60 minutes of inactivity before sign-out. The default is 15 minutes with a one-minute warning. Shared browser tabs use a last-interaction timestamp.
- **Admin panel** manages staff usernames, roles, access, and password resets for active username accounts. Deactivate an employee to remove park access while retaining their history. Real email accounts use email recovery.
- **Activity logs** shows changes to administrators. Staff can view the history of a specific booking in its details. Archived bookings can be restored.

## Optional Gmail booking slips

Sending starts off. Apply the booking email migration, then open **Settings → Booking emails → Manage Gmail** as an administrator. Enter the dedicated Gmail address, prepare the setup script and copy it into a new private Google Apps Script project owned by that account. Save, select **setup** and run it once. Review the Google permissions, then check the connection in MRP. The setup code is single-use and expires after 15 minutes. Keep the generated script private. Never put passwords or the generated code in Git, chat or a shared document.

The script runs every five minutes as the Gmail account that installed it. It checks the available recipient quota and processes up to eight slips per run. The worker key stays in Google user properties. Supabase stores its hash and a private queue. Connecting does not backfill existing bookings. New customer-facing changes to active records, including payments, reschedules and cancellations, queue a current PDF slip. Updates awaiting pickup merge into one message per booking. Training entries, archived records and customers without a valid email are skipped. If the address changes before pickup, review the new address and use **Bookings → Details → Email slip**.

Check **Bookings → Details** for the latest email status. **Sent** means the send call succeeded. Inbox delivery is unverified. PDF preparation retries up to three attempts. For **Failed** or **Check Gmail**, check the sending account before using **Resend slip**. A slip includes recorded payment references and the remaining balance when known. The cashier’s official receipt remains the proof of payment.

**Disconnect** revokes the worker and clears unsent jobs. A send already in progress can still complete. Remove the time trigger from Google Apps Script if retiring the account. To reconnect, use a fresh private script project.

## Development

Use Node.js and npm. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for a development project. Keep service credentials out of browser code and version control.

```sh
npm ci
npm run dev
```

### Calendar holidays

`js/holidays.js` includes recurring Philippine holidays and [Araw ng Pasig on July 2](https://pasigcity.gov.ph/news-and-releases/july-2-of-every-year-is-a-special-non-working-holiday-in-pasig-city-for-araw-ng-pasig-under-republic-act-12062-817). Check each year's proclamation for movable dates and exceptions. The current lists cover [2026](https://www.lawphil.net/executive/proc/proc2025/proc_1006_2025.html) and [2027](https://pco.gov.ph/news_releases/pbbm-declares-2027-regular-and-special-holidays/). Add separately announced dates such as the 2027 Eid holidays to `declared` when proclaimed, update `tests/holidays.test.js`, and redeploy.

## Deployment

Apply pending SQL migrations in filename order, then deploy the `invite-employee` Edge Function and the frontend. Check the migration history before applying changes to an existing database. The employee function allows the production app origin. Use a matching allowed origin for a separate staging environment.

Vercel builds with `npm run build` and serves `dist`. Set the two public variables above in Vercel before building. Supabase Realtime publishes changes to `park_signal`. The app also refreshes while visible every 30 seconds and offers manual refresh.

The Vercel browser policy allows API and Realtime connections to the configured Rent Ready project. When changing Supabase projects, update the HTTPS and WSS origins in `vercel.json` together with the public environment variables. Keep the allowed origins specific to that deployment.

## Staff data safeguards

- Send database values through Supabase client methods or typed function parameters. Keep SQL statements and database identifiers separate from form values. Booking and closure forms send only their expected fields.
- Enforce staff access in database policies and server functions. Keep administrator credentials on the server. Render saved text using `textContent` or escape it before including it in HTML text and quoted attributes.
- Run `npm run check` before deploying. Confirm the staff permissions and text handling tests still pass after any database or form changes.

See the [verification checklist](VERIFICATION.md).

## Park management guide

1. **Account security.** Open Settings → Authenticator, scan the QR on your own device, and verify a six-digit code. Supabase requires the second factor for park data once enrolled. Keep access to your authenticator. Use Sessions to disconnect another device from park data. An open tab checks access on refresh and periodically. New and reset passwords in the app need 14 varied characters or more, with a 72-byte maximum. Existing passwords stay valid.
2. **Reservations.** Drag an active booking to another calendar day or use Edit. Check facility hours in the timeline. The booking form supports up to 12 unpaid occurrences, daily or weekly. Each occurrence has its own payment record. Unpaid pending holds expire only when given an expiry time. Cancellation requires a reason. Use Facilities → Block dates for maintenance. Scan a slip QR to open the matching booking after staff sign-in. Files up to 2 MB are shared with active park staff, so limit uploads to necessary documents.
3. **Cashier operations.** Enter OR numbers exactly as issued. Add receipt images and review the ledger in booking details. Administrators can record refunds in Payments. Handle actual cash at the cashier. After checking all entries in Reports → Daily reconciliation, an administrator can close the day. Closing is final and blocks further receipts and refunds for that day. Test bookings reserve real slots and inventory but stay out of official totals. An administrator may flag them with a reason before closing. Archived receipts remain in historical reports.
4. **Dashboard and archives.** Switch between Upcoming, Balances and Recent in the Bookings panel. Select an entry to see its details. Settings → Widgets controls which lists, cards and charts appear. Balances and collection totals only include current bookings linked to active customers. Equipment shows today’s availability, with low stock first. To restore an archived record, open Bookings or Customers, choose Archive, then select Restore. Sync status indicates when to retry loading records.
5. **Equipment and staff.** In Equipment, check out assigned items, check them in, record damage and schedule maintenance. Review stock after repairs and adjust damaged quantities separately. In Admin panel → Team members, open Permissions for an employee. Choose which records they can change and optionally set their last working day in Manila time. Clear all four boxes for view-only access. Staff share the same operational data. Use Settings → Booking approval to require an administrator to confirm bookings.

### Deployment checks

- The app sign-in form counts recent attempts by network address. After three unsuccessful attempts it asks a question and after six it temporarily blocks attempts within the ten-minute window. Treat these client-reported outcomes as app telemetry. Use Supabase Auth logs for authoritative events. Configure Cloudflare Turnstile with the public `VITE_TURNSTILE_SITE_KEY` in Vercel and its corresponding secret only in Supabase Auth CAPTCHA settings. Test the pair together before enabling enforcement.
- Verify both scheduled jobs after migration. `mrp-hold-expiry` runs every minute. `mrp-daily-restore-check` runs at 02:00 Manila time. The latter retains seven days of business data snapshots inside the project, checks that rows can be decoded, and stores file versions separately. Check the most recent snapshot timestamp in `mrp_private.backups`. These snapshots exclude Auth accounts and credentials. Keep separate offsite backups for project loss. For recovery, validate the selected snapshot in an isolated copy before selectively restoring any rows.
- Use `npm run check` and `npm run build` for every update. Review Dependabot pull requests and the GitHub Actions results before merging.
