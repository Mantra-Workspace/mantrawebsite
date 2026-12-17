# Mantra setup checklist

Everything that has to be switched on outside the code. Your Supabase project is
`sooebyulzxrhniltrhbp` (the one in `.env`). Do these in order.

## 1. Database

Supabase → **SQL Editor** → paste all of `docs/database.sql` → **Run**.

It runs as one transaction and is safe to run again after every update. If it fails, nothing
is changed; send the error and it can be fixed.

## 2. Sign-in (Supabase → Authentication)

### Discord
1. https://discord.com/developers/applications → your app → **OAuth2**.
2. Copy the **Client ID**, press **Reset Secret** and copy the **Client Secret**.
3. Under **Redirects**, add exactly:
   `https://sooebyulzxrhniltrhbp.supabase.co/auth/v1/callback`
4. Supabase → **Authentication → Sign In / Providers → Discord** → turn on, paste both, **Save**.

### Roblox
1. https://create.roblox.com/dashboard/credentials → **OAuth 2.0 apps** → create one.
   Scopes: `openid`, `profile`. Redirect URL: the same Supabase callback as above.
2. Supabase → **Authentication → Sign In / Providers → Add provider → Custom (OIDC)**:
   - Identifier: `custom:roblox`
   - Issuer: `https://apis.roblox.com/oauth/`
   - Client ID and secret from Roblox.

### Email and password (the login page has it)
Supabase → **Authentication → Sign In / Providers → Email** → turn on.

### Account linking (needed for /verify)
Supabase → **Authentication → Sign In / Providers** → turn on **Allow manual linking**.

### Redirect URLs (the most common reason Discord login "breaks")
Supabase → **Authentication → URL Configuration**:
- **Site URL**: your main address, for example `https://mantra.bydeer.dev`
- **Redirect URLs**: add each of these for every address the site runs on (Vercel, Lovable preview,
  your own domain):
  - `https://mantra.bydeer.dev/dashboard`
  - `https://mantra.bydeer.dev/verify`
  - `https://mantra.bydeer.dev/setup`
  - `https://mantra.bydeer.dev/support`
  - `https://mantra.bydeer.dev/admin`
  - or simply `https://mantra.bydeer.dev/**`

If Discord login sends you back to the home page or shows "redirect not allowed", one of these
is missing.

## 3. Website secrets (Vercel → Settings → Environment Variables, or Lovable → Secrets)

| Name | Needed for | Where to get it |
| --- | --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Admin setup, the public API, custom bots | Supabase → Project Settings → API → `service_role` |
| `MANTRA_TOKEN_KEY` | Workspaces using their own bot | Run `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` once |
| `MANTRA_SETUP_KEY` | Optional: protects the one-time /setup page | Any long random text |

The Supabase URL and publishable key are already in `.env` and are public by design.
Never put the service role key in anything that starts with `VITE_`.

Redeploy after changing these.

## 4. Admin account

Log in, open the account menu → **Set up admin portal** (or go to `/setup`) → **Create admin
account**. From then on the account menu shows **Admin portal**.

In the portal → **Accounts**, give other people a site role:
- **Staff**: answers Support Central tickets
- **Moderator**: also reviews flags and reports, can view every workspace, suspend and restore
- **Admin**: everything, including plans, limits, roles and deleting workspaces

## 5. Discord bot

In `bot/.env` (already filled in for you, except the service key):
- `SUPABASE_SERVICE_ROLE_KEY`: same value as the website
- `MANTRA_TOKEN_KEY`: same value as the website
- `MANTRA_URL`: `https://mantra.bydeer.dev` (already set)

Developer Portal → your app → **Bot** → turn on **Server Members Intent**.

Then in the `bot` folder: `npm install` and `npm start`. Keep it running on a host (Railway,
a VPS, Pterodactyl...). Save the Application ID in **Admin portal → Configure** so every
workspace gets a working **Invite bot** button.

## 6. Roblox activity tracking (per workspace)

Workspace → **Settings → Activity tracking → Generate**, then paste the CONFIG block into
`roblox/MantraActivity.server.lua` in the game, and turn on **Allow HTTP Requests**.

## 7. Plans

Plans and limits are in the database and editable in **Admin portal → Plans**. Default limits:

| | Free | Pro | Ultra |
| --- | --- | --- | --- |
| Workspaces per person | 5 | 15 | Unlimited |
| People per workspace | 5 | 20 | Unlimited |
| API requests per day | 500 | 5,000 | 50,000 |
| Custom invite codes | | ✓ | ✓ |
| Auto flag | | ✓ | ✓ |
| Live documents | | ✓ | ✓ |
| Their own bot | | ✓ | ✓ |
| Feature requests | | | ✓ |

Admins set a workspace's plan in **Portal → Workspaces**, and can raise one person's workspace
limit (Accounts) or one workspace's people limit (Workspaces) without changing plans.
