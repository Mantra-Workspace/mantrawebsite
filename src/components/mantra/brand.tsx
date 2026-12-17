import logo from '@/assets/mantra-logo.asset.json';
export function Brand({ large = false }: { large?: boolean }) {
  return <span className={`brand ${large ? 'brand-large' : ''}`}><span className="brand-icon"><img src={logo.url} alt="" width="42" height="42" /></span><span>mantra<span className="brand-dot">.</span></span></span>;
}
export function RobloxIcon() { return <span className="roblox-mark" aria-hidden="true"><span /></span>; }
export function DiscordIcon() { return <svg width="22" height="20" viewBox="0 0 24 20" fill="currentColor" aria-hidden="true"><path d="M20.4 1.7A20 20 0 0 0 15.5.2l-.6 1.2a18 18 0 0 0-5.8 0L8.5.2A20 20 0 0 0 3.6 1.7C.5 6.3-.3 10.8.1 15.2a20 20 0 0 0 6 3l1.2-2a12 12 0 0 1-1.9-.9l.5-.4a14 14 0 0 0 12.2 0l.5.4a12 12 0 0 1-1.9.9l1.2 2a20 20 0 0 0 6-3c.5-5.1-.8-9.5-3.6-13.5ZM8 12.5c-1.2 0-2.1-1.1-2.1-2.4S6.8 7.7 8 7.7s2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Zm8 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.1 1.1 2.1 2.4-.9 2.4-2.1 2.4Z"/></svg>; }
