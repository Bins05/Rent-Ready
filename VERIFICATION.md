# MRP verification checklist

## Local checks

Run `npm ci`, `npm run check`, and `npm run build`. The Node tests cover the calendar, payments, equipment availability, Manila reporting dates, and staff totals.

The test suite builds a disposable PostgreSQL database in memory with PGlite. It runs the migrations, checks table policies and grants, and executes the booking and payment tests with simulated staff identities. It never connects to the hosted project. Supabase Auth, the Edge Function, and the production configuration need separate verification.

For a separate staging check, apply the migration chain to an isolated test database with Supabase Auth. Run the SQL checks with a test connection that can create the fixture users and switch to the authenticated role.

```sh
psql "$TEST_DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/operations.sql
```

The SQL script rolls back its fixtures. It checks duplicate submissions, scheduling conflicts, adjacent bookings, stock limits, payments, refund permissions, closures, history, and staff deactivation. Use a disposable database since sequences may still advance on rollback.

## Staging checks

1. Sign in as an administrator and an employee in separate sessions. Check that only the administrator sees staff controls, activity logs, and financial reports.
2. Create a booking with a customer, equipment, deposit, and OR number. Check its reference and balance in both sessions. Compare month, week, and day views on mobile and desktop. On a phone, navigate from December to January in both themes. Check that January 1 keeps its solid red circle and Holiday label when selected. Tap it to verify New Year’s Day and check that availability still follows the park’s closure schedule.
3. Try an overlapping reservation at an exclusive facility. Reschedule to an open slot. Confirm the other session updates and a stale edit cannot overwrite the change.
4. Record a second payment and an administrator refund. Verify the ledger, outstanding balance, staff totals, print preview, PDF, and Excel exports.
5. Return equipment and check availability. Complete or cancel the booking, archive it, and restore it.
6. Use a disposable username account to check password reset, deactivation, and reactivation. Verify the activity history is preserved.

7. Verify duplicate or missing OR numbers are refused on positive payments. Confirm a split initial payment counts once and a refund retains the original OR.
8. Try completing a future booking. Check a midnight end, a shared guest limit across back-to-back slots, and rescheduling returned gear when stock is unavailable.
9. Edit and archive a customer, check Booking value and the archived history, then restore. Compare current and archived balances. Check the daily comparison with equal and unequal totals.
10. Simulate an unavailable receipts table. Verify that totals are withheld until retry succeeds. Check the inactivity warning over an open form, continue once, and then allow the session to expire.
