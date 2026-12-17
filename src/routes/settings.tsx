import { createFileRoute, Link } from '@tanstack/react-router';
import { useServerFn } from '@tanstack/react-start';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { UserRound, ArrowUpRight, ShieldCheck, Check } from 'lucide-react';
import { Shell } from '@/components/mantra/shell';
import { useMantraAuth } from '@/components/mantra/auth-context';
import { getProfile, saveProfile } from '@/lib/workspaces.functions';
import { profileSchema } from '@/lib/workspace-schema';
import { toast } from 'sonner';
export const Route = createFileRoute('/settings')({ head: () => ({ meta: [{ title: 'Settings | Mantra' }, { name: 'description', content: 'Manage your Mantra profile and account.' }, { property: 'og:title', content: 'Mantra settings' }, { property: 'og:description', content: 'Make your workspace yours.' }, { property: 'og:type', content: 'website' }, { name: 'twitter:card', content: 'summary_large_image' }] }), component: Settings });
function Settings() {
 const { user } = useMantraAuth(); const load = useServerFn(getProfile); const save = useServerFn(saveProfile); const client = useQueryClient(); const { data } = useQuery({ queryKey: ['profile', user?.id], queryFn: () => load(), enabled: !!user });
 const mutation = useMutation({ mutationFn: save, onSuccess: () => { client.invalidateQueries({ queryKey: ['profile'] }); toast.success('Profile saved.'); }, onError: e => toast.error(e.message) });
 return <Shell title="Settings"><div className="page-heading"><div><div className="eyebrow">MAKE IT YOURS</div><h1>Your account, your way.</h1><p>Manage the little details that make your workspace feel like home.</p></div><UserRound size={28}/></div><section className="panel settings-panel"><h2>Profile</h2><p>These details are private to your account.</p>{!user ? <div className="signin-callout"><ShieldCheck size={30}/><h3>Your account starts with you.</h3><p>Sign in with Roblox or Discord to manage your profile.</p><Link to="/auth" className="button-primary">Sign in <ArrowUpRight size={16}/></Link></div> : <form key={data?.display_name ?? 'profile'} onSubmit={e => { e.preventDefault(); const form = new FormData(e.currentTarget); const parsed = profileSchema.safeParse({ display_name: form.get('display_name'), roblox_username: form.get('roblox_username') }); if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? 'Check your details.'); return; } mutation.mutate({ data: parsed.data }); }}><label>Display name<input name="display_name" defaultValue={data?.display_name ?? ''} required/></label><label>Roblox username<input name="roblox_username" defaultValue={data?.roblox_username ?? ''}/></label><p className="setup-note">A display username is not a verified Roblox identity. Verification will be handled by the connected bot.</p><button className="button-primary" disabled={mutation.isPending}><Check size={16}/>{mutation.isPending ? 'Saving...' : 'Save profile'}</button></form>}</section></Shell>;
}
