# Mantra setup checklist

What has to happen before Mantra runs end to end.

## 1. Database (Lovable)

Ask Lovable to apply `docs/database.sql` as a migration and regenerate the Supabase types. Until then, the dashboard shows "Mantra database update pending" wherever it needs the new tables. Creating a workspace still works.

## 2. Sign-in providers (Supabase → Authentication)

- **Discord**: create an OAuth app in the Discord Developer Portal and enable the Discord provider with its client ID and secret.
- **Roblox**: create an OAuth 2.0 app at <https://create.roblox.com/dashboard/credentials>, with scopes `openid profile`. In Supabase, add a custom OIDC provider with id `custom:roblox`, issuer `https://apis.roblox.com/oauth/`, and that app's client ID and secret. Paste Supabase's callback URL into the Roblox app's redirect URLs.
- Turn on **manual identity linking**. The `/verify` page needs it to link Discord and Roblox on one account.
- **Redirect URLs**: add `https://YOUR-SITE/dashboard`, `https://YOUR-SITE/verify` and the same paths on the preview URL.

## 3. Website environment

| Variable | Where | Value |
| --- | --- | --- |
| `VITE_DISCORD_CLIENT_ID` | Lovable → Secrets / `.env` | Your Discord application's client ID (public) |

The Supabase variables are already managed by Lovable.

## 4. Discord bot

See `bot/README.md`. In short: enable the Server Members intent, fill in `bot/.env`, then `npm install && npm start` on an always-on host.

## 5. Roblox activity tracking (per workspace)

Done by each community in their own workspace: **Settings → Activity tracking → Generate**, then paste the CONFIG block into `roblox/MantraActivity.server.lua` in their game.

## 6. Plans

`workspaces.plan` already exists (`free`, `pro`, `ultra`) and is shown in the sidebar, settings and pricing section. Pro and Ultra are marked "Coming soon" until their features and prices are decided.
