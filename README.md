# Maybunga Rainforest Park (MRP)

[Open the park app](https://rent-ready-kohl.vercel.app/). Administrators and employees use the same Supabase database. The app requires a staff account and a connection to Supabase.

## Daily operations

- **Booking value** includes confirmed and completed bookings linked to customers in the directory. Archiving a booking or deleting its customer removes it from this total. Deleting a contact keeps the reservation, equipment allocation, and receipts. Collections reflect actual payments and refunds.
- In **Bookings**, select **New booking**. Choose a customer or enter a new contact, then add a facility, date, time, guests, equipment, and remarks. Use the booking reference to find, reschedule, or print it.
- **Calendar** has month, week, and day views. Pending and confirmed bookings reserve time and equipment. Back-to-back time slots are allowed. Older date-only reservations block the entire day until edited.
- In **Facilities**, administrators can set a standard price, guest limit per reservation, and exclusive or shared use. All nine facilities start as exclusive. Prices and guest limits are initially blank. Block dates for one facility or the whole park.
- **Equipment** tracks stock, damaged and missing quantities, assignments, and returns. A return releases equipment without cancelling the facility reservation.
- **Payments** records funds received outside the app. Copy the OR number and amount from the cashier’s receipt. For a new booking, the total paid includes the deposit. For later payments, record only the new amount. Blank amounts show **Not recorded**. Enter 0 or use **Mark unpaid** to confirm that nothing has been paid. Completing a booking leaves its payment status unchanged. Administrators can record refunds. Cancelling a booking does not issue a refund.
- **Reports** supports printing, PDF, and Excel. Bookings use event dates. Collections use Manila payment dates. Undated opening balances count toward paid amounts and are excluded from dated collections.
- **Admin panel** manages staff usernames, roles, access, and password resets for active username accounts. Deactivate an employee to remove park access while retaining their history. Real email accounts use email recovery.
- **Activity logs** shows changes to administrators. Staff can view the history of a specific booking in its details. Archived bookings can be restored.

## Development

Use Node.js and npm. Copy `.env.example` to `.env` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` for a development project. Keep service credentials out of browser code and version control.

```sh
npm ci
npm run dev
```

## Deployment

Apply pending SQL migrations in filename order, then deploy the `invite-employee` Edge Function and the frontend. Check the migration history before applying changes to an existing database. The employee function allows the production app origin. Use a matching allowed origin for a separate staging environment.

Vercel builds with `npm run build` and serves `dist`. Set the two public variables above in Vercel before building. Supabase Realtime publishes changes to `park_signal`. The app also refreshes while visible every 30 seconds and offers manual refresh.

See the [verification checklist](VERIFICATION.md).
