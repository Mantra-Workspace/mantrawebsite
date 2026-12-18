import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteFooter, SiteNav } from "@/components/mantra/site-chrome";
import { EditableLegal } from "@/components/mantra/legal";
import { canonicalLink, socialMeta } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () => ({
    links: [canonicalLink("/terms")],
    meta: [
      { title: "Terms | Mantra" },
      {
        name: "description",
        content: "The rules for using Mantra, the Mantra bot and the Mantra API.",
      },
      ...socialMeta(
        "Terms | Mantra",
        "The rules for using Mantra, the Mantra bot and the Mantra API.",
        "/terms",
      ),
    ],
  }),
  component: Terms,
});

const UPDATED = "17 December 2026";

function Terms() {
  return (
    <div className="site">
      <SiteNav />
      <main className="legal">
        <EditableLegal
          slug="terms"
          fallback={
            <article className="prose">
              <span className="eyebrow">Last updated {UPDATED}</span>
              <h1>Terms of Service</h1>
              <p className="lead">
                These terms cover the Mantra website, the Mantra bot, the API and anything else we
                run under the Mantra name ("Mantra"). Mantra is made by byDeer, Milo and Freshway
                ("we"). By using Mantra you agree to these terms and our{" "}
                <Link to="/privacy">Privacy Policy</Link>.
              </p>

              <h2>1. Who can use Mantra</h2>
              <ul>
                <li>
                  You must be at least 13, and old enough to agree to these terms where you live.
                </li>
                <li>
                  You must follow the Roblox Terms of Use and the Discord Terms of Service while
                  using Mantra.
                </li>
                <li>One person, one account. Don't share your account or use someone else's.</li>
              </ul>

              <h2>2. Your account</h2>
              <ul>
                <li>
                  You're responsible for what happens on your account. Keep your Discord, Roblox and
                  email logins safe.
                </li>
                <li>
                  Tell us in Support Central straight away if you think someone else got into your
                  account.
                </li>
              </ul>

              <h2>3. Workspaces</h2>
              <ul>
                <li>
                  The person who creates a workspace owns it and is responsible for it, including
                  who they invite and what their team does in it.
                </li>
                <li>
                  Only link Roblox groups and Discord servers you run or have permission to manage.
                  Workspace owners must make sure their staff know their data is stored in Mantra.
                </li>
                <li>
                  Keep invite codes, game keys and API keys private. Anyone with them can use them.
                </li>
              </ul>

              <h2>4. Rules</h2>
              <p>Don't use Mantra to:</p>
              <ul>
                <li>
                  scam, phish, steal accounts or items, or ask anyone for passwords or
                  .ROBLOSECURITY cookies;
                </li>
                <li>harass, threaten, dox or discriminate against anyone;</li>
                <li>post sexual content involving minors, or anything illegal;</li>
                <li>
                  impersonate another person, group or company, including Roblox, Discord or Mantra;
                </li>
                <li>spread malware, IP loggers or harmful links;</li>
                <li>
                  mass-ban, raid or nuke Discord servers, or get around Discord or Roblox
                  moderation;
                </li>
                <li>
                  break, overload, scrape or reverse engineer Mantra, or get past its limits or
                  permissions;
                </li>
                <li>
                  sell or give away access to Mantra or the API without our written permission.
                </li>
              </ul>

              <h2>5. Moderation</h2>
              <ul>
                <li>
                  Mantra moderators and admins can view any workspace to check reports, flags and
                  possible rule breaks, as the Privacy Policy explains.
                </li>
                <li>
                  We can remove content, suspend or delete workspaces, remove the bot from servers,
                  revoke API keys or bot connections, and disable accounts that break these terms or
                  put others at risk. We'll usually tell you why, unless that would make things
                  worse or the law stops us.
                </li>
                <li>If you think we got it wrong, appeal through Support Central.</li>
                <li>
                  Mantra isn't responsible for scams or disputes between people or groups using it,
                  but we will act on reports.
                </li>
              </ul>

              <h2>6. Plans and limits</h2>
              <ul>
                <li>
                  Free, Pro and Ultra each come with limits on workspaces, people per workspace, API
                  use and features. The current limits are shown on your workspace's Plan section
                  and can change.
                </li>
                <li>
                  Admins can approve going past a limit. Approvals can be withdrawn if they're
                  abused.
                </li>
                <li>
                  Paid plans, if offered, will show their price and billing terms before you pay.
                  During the beta, plans may be given by our admins at no charge, and can be changed
                  back.
                </li>
              </ul>

              <h2>7. The API</h2>
              <ul>
                <li>
                  Use your API keys only for your own workspace. Keep them secret and out of browser
                  code and public repositories.
                </li>
                <li>
                  Stay under your plan's rate limits. Don't try to get around them with extra keys
                  or workspaces.
                </li>
                <li>
                  We can change, rate limit or remove endpoints, and revoke keys that are abused.
                </li>
              </ul>

              <h2>8. Your own bot</h2>
              <ul>
                <li>
                  If you connect your own bot, you confirm you own that Discord application and
                  agree we can run it on your behalf. You're responsible for it under Discord's
                  terms.
                </li>
                <li>
                  We store the token encrypted and only use it to run Mantra features for your
                  workspace.
                </li>
                <li>We can stop running a custom bot that causes problems.</li>
              </ul>

              <h2>9. Feature requests</h2>
              <ul>
                <li>
                  Ultra workspaces can ask for custom features. We decide what to build, and when.
                </li>
                <li>
                  Anything we build stays part of Mantra. We may offer it to other workspaces too,
                  without sharing your workspace's data.
                </li>
              </ul>

              <h2>10. Your content</h2>
              <ul>
                <li>You keep ownership of what you and your team put into Mantra.</li>
                <li>
                  You give us permission to store, show and process it only as needed to run Mantra
                  for you, and to moderate it as described above.
                </li>
                <li>You confirm you have the right to upload it.</li>
              </ul>

              <h2>11. Beta and availability</h2>
              <p>
                Mantra is in beta. Things will change, and sometimes break. We don't promise it will
                always be available or error-free, and we may change or stop features.
              </p>

              <h2>12. Liability</h2>
              <p>
                Mantra is provided "as is", without warranties. As far as the law allows, we aren't
                liable for indirect or lost-profit damages, lost data, or anything caused by Roblox,
                Discord, or people using Mantra. Our total liability for any claim is limited to
                what you paid us in the 12 months before it, or US$50 if you paid nothing. Some
                places don't allow these limits, so they may not all apply to you.
              </p>

              <h2>13. Ending things</h2>
              <ul>
                <li>You can stop using Mantra and delete your workspaces at any time.</li>
                <li>We can suspend or close accounts and workspaces that break these terms.</li>
                <li>
                  Sections that should keep applying after that, like liability and content
                  permissions, still do.
                </li>
              </ul>

              <h2>14. Changes</h2>
              <p>
                We may update these terms. For meaningful changes, we'll post a notice on the
                dashboard before they apply. If you keep using Mantra after that, you accept the new
                terms.
              </p>

              <h2>15. Contact</h2>
              <p>
                Questions or appeals go to <Link to="/support">Support Central</Link>. Mantra isn't
                affiliated with Roblox Corporation or Discord Inc.
              </p>
            </article>
          }
        />
      </main>
      <SiteFooter />
    </div>
  );
}
