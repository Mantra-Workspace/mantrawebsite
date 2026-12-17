# Mantra bot

The Discord bot for Mantra: verification, rank role binds, nicknames, alt locks, moderation cases, support tickets, session announcements and LOA requests, all connected to your Mantra workspace.

## Setup

1. Create an application at <https://discord.com/developers/applications> and add a bot.
2. Under **Bot**, turn on **Server Members Intent** (join events, alt lock, "Sync all members") and **Message Content Intent** (copying ticket messages to the dashboard).
3. Copy `.env.example` to `.env` and fill it in:
   - `DISCORD_TOKEN`, `DISCORD_CLIENT_ID` from the Developer Portal
   - `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` from Supabase → Project Settings → API
   - `MANTRA_URL`: the public website URL, used for `/verify` links
4. On the website, set `VITE_DISCORD_CLIENT_ID` to the same client ID so the dashboard's **Invite bot** button works.
5. Install and run (Node 20+):

   ```sh
   cd bot
   npm install
   npm start
   ```

Slash commands are registered globally when the bot starts. Discord can take a few minutes to show them the first time.

## How it connects

- An admin invites the bot from the workspace **Bot** page, then runs `/setup code:XXXX` in the server. That proves they manage the server and links it to the workspace.
- The bot writes the server's roles and channels back to the workspace, so the dashboard can show dropdowns.
- Dashboard actions such as **Announce** and **Sync all members** are queued in `bot_jobs`. The bot polls that queue every 5 seconds.

## Commands

| Command | Who | What |
| --- | --- | --- |
| `/setup code` | Manage Server | Link the server to a workspace |
| `/verify` | Everyone | Link Roblox via the website, or with a phrase in the Roblox profile |
| `/update [member]` | Everyone (others: Manage Roles) | Apply verified role, rank binds and nickname |
| `/getinfo [member]` | Everyone | Show a linked Roblox profile and group rank |
| `/bind add/remove/list` | Manage Roles | Manage rank → role binds |
| `/warn`, `/timeout`, `/kick`, `/ban`, `/unban` | Moderators | Take action and log a numbered case |
| `/history member` | Moderators | Someone's last 10 cases |
| `/ticket subject [category]` | Everyone | Open a private support thread |
| `/sessions` | Everyone | Upcoming sessions |
| `/loa from until reason` | Verified members | Submit a leave request |

The bot only removes roles that appear in a bind, so roles given by hand are never touched. Its own role must sit above every role it manages.

## Hosting

Any always-on Node host works, for example a small VPS, Railway, Fly.io or a Pterodactyl panel. Run one instance per bot token. The service role key bypasses row level security, so keep it on the bot host only.
