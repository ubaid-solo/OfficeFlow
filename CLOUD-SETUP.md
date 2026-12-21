# OfficeFlow Cloud rollout

This cloud version uses the dedicated Supabase OfficeFlow project. The backend schema and public client configuration are installed. Before personal account activation, set the hosted Auth Site URL and Redirect URLs exactly as described below. The application requires a verified account and never sends workspace data until sign-in succeeds.

## Free plan
Use a dedicated Supabase **Free** project. No paid plan or add-on is required
for ordinary personal use within the quota. At preparation time the free tier
offers 500 MB database and 1 GB object storage; inactive free projects may pause.
Monitor quota and keep regular exports. No automatic billing upgrade is needed.

## Backend configuration
1. Create a dedicated Supabase Free project in your account.
2. Apply `supabase/migrations/202612210001_officeflow.sql` as an administrator.
3. In Authentication settings enable email/password sign-in, set Site URL and
   allowed redirect URL to `https://ubaid-solo.github.io/OfficeFlow/`.
   Keep email confirmations enabled and create your own account. If this is a
   personal-only application, disable new account registrations once your
   account is created. Supabase built-in SMTP has restricted delivery/rate
   limits; inspect confirmation delivery before release.
4. Use **Create account** on OfficeFlow to register a display username, email, and unique password of at least 12 characters, then confirm the email. Sign in using the email address. For personal use, disable new registrations in Supabase after the owner account is verified. Set the Auth provider minimum password length to 12 where available.
5. Set only the project URL and **public publishable key** in
   `cloud-config.js`. Never put a service-role key, database password,
   personal password, or other secret in the GitHub repository.
6. Run the real-service tests below using two accounts, including anonymous
   direct backend requests and authenticated cross-account attempts. Confirm
   all access controls from the backend, not just the login screen.
7. Deploy the verified cloud changes. The existing GitHub Pages deployment will publish
   automatically from main.

## Security and synchronization
Only authenticated accounts can read/write their own workspace row via
Postgres Row Level Security. The object bucket is private; storage permissions
require the user's ID as the first path segment. Attachment downloads require
the user's session. The frontend uses the official Supabase JS SDK at version
2.120.1, loaded with Subresource Integrity; the SDK hash was verified against
the official npm tarball. Cloud state is held in memory, not the old local
workspace key. Supabase manages the browser's login session. Sign out on
shared devices. This is not end-to-end encryption: trusted project
administrators and the service provider may have data access.

Workspace saves use a revision filter to prevent stale devices silently
overwriting each other. The app polls when visible, refreshes on focus and
retries after network recovery. An unsynced or conflicting version is kept in
memory and can be exported; resolve a conflict by exporting the local version
before explicitly reloading cloud state. Offline editing is not durable until
the cloud save succeeds. The app warns when leaving with pending changes.
File attachments are capped at 50 MB each, subject to total storage quota.

## Existing local data
After signing in, use **Import previous local workspace** on the same browser
if the old data is present, or export a JSON backup from an old OfficeFlow
instance and import it here. The operation asks before replacing the signed-in
cloud workspace. All referenced attachments must be available and are uploaded
under new IDs. Old local records remain untouched for recovery.

## Real-service release test
- Confirm anonymous requests cannot fetch workspace rows or file objects.
- Create accounts A and B. As A create a project, task, article, research
  note with attachment, audit entry and strategy. As B verify data and storage
  isolation including direct queries using A's workspace and object path.
- Sign in as A on a second device. Confirm all records and the attachment.
- Edit on one device then attempt a stale save on the other; ensure conflict
  is exposed without silently overwriting the current cloud revision.
- Test sign out, email confirmation, password reset, backup export/import,
  and browser refresh; ensure sign-out hides/removes rendered account data.
- Inspect database and storage policy configuration for unexpected grants.
- Verify a clean deployment with the real public configuration.

## Tests before backend setup
JavaScript syntax and mocked browser DOM/controller tests passed. These cover
login gate, workspace writes, cross-device read, simulated account and private
file isolation, optimistic conflict and sign-out. These mocks do **not** prove
the actual backend's policies, auth email flow or deployed cloud behavior.

## Hosted verification after project transfer

The dedicated project is active in the separate OfficeFlow Free organization. Workspace RLS and private storage policies were inspected on the hosted database; the anonymous Data API denied access (401), a rolled-back transaction simulated two authenticated identities and asserted workspace isolation, and the security advisor returned no lints. Actual Auth signup/confirmation, authenticated file upload/download, and multi-device tests still require the owner's account to be activated. The browser mock tests are not a substitute for those checks.
