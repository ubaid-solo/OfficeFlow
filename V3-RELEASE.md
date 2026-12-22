# OfficeFlow V3

OfficeFlow V3 upgrades the existing authenticated personal workspace without replacing its Supabase database or its private attachment bucket. Older workspaces are normalized in the browser on load, and the first subsequent edit saves the backwards-compatible V4 JSON workspace format. Preserve your V2 export before importing workspaces.

## Features
- Dashboard and Projects, My Day, global search (Ctrl/Cmd+K), quick task (Ctrl/Cmd+Shift+N), responsive project views, readable type, light/dark/system theme, profile settings.
- Task board and list, optional four columns, filters and ordering, recurring tasks, checklists, tags, estimates, dependency warnings, timers, duplication, project moves and ordering.
- Three-column and detailed content production workflows, target keywords, search intent, publication dates, document and image URLs, attachments and internal link notes.
- Project overview, file manager with text/raster image preview and downloads, research categorization/pinning, competitor comparison, formatted Markdown note read view, audit review dates/evidence, strategy goals/KPIs/milestones, record-to-task conversion.
- Month/week/day calendar, drag date rescheduling where mouse drag is available; status/date form controls on touch devices. In-app due and overdue reminders.
- Manual SEO metrics and Search Console CSV parsing for Dates/Queries/Pages, recent daily comparison, manual keyword position history, CSV export.
- Report period/project filters and HTML/CSV/print-to-PDF exports.
- Archive, recoverable Trash, explicit permanent deletion, backup selection/import as copies, available-file/metadata export.
- Conservative field/record-level three-way reconciliation of edits from multiple devices, encrypted browser draft recovery, explicit conflict handling. The server still stores a single JSON workspace per authenticated account using revision-based compare-and-swap. Draft encryption uses a non-exportable key in the same browser profile; it does not protect from an attacker controlling that profile. New uploads require connectivity. Email/push notifications and external automatic rank tracking are not provided.

## Hosted Auth
Public signup is hidden in the personal OfficeFlow interface because the owner already has a confirmed account. The **server's** Allow new users to sign up setting and Auth Site URL / Redirect URLs are Supabase Dashboard settings, not frontend flags. Disable server signup and use https://ubaid-solo.github.io/OfficeFlow/ for both URL settings. Preserve the owner account. The published configuration contains only a public publishable key, not a service role key or user password.

## Test scope
The mocked browser integration test covers login gates, account isolation, cross-device reads, private file access, task creation, recurrence, checklist, tag, trash restoration, searches, calendar, SEO CSV parser and manual entry, reports, theme, distinct-record merge and overlapping edit conflict behavior. The existing hosted Supabase RLS and private bucket were inspected without reading user data. Actual authenticated production usability and email/reset tests require the owner’s own browser/session. No real user records were modified during development testing.

## V3.1 — Glossy workspace
Dashboard is the sole project directory, with a single create action and concise cards. Removed the sidebar project list, separate Projects route, repeated dashboard activity panels and duplicated sidebar backup/account controls. Account, backups, local import, sync and appearance are available in Settings. Task cards retain advanced actions through More. Light and dark glass palettes, compact navigation, clearer responsive tabs and a mobile navigation scrim. No database or authentication policy changes.

## V3.2 — Project-first workspace
- Sign-in opens a project directory with name-only cards, project search and create action; no task metrics, project contents or project navigation are rendered on the home screen.
- Selecting a project opens its Overview and one sidebar for Tasks, Articles, Research, Audit, Strategy, My Day, Calendar, SEO Performance, Files and Reports. Settings remains an account control, with Archive & Trash and backups. No database migration.
- Searches, reminders, reports, file previews, SEO imports and quick tasks use the selected project. Filters and transient views reset on a project switch. Explicit Move task remains available; it is the only intentional cross-project task operation.
- Regression harness tests separate project data across all project sections, plus existing cloud and account isolation.

## V3.3 — private AI connections
- Added authenticated remote MCP: project data read, task creation and updates.
- OAuth consent, read-only option, per-connection revocation, optimistic revision sync.
- See MCP-README.md for setup, features, and limits.
