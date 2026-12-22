import Link from 'next/link';
import {requireUser} from '@/lib/auth';
import {Shell} from '@/components/Shell';
import {googleConfigured,kinds} from '@/lib/integrations/google';
import {microsoftConfigured,microsoftKinds} from '@/lib/integrations/microsoft';
import {connectGoogle,connectMicrosoft,disconnectIntegration} from './actions';

const details={
 gmail:{title:'Gmail',provider:'Google',mode:'READ & SEND',description:'Send approved messages from your Gmail account and read only the exact employer conversation attached to an application. Meridian does not search unrelated inbox mail or download attachments.',notice:'Google treats Gmail body-reading access as a restricted OAuth scope. Before public launch, Google verification and potentially an independent security assessment are required.'},
 google_calendar:{title:'Google Calendar',provider:'Google',mode:'READ-ONLY',description:'Read up to twenty upcoming primary-calendar event titles and start times over the next 30 days.'},
 outlook:{title:'Outlook',provider:'Microsoft',mode:'READ & SEND',description:'Send approved messages from your Outlook account and read only the exact employer conversation attached to an application. Meridian does not search unrelated inbox mail or download attachments.',notice:'Microsoft delegated Mail.Read and Mail.Send permissions are required. You can disconnect the mailbox at any time.'},
 microsoft_calendar:{title:'Microsoft Calendar',provider:'Microsoft',mode:'READ-ONLY',description:'Read up to twenty upcoming default-calendar event titles and start times over the next 30 days using Calendars.ReadBasic.'},
} as const;

export default async function Integrations({searchParams}:{searchParams:Promise<{error?:string;connected?:string;disconnected?:string}>}) {
 const {db,user}=await requireUser();const p=await searchParams;
 const google=googleConfigured(),microsoft=microsoftConfigured();
 const connections=await db.from('integration_connections').select('kind,account_email,connected_at').eq('user_id',user.id);
 return <Shell active="/settings" email={user.email||''}>
  <div className="topline">YOUR ACCOUNT <span className="slash">/</span> CONNECTIONS</div>
  <div className="page-heading"><div className="eyebrow"><span className="eyebrow-dot"/> YOUR CONNECTIONS</div><h1>You control access<span>.</span></h1><p>Choose which services Meridian can use. Mail can send only after you approve each individual message.</p></div>
  <Link className="back-link" href="/settings">← Back to settings</Link>
  {p.error&&<div className="alert error">{p.error}</div>}
  {p.connected&&<div className="alert">Authorization completed. Your connection is ready to check.</div>}
  {p.disconnected&&<div className="alert">Stored credentials were removed. To revoke provider permissions too, remove this app in the provider’s third-party access settings.</div>}
  {connections.error&&<div className="alert error">Could not load connection status.</div>}
  <div className="studio-note"><strong>Privacy and control.</strong> Mail messages are fetched only within an application conversation you create. Meridian does not perform background mailbox-wide scanning and does not fetch attachments. Disconnect removes the stored credentials; also revoke provider access in your Google or Microsoft account settings when you want to fully revoke consent.</div>
  <div className="readiness-grid">
   {[...kinds,...microsoftKinds].map(kind=>{
    const item=details[kind],connection=connections.data?.find(row=>row.kind===kind);
    const configured=item.provider==='Google'?google:microsoft,connect=item.provider==='Google'?connectGoogle:connectMicrosoft;
    return <section className="panel form-section" key={kind}>
     <div className="overline">{item.mode} · {item.provider.toUpperCase()}</div><h3>{item.title}</h3><p>{item.description}</p>
     {'notice' in item&&<p className="disclaimer">{item.notice}</p>}
     {connection?<><p>Connected as {connection.account_email} · {new Date(connection.connected_at).toLocaleDateString()}</p>
      {kind==='gmail'||kind==='outlook'?<p className="disclaimer">Existing connections must be re-authorized to grant the new send and conversation-read permissions. Reconnect below.</p>:null}
      <form action={connect}><input type="hidden" name="kind" value={kind}/><button className="button button-outline" disabled={!configured||!!connections.error}>Reconnect {item.title} ↗</button></form>
      <Link className="button button-outline" prefetch={false} href="/applications">Open applications ↗</Link>
      <form action={disconnectIntegration} className="integration-disconnect"><input type="hidden" name="kind" value={kind}/><button className="plain-button danger">Disconnect and remove stored credentials</button></form>
     </>:<><p>{configured?'Not connected':'Not configured by the owner'}</p>{configured&&!connections.error&&<form action={connect}><input type="hidden" name="kind" value={kind}/><button className="button button-outline">Connect {item.title} ↗</button></form>}</>}
    </section>;
   })}
  </div>
 </Shell>;
}
