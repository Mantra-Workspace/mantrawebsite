import { createFileRoute } from "@tanstack/react-router";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";

export const Route = createFileRoute("/help")({
  head: () => ({
    meta: [
      { title: "Docs | Mantra" },
      {
        name: "description",
        content:
          "Set up Mantra: sign-in, the Discord bot, role binds and in-game activity tracking.",
      },
      { property: "og:title", content: "Mantra documentation" },
      { property: "og:description", content: "Everything you need to get your workspace running." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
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
                  Link your Roblox account, through the website or with a code in your Roblox
                  profile.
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
                  <code>/ticket</code>
                </td>
                <td>
                  Open a private support thread. Staff can reply from Discord or the Support page.
                </td>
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

          <h2 id="terms">Terms</h2>
          <p>
            Mantra is provided as is during beta. Don't use it to break the Roblox or Discord terms
            of service. Workspace owners are responsible for how their team uses the data in their
            workspace.
          </p>

          <h2 id="privacy">Privacy</h2>
          <p>
            Mantra stores your public Roblox and Discord identifiers, display name and avatar, plus
            the workspace data your team enters. Activity logs contain Roblox user IDs, usernames
            and session times. Mantra never receives your passwords. Delete a workspace to remove
            its data.
          </p>
        </article>
      </div>
      <SiteFooter />
    </div>
  );
}
