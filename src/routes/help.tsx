import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/help")({
  head: () => ({
    links: [canonicalLink("/help")],
    meta: [
      { title: "Mantra Docs" },
      {
        name: "description",
        content:
          "Mantra docs: sign in, create a workspace, connect the Discord bot, rank roles, activity tracking, moderation, API and plans.",
      },
      ...socialMeta(
        "Mantra Docs",
        "Mantra docs: sign in, create a workspace, connect the Discord bot, rank roles, activity tracking, moderation, API and plans.",
        "/help",
      ),
    ],
  }),
  component: Help,
});

const toc = [
  { id: "start", label: "Getting started" },
  { id: "signin", label: "Sign in & accounts" },
  { id: "workspaces", label: "Workspaces & invites" },
  { id: "roles", label: "Roles" },
  { id: "bot", label: "The Discord bot" },
  { id: "binds", label: "Rank roles & nicknames" },
  { id: "activity", label: "Activity tracking" },
  { id: "moderation", label: "Moderation" },
  { id: "documents", label: "Documents" },
  { id: "support", label: "Getting help" },
  { id: "api", label: "API" },
  { id: "plans", label: "Plans & limits" },
  { id: "legal", label: "Terms & privacy" },
];

function Help() {
  return (
    <div className="site">
      <SiteNav />
      <div className="docs-page">
        <aside className="docs-toc" aria-label="Docs sections">
          <span className="side-label">Documentation</span>
          {toc.map((t) => (
            <a key={t.id} href={`#${t.id}`}>
              {t.label}
            </a>
          ))}
          <Link to="/support" className="link" style={{ marginTop: 14, padding: "6px 10px" }}>
            Need more help?
          </Link>
        </aside>
        <article className="prose">
          <h1>Mantra docs</h1>
          <p className="lead">
            Set up your workspace, connect the bot and run your team from one place. Start at the
            top, or jump to the section you need.
          </p>

          <h2 id="start">Getting started</h2>
          <ol>
            <li>
              <Link to="/auth">Create an account</Link> or log in, then open your{" "}
              <Link to="/dashboard">dashboard</Link>.
            </li>
            <li>
              Press <strong>New workspace</strong> and enter your Roblox group ID. Mantra loads the
              group name, icon and ranks.
            </li>
            <li>
              Open <strong>Staff</strong> and press <strong>Sync from Roblox</strong> to import
              everyone at or above your lowest staff rank.
            </li>
            <li>
              Invite your team from <strong>Admin portal → Invites &amp; access</strong> with the
              invite link or code.
            </li>
            <li>
              Add the Discord bot from <strong>Admin portal → Discord bot</strong>, then run{" "}
              <code>/setup code:YOURCODE</code> in your server.
            </li>
          </ol>

          <h2 id="signin">Sign in &amp; accounts</h2>
          <p>
            You can log in with your <strong>email address and password</strong>. Create an account
            on the <Link to="/auth">login page</Link> with the <strong>Sign Up</strong> tab.
          </p>
          <p>
            Accounts can also link <strong>Discord</strong> and <strong>Roblox</strong> on the{" "}
            <Link to="/verify">Verification</Link> page. Linking both proves the account belongs to
            one real person and lets your workspace match your Roblox rank to Discord roles.
          </p>
          <ul>
            <li>
              Never share your password, PIN or a <code>.ROBLOSECURITY</code> cookie.
            </li>
            <li>Owners and the Mantra team can turn on an extra PIN in Settings.</li>
            <li>Forgot your PIN? Ask a Mantra admin in Support to reset it.</li>
          </ul>

          <h2 id="workspaces">Workspaces &amp; invites</h2>
          <p>
            A workspace is your group's home in Mantra. Each workspace has its own staff list,
            sessions, documents, moderation log, bot connection and plan.
          </p>
          <ul>
            <li>
              <strong>Invite link or code:</strong> share it from Invites &amp; access. Both work
              the same way.
            </li>
            <li>
              <strong>Rank check:</strong> if your workspace is linked to a Roblox group, the invite
              checks the joiner's rank against your rules before letting them in.
            </li>
            <li>
              <strong>Re-check everyone:</strong> in Invites &amp; access, this applies your current
              rank rules to people already in the workspace.
            </li>
            <li>
              <strong>Access levels:</strong> Owner, Admin, Manager and Staff. Each level has its
              own permissions, and each rank can switch single permissions on or off.
            </li>
          </ul>

          <h2 id="roles">Roles</h2>
          <p>
            Make your own roles, like Trainer or Event Host, in{" "}
            <strong>Admin portal → Roles</strong>. Pick the Roblox ranks or people that get one, and
            what it lets them do on Mantra. If the bot is connected, it makes the matching Discord
            role and gives it to the same people.
          </p>
          <ul>
            <li>People get the role in Discord after they link Roblox with /verify.</li>
            <li>
              The bot can only give out roles below its own. Drag the bot's role up in your Discord
              server settings if one is stuck.
            </li>
            <li>A role only adds permissions. It never takes any away.</li>
          </ul>

          <h2 id="bot">The Discord bot</h2>
          <p>
            Open <strong>Discord bot</strong> in the Admin portal, press <strong>Invite bot</strong>
            , then run <code>/setup code:YOURCODE</code> in your server. Only members with Manage
            Server can run it.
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
                  <td>Link your Roblox account on the website.</td>
                </tr>
                <tr>
                  <td>
                    <code>/update [member]</code>
                  </td>
                  <td>Apply rank roles and the nickname template.</td>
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
                  <td>Manage Roblox rank to Discord role bindings.</td>
                </tr>
                <tr>
                  <td>
                    <code>/warn /timeout /kick /ban /unban</code>
                  </td>
                  <td>Moderation actions. Each one gets a case number.</td>
                </tr>
                <tr>
                  <td>
                    <code>/history member</code>
                  </td>
                  <td>Show someone's recent cases.</td>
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
                  <td>Link a Discord server to a Mantra workspace.</td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2 id="binds">Rank roles &amp; nicknames</h2>
          <p>
            A bind gives a Discord role to everyone whose group rank falls inside a range. When rank
            sync is on, binds apply when members join and whenever they run <code>/update</code>.
            Roles that come from binds are removed when someone no longer qualifies.
          </p>
          <p>
            Nickname templates support <code>{"{roblox-name}"}</code>,{" "}
            <code>{"{display-name}"}</code>, <code>{"{rank}"}</code> and{" "}
            <code>{"{discord-name}"}</code>.
          </p>

          <h2 id="activity">Activity tracking</h2>
          <p>
            Generate a game key in <strong>Admin portal → Game, Trello &amp; API</strong>, put{" "}
            <code>MantraActivity.server.lua</code> in ServerScriptService, paste the CONFIG block
            and turn on HTTP requests in Roblox Studio. Time is sent when a staff member leaves the
            game, and for everyone still in the server when it shuts down.
          </p>
          <p>
            Put the same script in your training center and application center too. The{" "}
            <strong>In game</strong> page then shows which staff are in each game and lets you join
            their server. If you added the script before, copy it again to get this.
          </p>

          <h2 id="moderation">Moderation</h2>
          <p>
            Warn, time out, kick and ban from Discord or the dashboard. Every action is saved as a
            case with a number, so you can look up anyone's history in seconds. Appeals can be
            enabled so punished players can ask for a review on the website.
          </p>

          <h2 id="documents">Documents</h2>
          <p>
            <strong>Documents</strong> holds your handbook, training guides and rules. Managers can
            write and edit them; everyone in the workspace can read them. On Pro, documents can fill
            in live values like <code>{"{{staff_count}}"}</code>, <code>{"{{ranks}}"}</code>,{" "}
            <code>{"{{next_session}}"}</code>, <code>{"{{quota_hours}}"}</code>,{" "}
            <code>{"{{group_name}}"}</code>, <code>{"{{workspace_name}}"}</code> and{" "}
            <code>{"{{today}}"}</code>.
          </p>

          <h2 id="support">Getting help</h2>
          <p>
            <Link to="/support">Support Central</Link> works with or without an account. Logged-out
            visitors can read these Docs and send a message with an email address. Logged-in members
            can open a ticket and follow the replies.
          </p>

          <h2 id="api">API</h2>
          <p>
            Create a key in <strong>Admin portal → Game, Trello &amp; API</strong>. Send it with
            every request from a server or a Roblox game, never from a browser:
          </p>
          <pre className="code-sample">{`curl https://YOUR-SITE/api/v1/staff \\
  -H "Authorization: Bearer mk_live_..."`}</pre>
          <p>
            Answers come back as <code>{"{ data: ... }"}</code>. Errors come back as{" "}
            <code>{"{ error: { code, message } }"}</code> with codes like <code>invalid_key</code>,{" "}
            <code>plan_required</code>, <code>rate_limited</code> and <code>invalid_body</code>.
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
                  <td>Staff status, rank, leave and weekly points</td>
                </tr>
                <tr>
                  <td>
                    <code>GET /api/v1/discord/:discordUserId</code>
                  </td>
                  <td>Free</td>
                  <td>Linked Roblox account and the same staff details</td>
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
            Request bodies are JSON. Dates use ISO format with a timezone, like{" "}
            <code>2026-12-20T18:00:00Z</code>. Keep API keys in server-only places.
          </p>

          <h2 id="plans">Plans &amp; limits</h2>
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
              <strong>Ultra</strong>: unlimited workspaces and people, feature requests, the full
              API and 50,000 requests a day.
            </li>
          </ul>
          <p>
            Limits are set by the Mantra team and can be changed at any time. Hitting a limit? Ask
            in <Link to="/support">Support Central</Link>.
          </p>

          <h2 id="legal">Terms &amp; privacy</h2>
          <p>
            Read the <Link to="/terms">Terms of Service</Link> and the{" "}
            <Link to="/privacy">Privacy Policy</Link>, including what Mantra staff can see.
          </p>
        </article>
      </div>
      <SiteFooter />
    </div>
  );
}
