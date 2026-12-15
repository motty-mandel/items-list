# Household List setup

The app uses Supabase for one shared, real-time list. Without Supabase settings, it stays in local-only mode and displays a setup reminder.

## Connect Supabase

1. Create a Supabase project.
2. Open [`supabase-setup.sql`](./supabase-setup.sql), copy its entire contents, and paste those SQL statements into the Supabase SQL Editor. Run the statements; don't enter the filename or its Markdown link.
3. In the project settings, copy the **Project URL** and the **publishable key** (or legacy `anon` key). Put them in [`supabase-config.js`](./supabase-config.js):

   ```js
   window.HOUSEHOLD_SUPABASE_CONFIG = {
       url: "https://your-project.supabase.co",
       anonKey: "your-public-publishable-or-anon-key"
   };
   ```

   Never put a `service_role` or secret key in this file.

4. Host the files on HTTPS, then open the app on two devices to check that changes appear on both.

## Access note

This configuration deliberately allows anyone who can reach the app and its public Supabase endpoint to read, add, and remove items. Do not put private information in this list. Anyone can change it; there is no sign-in or household-level access control.

The app shows a cached copy while offline and disables edits until the live connection returns, so offline changes cannot silently diverge between devices.
