# Household List setup

The app organizes the shared household list by category. Add categories from the overview, open one to add its items, and adjust quantities in the shared "Items to buy" list. Any empty category, including built-in categories, can be deleted using the discreet control revealed on hover or focus. Without Supabase settings, it stays in local-only mode and displays a setup reminder.

## Connect Supabase

1. Create a Supabase project.
2. Open [`supabase-setup.sql`](./supabase-setup.sql), copy its entire contents, and paste those SQL statements into the Supabase SQL Editor. Run the statements; don't enter the filename or its Markdown link. If you already set up the tables, run the updated SQL again to add category storage, the item quantity column, persistent category deletion, and its permissions.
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

This configuration deliberately allows anyone who can reach the app and its public Supabase endpoint to read and add categories, delete any empty category, add and remove items, and adjust item quantities. Do not put private information in this list. Anyone can change it; there is no sign-in or household-level access control.

The app shows a cached copy while offline and disables edits until the live connection returns, so offline changes cannot silently diverge between devices.
