import Link from 'next/link';
import {notFound} from 'next/navigation';
import {z} from 'zod';
import {requireUser} from '@/lib/auth';
import {Shell} from '@/components/Shell';
import {calendarEvents,googleConfigured,kinds} from '@/lib/integrations/google';
import {googleAccessToken} from '@/lib/integrations/google-store';
import {microsoftCalendarEvents,microsoftConfigured,microsoftKinds} from '@/lib/integrations/microsoft';
import {microsoftAccessToken} from '@/lib/integrations/microsoft-store';
export const dynamic='force-dynamic';

export default async function IntegrationView({params}:{params:Promise<{kind:string}>}) {
 const parsed=z.enum([...kinds,...microsoftKinds]).safeParse((await params).kind);
 if(!parsed.success)notFound();
 const kind=parsed.data,{db,user}=await requireUser();
 const connection=await db.from('integration_connections').select('account_email,connected_at').eq('user_id',user.id).eq('kind',kind).maybeSingle();
 const google=kind==='gmail'||kind==='google_calendar',mail=kind==='gmail'||kind==='outlook';
 let failure=!!connection.error||!connection.data||!(google?googleConfigured():microsoftConfigured());
 let events:{id:string;summary:string;start:string}[]=[];
 if(!failure&&!mail) {
  try {
   events=kind==='google_calendar'
    ?await calendarEvents(await googleAccessToken(user.id,kind))
    :await microsoftCalendarEvents(await microsoftAccessToken(user.id,kind));
  } catch { failure=true; }
 }
 return <Shell active="/settings" email={user.email||''}>
  <div className="topline">CONNECTIONS <span className="slash">/</span> {kind.replaceAll('_',' ').toUpperCase()}</div>
  <div className="page-heading"><div className="eyebrow"><span className="eyebrow-dot"/> CONNECTION STATUS</div><h1>{mail?'Employer email':'Upcoming events'}<span>.</span></h1><p>{connection.data?.account_email||'Connection unavailable'} · Connected {connection.data?.connected_at?new Date(connection.data.connected_at).toLocaleDateString():'—'}</p></div>
  <Link className="back-link" href="/settings/integrations">← Back to connections</Link>
  {failure?<div className="alert error">Could not retrieve this connection. Check configuration and provider permissions, then reconnect.</div>
   :mail?<section className="panel form-section"><div className="overline">APPLICATION-SCOPED MAIL</div><h3>Your mailbox is connected.</h3><p>Meridian does not display or scan your general inbox here. To contact an employer, open the relevant application. Only conversations you start from that application can be refreshed and imported; message attachments are not fetched.</p><Link className="button button-outline" href="/applications">Open your applications ↗</Link></section>
   :<><p className="disclaimer">Up to twenty upcoming events from the primary or default calendar over the next 30 days.</p>{events.length?events.map(event=><article className="panel integration-item" key={event.id}><strong>{event.summary}</strong><p>{event.start||'Start time unavailable'}</p></article>):<div className="panel empty-state"><h3>No upcoming events returned.</h3></div>}</>}
 </Shell>;
}
