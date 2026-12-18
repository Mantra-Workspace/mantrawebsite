import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { EditableLegal } from "@/components/mantra/legal";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    links: [canonicalLink("/privacy")],
    meta: [
      { title: "Privacy | Mantra" },
      {
        name: "description",
        content: "What Mantra collects, who can see it and how to delete it.",
      },
      ...socialMeta(
        "Privacy | Mantra",
        "What Mantra collects, who can see it and how to delete it.",
        "/privacy",
      ),
    ],
  }),
  component: Privacy,
});

const UPDATED = "17 December 2026";

function Privacy() {
  return (
    <div className="site">
      <SiteNav />
      <main className="legal">
        <EditableLegal
          slug="privacy"
          fallback={
            <article className="prose">
              <span className="eyebrow">Last updated {UPDATED}</span>
              <h1>Privacy Policy</h1>
              <p className="lead">
                This explains what Mantra stores, why, who can see it, and how you can get it
                removed. Mantra is made by byDeer, Milo and Freshway. If anything here is unclear,
                ask us in <Link to="/support">Support Central</Link>.
              </p>

              <h2>1. What we collect</h2>
              <h3>Your account</h3>
              <ul>
                <li>
                  When you log in with Discord or Roblox, we get your user ID, username, display
                  name and profile picture from them. With Discord we may also get your email
                  address. We never see your Discord or Roblox password.
                </li>
                <li>
                  If you sign up with email, we store your email address and a securely hashed
                  password.
                </li>
                <li>
                  When you verify, we store which Roblox account is linked to which Discord account,
                  and how you verified.
                </li>
                <li>
                  Basic sign-in records: when your account was made and when you last signed in.
                </li>
              </ul>
              <h3>Workspaces</h3>
              <p>A workspace holds what its team puts into it. That can include:</p>
              <ul>
                <li>The Roblox group it's linked to, and its ranks.</li>
                <li>
                  The staff roster: Roblox user IDs, usernames, display names, ranks, status and
                  private notes.
                </li>
                <li>
                  Activity: when staff joined and left the group's Roblox game, sent by the
                  workspace's game script or API.
                </li>
                <li>
                  Sessions, leave requests, promotions, warnings and other staff records, with
                  reasons.
                </li>
                <li>Announcements (and who has read them), wall posts and documents.</li>
                <li>
                  Moderation cases from the bot or dashboard, including Discord user IDs and
                  reasons.
                </li>
                <li>Flags raised automatically or by reports, and how they were handled.</li>
                <li>
                  Bot settings: the Discord server's name, icon, roles and channels, plus role binds
                  and nickname templates.
                </li>
                <li>API keys (we only keep a one-way hash) and daily API usage counts.</li>
                <li>
                  If the workspace uses its own bot, the bot token, encrypted before it's stored. No
                  one, including staff, can read it back from the website.
                </li>
                <li>Feature requests the workspace sends us.</li>
              </ul>
              <h3>Discord servers using the bot</h3>
              <ul>
                <li>
                  When someone joins, verifies or is moderated, the bot uses their Discord user ID,
                  username, account age and roles to do its job, and logs what it did.
                </li>
                <li>The bot does not read or store normal chat messages.</li>
              </ul>
              <h3>Support Central</h3>
              <p>
                Tickets you open, the messages in them, your name and profile picture, and the topic
                you picked.
              </p>

              <h2>2. Why we use it</h2>
              <ul>
                <li>To run Mantra: sign-in, workspaces, the bot, the API and support.</li>
                <li>
                  To keep it safe: spotting scams, abuse, alt accounts and broken rules, and acting
                  on reports.
                </li>
                <li>To enforce plan limits and API rate limits.</li>
                <li>To answer your questions and fix problems.</li>
              </ul>
              <p>We don't sell your data, show ads, or use your data to train AI models.</p>

              <h2>3. Who can see what</h2>
              <h3>Inside a workspace</h3>
              <ul>
                <li>
                  <strong>Staff</strong> can see the workspace, post on the wall, read announcements
                  and request leave.
                </li>
                <li>
                  <strong>Managers</strong> can also run sessions, review leave, keep staff records,
                  write documents, handle moderation cases and review the workspace's flags.
                </li>
                <li>
                  <strong>Admins and the owner</strong> can change settings, the bot, API keys, the
                  workspace's own bot and who has access.
                </li>
                <li>Announcement read receipts are visible to managers and above.</li>
              </ul>
              <h3>The Mantra team</h3>
              <p>
                People who run Mantra have site roles. Each one can see more than a normal user:
              </p>
              <ul>
                <li>
                  <strong>Mantra staff</strong> can read and answer every Support Central ticket,
                  and see the account details and workspace information needed to help.
                </li>
                <li>
                  <strong>Mantra moderators</strong> can view every workspace and its data (roster,
                  activity, records, moderation cases, announcements, wall, documents and settings),
                  review flags and reports, see all accounts, and suspend or restore workspaces.
                  They can't see bot tokens, API keys or passwords.
                </li>
                <li>
                  <strong>Mantra admins</strong> have everything moderators have, and can also
                  change site roles, plans and limits, approve feature requests, delete workspaces
                  and change site settings.
                </li>
              </ul>
              <p>
                The team only looks at workspace data to help with support, to review flags and
                reports, to keep Mantra safe, or when the law requires it.
              </p>
              <h3>Other people</h3>
              <p>
                Your linked Roblox username can be looked up with /getinfo by people in Discord
                servers that use Mantra. Moderation cases about you can be seen by that server's
                moderators.
              </p>

              <h2>4. Services we use</h2>
              <p>Mantra runs on other companies' services. They only get what they need:</p>
              <ul>
                <li>Supabase: database and sign-in.</li>
                <li>Vercel and Lovable: hosting the website.</li>
                <li>
                  Discord and Roblox: sign-in, the bot, and public profile and group information.
                </li>
              </ul>

              <h2>5. How long we keep it</h2>
              <ul>
                <li>Account data: until you delete your account.</li>
                <li>
                  Workspace data: until the workspace is deleted. Deleting a workspace deletes its
                  data straight away.
                </li>
                <li>
                  Support tickets and moderation flags: up to 2 years, so we can handle repeat
                  problems.
                </li>
                <li>Backups held by our database provider can take up to 30 days to roll over.</li>
              </ul>

              <h2>6. Security</h2>
              <ul>
                <li>
                  Every table is protected by database rules, so people can only reach data their
                  role allows.
                </li>
                <li>
                  Bot tokens are encrypted. API keys and game keys are stored as one-way hashes.
                </li>
                <li>All traffic uses HTTPS.</li>
                <li>
                  No system is perfect. If something goes wrong, we'll tell affected people as
                  quickly as we can.
                </li>
              </ul>

              <h2>7. Your choices</h2>
              <ul>
                <li>
                  You can ask for a copy of your data, a correction, or deletion through Support
                  Central.
                </li>
                <li>
                  You can unlink your Roblox account by asking us, or verify a different one at any
                  time.
                </li>
                <li>Workspace owners can delete their workspace from its settings.</li>
                <li>
                  If you're in the EU, UK or another place with privacy laws, you have the rights
                  those laws give you, including objecting to processing and complaining to your
                  data protection authority.
                </li>
              </ul>

              <h2>8. Age</h2>
              <p>
                You must be at least 13 to use Mantra, the same as Discord. If you're under the age
                of digital consent where you live, you need a parent or guardian's permission. If we
                learn an account belongs to someone under 13, we'll delete it.
              </p>

              <h2>9. Changes</h2>
              <p>
                If we change this policy in a meaningful way, we'll post a notice on the dashboard
                before it takes effect. The date at the top shows the latest version.
              </p>

              <h2>10. Contact</h2>
              <p>
                Open a ticket in <Link to="/support">Support Central</Link> with the "General
                question" topic. Mantra isn't affiliated with Roblox Corporation or Discord Inc.
              </p>
            </article>
          }
        />
      </main>
      <SiteFooter />
    </div>
  );
}
