import {requireUser} from '@/lib/auth';
import {adminClient} from '@/lib/supabase/admin';
export const runtime='nodejs';
const PAGE_SIZE=50, MAX_ROWS=10000, MAX_BYTES=8*1024*1024;
type ExportRow=Record<string,unknown>;
type AffiliateExportRow=ExportRow & {id:string;terms_settings_version:number};
type InvoiceExportRow=ExportRow & {invoice_id:string};
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'};
const tooLarge=()=>new Response('Export is too large for this endpoint; contact support.',{status:413,headers});

/**
 * Every user-owned data table must be listed here. Keep this inventory aligned
 * with the explicit-column gdpr_export_user RPC. Integration secrets are
 * intentionally excluded; connection metadata is exportable, OAuth ciphertext
 * and pending authorization material are not.
 *
 * ai_rate_windows has no authenticated SELECT policy by design. Its export
 * reads use the server-only service-role client and always retain the user_id
 * filter below; authenticated users are never granted direct table access.
 */
const TABLES = [
 {name:'profiles',key:'user_id'},
 {name:'profile_field_sources',key:'field'},
 {name:'profile_match_keywords',key:'id'},
 {name:'profile_skills',key:'skill'},
 {name:'profile_languages',key:'language'},
 {name:'profile_work_authorizations',key:'country_code'},
 {name:'profile_certifications',key:'name'},
 {name:'profile_licenses',key:'name'},
 {name:'profile_preferences',key:'user_id'},
 {name:'career_entries',key:'id'},
 {name:'master_cv_versions',key:'id'},
 {name:'original_cvs',key:'id'},
 {name:'profile_imports',key:'id'},
 {name:'job_matches',key:'id'},
 {name:'applications',key:'id'},
 {name:'application_events',key:'id'},
 {name:'interviews',key:'id'},
 {name:'application_documents',key:'id'},
 {name:'application_questions',key:'id'},
 {name:'application_approvals',key:'id'},
 {name:'manual_submissions',key:'id'},
 {name:'reusable_answers',key:'id'},
 {name:'notifications',key:'notif_id'},
 {name:'notification_preferences',key:'user_id'},
 {name:'agent_conversations',key:'id'},
 {name:'agent_messages',key:'id'},
 {name:'ai_usage_observations',key:'id'},
 {name:'ai_tasks',key:'task_id'},
 {name:'ai_rate_windows',key:'window_start'},
 {name:'integration_connections',key:'kind'},
 {name:'billing_customers',key:'user_id'},
 {name:'billing_subscriptions',key:'stripe_subscription_id'},
 {name:'app_logs',key:'log_id'},
] as const;

/** Bounded, keyset-paginated JSON export. Not a transactional snapshot; original files are separate. */
export async function GET(){
 const {db,user}=await requireUser();
 const exported:Record<string,unknown>={};let totalRows=0,bytes=0;
 let privilegedDb:ReturnType<typeof adminClient>|undefined;
 for(const {name:table,key} of TABLES){
  const rows:unknown[]=[];let cursor:string|undefined;
  const sourceDb=table==='ai_rate_windows'?(privilegedDb??=adminClient()):db;
  for(;;){
   let query=sourceDb.from(table).select('*').eq('user_id',user.id).order(key,{ascending:true}).limit(PAGE_SIZE);if(cursor!==undefined)query=query.gt(key,cursor);
   const result=await query;
   if(result.error||!Array.isArray(result.data))return new Response('Export could not be completed. Please try again.',{status:500,headers});
   for(const row of result.data){
    if(++totalRows>MAX_ROWS)return tooLarge();
    bytes+=Buffer.byteLength(JSON.stringify(row),'utf8')+1;if(bytes>MAX_BYTES)return tooLarge();rows.push(row);
   }
   if(result.data.length<PAGE_SIZE)break;
   const last=result.data[result.data.length-1]?.[key];if(typeof last!=='string'||last===cursor)return new Response('Export could not be completed. Please try again.',{status:500,headers});cursor=last;
  }
  exported[table]=rows;
 }
 try {
 // Affiliate programme data is exported through the server-only client because some rows are
 // intentionally not directly selectable by ordinary authenticated users.
 const affiliateDb=adminClient();
 const addRows=(name:string,rows:unknown[])=>{for(const row of rows){if(++totalRows>MAX_ROWS)throw new Error('EXPORT_TOO_LARGE');bytes+=Buffer.byteLength(JSON.stringify(row),'utf8')+1;if(bytes>MAX_BYTES)throw new Error('EXPORT_TOO_LARGE');}exported[name]=rows;};
 const ownAffiliates=await affiliateDb.from('affiliates').select('*').eq('user_id',user.id);
 if(ownAffiliates.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 const affiliateRows=(ownAffiliates.data||[]) as AffiliateExportRow[];
 const affiliateIds=affiliateRows.map(a=>a.id);
 addRows('affiliates',ownAffiliates.data||[]);
 const ownAttributions=await affiliateDb.from('affiliate_attributions').select('*').eq('referred_user_id',user.id);
 const partnerAttributions=affiliateIds.length?await affiliateDb.from('affiliate_attributions').select('*').in('affiliate_id',affiliateIds):{data:[],error:null};
 if(ownAttributions.error||partnerAttributions.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 const attributions=[...((ownAttributions.data||[]) as ExportRow[]),...((partnerAttributions.data||[]) as ExportRow[])].filter((r,i,all)=>all.findIndex(x=>x.id===r.id)===i);
 addRows('affiliate_attributions',attributions);
 const ownCommissions=await affiliateDb.from('affiliate_commissions').select('*').eq('referred_user_id',user.id);
 const partnerCommissions=affiliateIds.length?await affiliateDb.from('affiliate_commissions').select('*').in('affiliate_id',affiliateIds):{data:[],error:null};
 if(ownCommissions.error||partnerCommissions.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 const commissions=[...((ownCommissions.data||[]) as ExportRow[]),...((partnerCommissions.data||[]) as ExportRow[])].filter((r,i,all)=>all.findIndex(x=>x.id===r.id)===i);
 addRows('affiliate_commissions',commissions);
 const ownInvoices=await affiliateDb.from('affiliate_invoice_events').select('*').eq('referred_user_id',user.id);
 const partnerInvoices=affiliateIds.length?await affiliateDb.from('affiliate_invoice_events').select('*').in('affiliate_id',affiliateIds):{data:[],error:null};
 if(ownInvoices.error||partnerInvoices.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 addRows('affiliate_invoice_events',[...((ownInvoices.data||[]) as InvoiceExportRow[]),...((partnerInvoices.data||[]) as InvoiceExportRow[])].filter((r,i,all)=>all.findIndex(x=>x.invoice_id===r.invoice_id)===i));
 const payouts=affiliateIds.length?await affiliateDb.from('affiliate_payouts').select('*').in('affiliate_id',affiliateIds):{data:[],error:null};
 if(payouts.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 addRows('affiliate_payouts',payouts.data||[]);
 const payoutIds=((payouts.data||[]) as ExportRow[]).map(p=>p.id as string);
 const payoutItems=payoutIds.length?await affiliateDb.from('affiliate_payout_items').select('*').in('payout_id',payoutIds):{data:[],error:null};
 if(payoutItems.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 addRows('affiliate_payout_items',payoutItems.data||[]);
 const commissionIds=commissions.map(item=>item.id as string);
 const adjustments=commissionIds.length?await affiliateDb.from('affiliate_commission_adjustments').select('*').in('commission_id',commissionIds):{data:[],error:null};
 if(adjustments.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 addRows('affiliate_commission_adjustments',adjustments.data||[]);
 const clicks=affiliateIds.length?await affiliateDb.from('affiliate_clicks').select('id,affiliate_id,landing_path,referrer_host,clicked_at,expires_at').in('affiliate_id',affiliateIds):{data:[],error:null};
 if(clicks.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 addRows('affiliate_clicks',clicks.data||[]);
 const settingsVersions=[...new Set(affiliateRows.map(a=>a.terms_settings_version))].filter(Boolean);
 const terms=settingsVersions.length?await affiliateDb.from('affiliate_program_settings').select('version,commission_bps,commission_duration_months,attribution_window_days,payment_unlock_count,payout_minimum_minor,payout_currency,refund_hold_days,recruitment_open,geographic_scope,effective_at').in('version',settingsVersions):{data:[],error:null};
 if(terms.error)return new Response('Export could not be completed. Please try again.',{status:500,headers});
 addRows('affiliate_terms_versions',terms.data||[]);
 } catch(error) { if(error instanceof Error&&error.message==='EXPORT_TOO_LARGE')return tooLarge(); return new Response('Export could not be completed. Please try again.',{status:500,headers}); }
 const content=JSON.stringify({exported_at:new Date().toISOString(),account:{id:user.id,email:user.email},note:'Original CV files are not embedded; download them separately from your profile. This export is not a transactional snapshot.',data:exported});
 if(Buffer.byteLength(content,'utf8')>MAX_BYTES)return tooLarge();
 return new Response(content,{headers:{...headers,'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="career-data.json"'}});
}
