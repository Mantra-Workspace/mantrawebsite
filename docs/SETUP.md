# Mantra setup checklist

Everything that has to be switched on outside the code. Your Supabase project is
`sooebyulzxrhniltrhbp` (the one in `.env`). Do these in order.

## 1. Database

Supabase → **SQL Editor** → paste all of `docs/setup-all.sql` → **Run**.

`docs/setup-all.sql` is the complete schema in one file: the base schema plus v2 to v19,
plan inquiries, support requests, bucket seeds, functions, triggers, policies and seed rows.
`docs/database.sql` is kept as the history of each block.

It runs as one transaction and is safe to run again after every update. If it fails, nothing
is changed; send the error and it can be fixed.

**Updating a site that is already running:** publish the new website first, then run the SQL. The
last block (v11) takes every table right away from browsers, and older versions of the website
used those rights for email sign-ins. The website and the bots need `SUPABASE_SERVICE_ROLE_KEY`.

## 2. Sign-in providers (first-party OAuth, handled by the website)

Discord and Roblox sign-in is handled by the website itself (`/auth/discord` and `/auth/roblox`), with our own signed session cookie. Supabase is only the data store (users, profiles, workspaces); Supabase Auth is not used for these logins and the browser is never sent to Supabase.

Register these callback URLs in each provider app:

- Your domain: `https://mantra.bydeer.dev/auth/discord/callback` and `https://mantra.bydeer.dev/auth/roblox/callback`
- Lovable: `https://block-and-bond-hub.lovable.app/auth/discord/callback` and `https://block-and-bond-hub.lovable.app/auth/roblox/callback`
- Localhost: `http://127.0.0.1:5173/auth/discord/callback` and `http://127.0.0.1:5173/auth/roblox/callback`
- Preview: `https://<your-preview-host>/auth/discord/callback` and `https://<your-preview-host>/auth/roblox/callback`

Provider settings:

- **Discord**: app "Mantra", Client ID `1583148258031566952`, scopes `identify email`. Add the callback URLs above to OAuth2 → Redirects.
- **Roblox**: OAuth 2.0 app at <https://create.roblox.com/dashboard/credentials>, scopes `openid profile`. Add the callback URLs above to its Redirect URLs.

Server environment variables (never exposed to the browser):

| Variable | Purpose |
| --- | --- |
| `DISCORD_CLIENT_ID` | Discord app client ID (defaults to `1583148258031566952`) |
| `DISCORD_CLIENT_SECRET` | Discord app client secret |
| `ROBLOX_CLIENT_ID` | Roblox OAuth client ID |
| `ROBLOX_CLIENT_SECRET` | Roblox OAuth client secret |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role key (user directory + data for cookie sessions) |
| `MANTRA_SESSION_SECRET` | Recommended: a long random secret just for signing session cookies (falls back to the service-role key). Changing it signs everyone out |
| `MANTRA_PUBLIC_URL` | Optional public origin override, e.g. `https://block-and-bond-hub.lovable.app` |

The `/verify` page links the second provider to the signed-in account through the same routes (`/auth/discord?link=1`, `/auth/roblox?link=1`).

### Email and password (optional)
The email/password form on the login page still uses Supabase Auth. To keep it working, turn on
**Authentication → Sign In / Providers → Email** in Supabase. Discord and Roblox do not need it.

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

In the portal → **Team ranks**, press **Add people** next to a rank. A rank can have any number
of people, and a person can have several ranks. Each rank can do
everything the one above it in this list can, plus a bit more:
- **Junior Staff**: answers Support Central tickets
- **Staff**: marks tickets solved, answers people by email
- **Senior Staff**: answers people asking about Pro and Ultra
- **Staffing Lead**: adds, promotes and removes staff below them

The moderation ranks also have everything Staff has:
- **Junior Moderator**: sees cases, reports, accounts and workspaces, and warns accounts
- **Moderator**: approves and declines, suspends and restores, posts Mantra updates
- **Senior Moderator**: puts banners on everyone's dashboard
- **Moderation Lead**: adds, promotes and removes moderators below them

**Admin** can do everything, including plans, limits, every rank and deleting workspaces.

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


## 8. Local admin account (localhost)

The local `.env` needs the server secrets before admin tools work. Add these to `.env`:

| Name | Where to get it |
| --- | --- |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys → `service_role` (secret) |
| `MANTRA_TOKEN_KEY` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` (same value as the bot) |
| `DISCORD_CLIENT_SECRET` | Discord Developer Portal → your app → OAuth2 → Client Secret |
| `ROBLOX_CLIENT_ID`, `ROBLOX_CLIENT_SECRET` | Roblox Creator Hub → Open Cloud → OAuth 2.0 app |
| `MANTRA_SESSION_SECRET` | Optional: any long random text |

The site already has an admin, so the one-time `/setup` page is closed. To make a new local
admin account by hand:

1. Open the Supabase dashboard → **Authentication → Users → Add user → Create new user**.
   Enter an email (for example `admin@mantra.local`) and a password of 8+ characters, and tick
   **Auto Confirm User**. Press **Create user**, then copy the new user's **UID**.
2. Open **SQL Editor** and run this, replacing the UID:

   ```sql
   insert into public.platform_admins (user_id)
   values ('PASTE-THE-USER-UID-HERE')
   on conflict (user_id) do nothing;
   ```

3. Restart the local server (`bun run dev`) so it reads the new `.env`.
4. Log in at <http://localhost:5173/auth> with that email and password. The account menu now
   shows **Admin portal**.

Email login uses Supabase Auth, so the Email provider must stay switched on in Supabase. If
the account has no password yet, use **Authentication → Users → Send password recovery** or
set one in the user's menu.
