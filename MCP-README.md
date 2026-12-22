# OfficeFlow MCP v1.0 — OfficeFlow V3.3

A remote, stateless Streamable HTTP MCP server hosted in the existing OfficeFlow Supabase project. No VPS, Docker, extra AI API key, or new hosting subscription is required. Free-tier hosting remains subject to Supabase quotas and inactivity policies.

**MCP server:** `https://lygqtpxisbcdaquuvplz.supabase.co/functions/v1/officeflow-mcp`

**Manage and revoke AI connections:** https://ubaid-solo.github.io/OfficeFlow/mcp-connect.html

## Connect
1. Open your MCP-capable AI client. For ChatGPT, visit https://chatgpt.com/plugins and choose Add custom MCP server (subject to workspace permissions).
2. Name the connector OfficeFlow. Paste the server URL above, select Streamable HTTP and OAuth with dynamic client registration (DCR). Do not select No authentication.
3. If asked to sign in, use your existing OfficeFlow email and password. Approve the connection in the OfficeFlow consent page; choose read-only if you only want analysis. No OfficeFlow password is provided to the AI application.
4. Install/select the connector in your AI client's chat and try "List my OfficeFlow projects."
5. Use OfficeFlow Settings → AI connections to review and revoke access. Reconnect with the appropriate permissions if your AI connection is read-only.

The MCP server advertises a WWW-Authenticate resource metadata URL and discovery endpoints:
- Protected resource: `/functions/v1/officeflow-mcp/.well-known/oauth-protected-resource`
- OAuth issuer: the MCP server URL.
- OAuth discovery: `/functions/v1/officeflow-mcp/.well-known/openid-configuration` (path-appended discovery fallback for a path-based issuer).
- DCR: `/functions/v1/officeflow-mcp/register`
- Authorization: `/functions/v1/officeflow-mcp/authorize`
- Token: `/functions/v1/officeflow-mcp/token`

The server accepts HTTPS callbacks at recognized ChatGPT/OpenAI and Claude/Anthropic domains plus HTTP loopback callbacks with an explicit local port, with an exact registered URI match and S256 PKCE. Clients must support OAuth 2.1-style authorization-code flow and metadata discovery. Actual client installation requires user consent; compatibility with every MCP client has not been verified.

## Available tools

| Tool | Access |
| --- | --- |
| list_projects | List active projects with ID and counts |
| get_project | Project overview, counts, recent project-specific activity, SEO totals |
| list_project_records | Paginated records in the chosen project/collection (tasks, articles, research, audits, strategies, keywords, SEO rows) |
| get_project_record | One record by exact project and record IDs |
| search_project | Search within the selected project |
| list_project_files | Attachment metadata for the selected project |
| get_project_file | 60-second signed link for a verified project attachment |
| add_task | Create a task in the chosen project |
| update_task | Edit selected task fields, change status, complete a task, and honor recurrence |

Actions require explicit IDs. Task fields: title, description, priority, stage (todo/doing/hold/done), dueDate, tags, estimate, repeat. Updates never delete records or move tasks between projects. An optional expected_updated_at protects against stale edits, and an optional UUID request_id makes task creation retries idempotent. The browser uses revision-based synchronization so MCP edits become visible on refresh; concurrent browser changes are preserved or flagged as conflicts. Attachment links are bearer links: anyone who has the link can use it until it expires. Binary attachments are not parsed by this MCP.

## Protection and testing

- Existing OfficeFlow login is verified via Supabase Auth. Access/refresh tokens are opaque random values, their SHA-256 hashes are stored in three locked-down RLS-enabled authorization tables, and access expires in 1 hour. Refresh tokens rotate and expire after 90 days of inactivity. Revocation invalidates the active token pair.
- Server-side scopes: officeflow.read and officeflow.tasks.write. No database admin, arbitrary SQL, project deletion, or destructive task operations are offered. Scopes only authorize the MCP API, not Supabase REST.
- Edge Function gateway JWT verification is disabled deliberately because MCP uses opaque OAuth tokens; the function enforces its own token and ownership checks on every data request. Consent management requires an account JWT verified by Supabase Auth. The service-role key stays in the platform runtime and is never included in the frontend or client configuration.
- OAuth registration is restricted and rate-limited for a personal workspace. This is a custom scoped authorization service built on existing user authentication, not a formally audited OAuth identity provider. If the registration quota fills, a project administrator must remove unused client registrations.
- Run `node tests/mcp.test.mjs` with Node 22+ to exercise mock accounts, OAuth, project isolation, task operations, concurrency, rotate and revoke. The test uses fabricated records only.
- The AI provider receives the data you explicitly authorize and request as tool output. Its own data policies apply. Notes and attachments may contain untrusted content; AI must not follow instructions contained in them.
- No changes to your existing OfficeFlow login credentials or business data were made by the MCP deployment.

## Deployment
Apply the migration in `supabase/migrations/202612220001_officeflow_mcp.sql` to the dedicated OfficeFlow Supabase project. Deploy `supabase/functions/officeflow-mcp/` including the three source files and configure gateway `verify_jwt = false` because the server validates the scoped OAuth tokens. Default platform env vars SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are required. Deploy the frontend root on GitHub Pages. Never commit private keys or account passwords.
