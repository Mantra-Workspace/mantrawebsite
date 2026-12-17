<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Mantra architecture
- Website: TanStack Start. Marketing at `/`, sign-in at `/auth`, verification at `/verify`, workspace list at `/dashboard`, workspace app under `/w/$workspaceId/*`.
- Data: server functions in `src/lib/mantra/api.functions.ts` run as the signed-in user (`requireMantraAuth`), so Supabase RLS through `workspace_members` roles (owner > admin > manager > staff) is the access boundary. Row types live in `src/lib/mantra/types.ts`.
- Schema: `docs/database.sql` describes the v2 tables. It is applied through Lovable, never by adding files to `supabase/migrations/`.
- Roblox web APIs are only called server-side (`src/lib/mantra/roblox.server.ts`); they don't allow browser CORS.
- Discord bot: separate Node package in `bot/` using the Supabase service role key, which never goes into the website. Dashboard actions reach it through the `bot_jobs` queue.
- Roblox game script: `roblox/MantraActivity.server.lua` calls the `mantra_log_activity` RPC with a hashed per-workspace game key.
- Social sign-in uses Supabase with Discord and a custom `custom:roblox` OIDC provider; no provider tokens or bot credentials enter browser code.
- Plans: `workspaces.plan` is free | pro | ultra; limits and features live in `plan_limits` (editable in the admin portal) and are enforced in the database (workspace/member limits, `mantra_plan_has`).
- Site roles: `platform_admins` (admin) and `site_staff` (moderator | staff). `mantra_site_role()` drives the portal at /admin; moderators can read every workspace via `mantra_can_view`.
- Public API: `src/routes/api.v1.$.ts`, keys hashed in `api_keys`, checked and rate limited by `mantra_api_check` (service role only).
- Custom bots: tokens encrypted with `MANTRA_TOKEN_KEY` (website `crypto.server.ts`, bot `crypto.js`); the bot process starts them from `bot_tokens`.
- Setup and secrets: see `docs/SETUP.md`.
