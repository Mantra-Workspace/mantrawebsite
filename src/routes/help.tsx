import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/help")({
  head: () => ({
    links: [canonicalLink("/help")],
    meta: [
      { title: "Docs | Mantra" },
      {
        name: "description",
        content:
          "Set up Mantra: sign-in, the Discord bot, role binds and in-game activity tracking.",
      },
      ...socialMeta(
        "Docs | Mantra",
        "Set up Mantra: sign-in, the Discord bot, role binds and in-game activity tracking.",
        "/help",
      ),
    ],
  }),
  component: Help,
});

const toc = [
  ["start", "Getting started"],
  ["bot", "The Discord bot"],
  ["binds", "Role binds & nicknames"],
  ["activity", "Activity tracking"],
  ["roles", "Team roles"],
  ["api", "API"],
  ["plans", "Plans and limits"],
  ["auth", "Self-hosting: sign-in"],
  ["terms", "Terms"],
  ["privacy", "Privacy"],
] as const;

function Help() {
  return (
    <div className="site">
      <SiteNav />
      <div className="docs-page">
        <aside className="docs-toc">
          <span className="side-label">Documentation</span>
          {toc.map(([id, label]) => (
            <a key={id} href={`#${id}`}>
              {label}
            </a>
          ))}
        </aside>
        <article className="prose">
          <h1>Mantra docs</h1>
          <p className="lead">
            Set up your workspace, connect the bot and start tracking activity.
          </p>

          <h2 id="start">Getting started</h2>
          <ol>
            <li>Log in with Roblox or Discord.</li>
            <li>
              Create a workspace and enter your Roblox group ID. Mantra loads your group name, icon
              and ranks.
            </li>
            <li>
              Open <strong>Staff</strong> and press <strong>Sync from Roblox</strong> to import
              everyone at or above your lowest staff rank.
            </li>
            <li>
              Invite your team from <strong>Settings → Team access</strong> using the invite code.
            </li>
          </ol>

          <h2 id="bot">The Discord bot</h2>
          <p>
            Open <strong>Bot</strong> in your workspace, press <strong>Invite bot</strong>, then run{" "}
            <code>/setup code:YOURCODE</code> in your server. Only members with Manage Server can
            run it.
          </p>
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Command</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>/verify</code>
                </td>
                <td>
                  Link your Roblox account. It opens the website, where you log in with Roblox and
                  Discord.
                </td>
              </tr>
              <tr>
                <td>
                  <code>/update [member]</code>
                </td>
                <td>Apply role binds and the nickname template.</td>
              </tr>
              <tr>
                <td>
                  <code>/getinfo [member]</code>
                </td>
                <td>Show someone's linked Roblox account and group rank.</td>
              </tr>
              <tr>
                <td>
                  <code>/bind add|remove|list</code>
                </td>
                <td>Manage rank → role binds.</td>
              </tr>
              <tr>
                <td>
                  <code>/warn /timeout /kick /ban /unban</code>
                </td>
                <td>
                  Take action against a member. Every action gets a case number on the Moderation
                  page.
                </td>
              </tr>
              <tr>
                <td>
                  <code>/history member</code>
                </td>
                <td>Show someone's last 10 cases.</td>
              </tr>
              <tr>
                <td>
                  <code>/sessions</code>
                </td>
                <td>Show upcoming sessions.</td>
              </tr>
              <tr>
                <td>
                  <code>/loa</code>
                </td>
                <td>Request a leave of absence.</td>
              </tr>
              <tr>
                <td>
                  <code>/setup code</code>
                </td>
                <td>Link this server to a Mantra workspace.</td>
              </tr>
            </tbody>
          </table>
          </div>

          <h2 id="binds">Role binds & nicknames</h2>
          <p>
            A bind gives a Discord role to everyone whose group rank falls inside a range. When rank
            sync is on, binds apply when members join and whenever they run <code>/update</code>.
            Roles that come from binds are also removed when someone no longer qualifies.
          </p>
          <p>
            Nickname templates support <code>{"{roblox-name}"}</code>,{" "}
            <code>{"{display-name}"}</code>, <code>{"{rank}"}</code> and{" "}
            <code>{"{discord-name}"}</code>.
          </p>

          <h2 id="activity">Activity tracking</h2>
          <p>
            Generate a game key in <strong>Settings → Activity tracking</strong>, put{" "}
            <code>MantraActivity.server.lua</code> in ServerScriptService, paste the CONFIG block
            and enable HTTP requests. Time is sent when a staff member leaves, and for everyone
            still in the server when it shuts down.
          </p>

          <h2 id="roles">Team roles</h2>
          <ul>
            <li>
              <strong>Owner</strong>: everything, including deleting the workspace.
            </li>
            <li>
              <strong>Admin</strong>: settings, bot, role binds and team access.
            </li>
            <li>
              <strong>Manager</strong>: sessions, notices, staff records, documents and roster sync.
            </li>
            <li>
              <strong>Staff</strong>: view the workspace, post on the wall and request notices.
            </li>
          </ul>

          <h2 id="auth">Self-hosting: sign-in</h2>
          <p>
            In Supabase, open Authentication → Providers. Enable <strong>Discord</strong> with your
            Discord application's client ID and secret. Add a custom OIDC provider with the id{" "}
            <code>custom:roblox</code> using your Roblox OAuth app (issuer{" "}
            <code>https://apis.roblox.com/oauth/</code>, scopes <code>openid profile</code>). Turn
            on manual identity linking so members can link both accounts on the verify page. Add
            your site URL, <code>/dashboard</code> and <code>/verify</code> to the allowed redirect
            URLs.
          </p>

          <h2 id="api">API</h2>
          <p>
            Create a key in <strong>Workspace → Settings → API</strong>. Send it with every request,
            from a server or a Roblox game, never from a browser:
          </p>
          <pre className="code-sample">{`curl https://YOUR-SITE/api/v1/staff \\
  -H "Authorization: Bearer mk_live_..."`}</pre>
          <p>
            Answers come back as <code>{"{ data: ... }"}</code>. Errors come back as{" "}
            <code>{"{ error: { code, message } }"}</code> with codes like <code>invalid_key</code>,{" "}
            <code>plan_required</code>, <code>rate_limited</code> and <code>invalid_body</code>.
            Each response has <code>x-ratelimit-limit</code> and <code>x-ratelimit-used</code>{" "}
            headers for the day.
          </p>
          <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Endpoint</th>
                <th>Plan</th>
                <th>What it does</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>GET /api/v1/workspace</code>
                </td>
                <td>Free</td>
                <td>Name, group and plan</td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/staff</code>
                </td>
                <td>Free</td>
                <td>Active staff and ranks</td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/roblox/:robloxUserId</code>
                </td>
                <td>Free</td>
                <td>
                  For Roblox games: is this player staff, their rank, if they are on leave and their
                  points this week
                </td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/discord/:discordUserId</code>
                </td>
                <td>Free</td>
                <td>
                  For Discord bots: the Roblox account a member verified with, plus the same staff
                  details
                </td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/leaderboard?days=7</code>
                </td>
                <td>Free</td>
                <td>Top 50 by in-game points</td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/sessions</code>
                </td>
                <td>Free</td>
                <td>Sessions from yesterday onward</td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/activity?days=7</code>
                </td>
                <td>Pro</td>
                <td>Activity logs (1 to 90 days)</td>
              </tr>
              <tr>
                <td>
                  <code>GET /api/v1/cases</code>
                </td>
                <td>Pro</td>
                <td>Latest 500 moderation cases</td>
              </tr>
              <tr>
                <td>
                  <code>POST /api/v1/sessions</code>
                </td>
                <td>Pro</td>
                <td>Schedule a session</td>
              </tr>
              <tr>
                <td>
                  <code>POST /api/v1/activity</code>
                </td>
                <td>Pro</td>
                <td>Log time in game</td>
              </tr>
              <tr>
                <td>
                  <code>POST /api/v1/cases</code>
                </td>
                <td>Ultra</td>
                <td>Log a case, optionally apply it in Discord</td>
              </tr>
              <tr>
                <td>
                  <code>POST /api/v1/announcements</code>
                </td>
                <td>Ultra</td>
                <td>Post an announcement, optionally to Discord</td>
              </tr>
            </tbody>
          </table>
          </div>
          <p>
            From a Roblox game, call it with <code>HttpService</code> from a server script and keep
            the key in a server-only place:
          </p>
          <pre className="code-sample">{`local HttpService = game:GetService("HttpService")
local res = HttpService:RequestAsync({
  Url = "https://YOUR-SITE/api/v1/roblox/" .. player.UserId,
  Method = "GET",
  Headers = { Authorization = "Bearer " .. API_KEY },
})
local info = HttpService:JSONDecode(res.Body).data
if info.is_staff then
  print(info.rank_name, info.week.points)
end`}</pre>
          <p>From a Discord bot (Node.js):</p>
          <pre className="code-sample">{`const res = await fetch(\`https://YOUR-SITE/api/v1/discord/\${member.id}\`, {
  headers: { Authorization: \`Bearer \${process.env.MANTRA_API_KEY}\` },
});
const { data } = await res.json(); // data.roblox_username, data.rank_name, data.is_staff`}</pre>
          <p>
            Request bodies are JSON. Dates use ISO format with a timezone, like{" "}
            <code>2026-12-20T18:00:00Z</code>.
          </p>

          <h2 id="plans">Plans and limits</h2>
          <ul>
            <li>
              <strong>Free</strong>: 5 workspaces per person, 5 people per workspace, 500 API
              requests a day.
            </li>
            <li>
              <strong>Pro</strong>: 15 workspaces, 20 people per workspace, custom invite codes,
              auto flag, live documents, your own bot and 5,000 API requests a day.
            </li>
            <li>
              <strong>Ultra</strong>: no workspace or people limits, feature requests, the full API
              and 50,000 requests a day.
            </li>
          </ul>
          <p>
            Hitting a limit? Ask in <Link to="/support">Support Central</Link>. Admins can approve
            more workspaces or people for you.
          </p>

          <h2 id="terms">Terms</h2>
          <p>
            Read the full <Link to="/terms">Terms of Service</Link>.
          </p>

          <h2 id="privacy">Privacy</h2>
          <p>
            Read the full <Link to="/privacy">Privacy Policy</Link>, including what Mantra staff,
            moderators and admins can see.
          </p>
        </article>
      </div>
      <SiteFooter />
    </div>
  );
}
