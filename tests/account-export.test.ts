import {beforeEach,describe,expect,it,vi} from 'vitest';
const m=vi.hoisted(()=>({requireUser:vi.fn(),adminClient:vi.fn()}));
vi.mock('@/lib/auth',()=>({requireUser:m.requireUser}));
vi.mock('@/lib/supabase/admin',()=>({adminClient:m.adminClient}));
import {GET} from '../src/app/account/export/route';
const uid='00000000-0000-4000-8000-000000000211';
type Row=Record<string,string>;
function database(tables:Record<string,Row[]>,failure?:string){
 const calls:{table:string;owner:string;cursor?:string;limit:number}[]=[];
 const db={from:(table:string)=>({select:()=>{let owner='',key='id',cursor:string|undefined,limit=0;const q={eq:(_col:string,value:string)=>{owner=value;return q;},order:(name:string)=>{key=name;return q;},limit:(count:number)=>{limit=count;return q;},gt:(_name:string,value:string)=>{cursor=value;return q;},then:(resolve:(value:{data:Row[]|null;error:unknown})=>unknown)=>{calls.push({table,owner,cursor,limit});const data=(tables[table]||[]).filter(row=>cursor===undefined||row[key]>cursor).sort((a,b)=>a[key].localeCompare(b[key])).slice(0,limit);return Promise.resolve(resolve({data:table===failure?null:data,error:table===failure?'database error':null}));}};return q;}})};
 return {db,calls};
}
beforeEach(()=>{vi.clearAllMocks();m.adminClient.mockReturnValue(database({}).db);});
describe('account export',()=>{
 it('uses owner-scoped keyset pagination and includes interviews',async()=>{const rows=Array.from({length:51},(_,i)=>({id:String(i).padStart(3,'0'),title:`Interview ${i}`}));const {db,calls}=database({interviews:rows});m.requireUser.mockResolvedValue({db,user:{id:uid,email:'test@example.org'}});const response=await GET();expect(response.status).toBe(200);expect(response.headers.get('cache-control')).toBe('private, no-store');const result=await response.json();expect(result.data.interviews).toHaveLength(51);expect(calls.every(c=>c.owner===uid&&c.limit===50)).toBe(true);expect(calls.filter(c=>c.table==='interviews').map(c=>c.cursor)).toEqual([undefined,'049']);expect(result.note).toContain('not a transactional snapshot');});
 it('includes normalized profile data, agent history, notifications and operational account records',async()=>{
  const {db,calls}=database({
   profile_skills:[{user_id:uid,skill:'TypeScript'}],
   profile_match_keywords:[{user_id:uid,id:'keyword-1',keyword:'Python',review_state:'accepted'}],
   profile_languages:[{user_id:uid,language:'English'}],
   notifications:[{user_id:uid,notif_id:'notification-1',title:'New match'}],
   notification_preferences:[{user_id:uid,match_alerts:'true'}],
   agent_conversations:[{user_id:uid,id:'conversation-1'}],
   agent_messages:[{user_id:uid,id:'message-1',text:'Career discussion'}],
   ai_tasks:[{user_id:uid,task_id:'task-1',type:'career'}],
   billing_customers:[{user_id:uid,stripe_customer_id:'cus_test'}],
   app_logs:[{user_id:uid,log_id:'log-1',event:'profile_saved'}],
  });
  m.requireUser.mockResolvedValue({db,user:{id:uid,email:'test@example.org'}});
  const response=await GET();const result=await response.json();
  expect(response.status).toBe(200);
  expect(result.data.profile_skills).toHaveLength(1);
  expect(result.data.profile_match_keywords).toHaveLength(1);
  expect(result.data.profile_match_keywords[0].keyword).toBe('Python');
  expect(result.data.profile_languages).toHaveLength(1);
  expect(result.data.notifications).toHaveLength(1);
  expect(result.data.notification_preferences).toHaveLength(1);
  expect(result.data.agent_conversations).toHaveLength(1);
  expect(result.data.agent_messages).toHaveLength(1);
  expect(result.data.ai_tasks).toHaveLength(1);
  expect(result.data.billing_customers).toHaveLength(1);
  expect(result.data.app_logs).toHaveLength(1);
  expect(calls.every(c=>c.owner===uid)).toBe(true);
  expect(calls.map(c=>c.table)).not.toContain('integration_secrets');
  expect(calls.map(c=>c.table)).not.toContain('integration_oauth_pending');
 });
 it('exports AI rate windows via the server-only client without granting authenticated table access',async()=>{
  const authenticated=database({});
  const privileged=database({ai_rate_windows:[{user_id:uid,window_start:'2026-12-19T10:00:00.000Z',requests:'3'}]});
  m.requireUser.mockResolvedValue({db:authenticated.db,user:{id:uid,email:'test@example.org'}});
  m.adminClient.mockReturnValue(privileged.db);
  const response=await GET();const result=await response.json();
  expect(response.status).toBe(200);
  expect(result.data.ai_rate_windows).toHaveLength(1);
  expect(authenticated.calls.some(c=>c.table==='ai_rate_windows')).toBe(false);
  expect(privileged.calls.filter(call=>call.table==='ai_rate_windows')).toEqual([{table:'ai_rate_windows',owner:uid,cursor:undefined,limit:50}]);
  expect(privileged.calls.some(call=>call.table==='affiliates'&&call.owner===uid)).toBe(true);
  expect(m.adminClient).toHaveBeenCalledTimes(2);
 });
 it('fails without returning a partial export on a query error',async()=>{const {db}=database({},'interviews');m.requireUser.mockResolvedValue({db,user:{id:uid}});const response=await GET();expect(response.status).toBe(500);expect(await response.text()).not.toContain('database error');});
 it('rejects exports over the byte limit even if row counts are small',async()=>{const {db}=database({profiles:[{user_id:uid,summary:'é'.repeat(4*1024*1024+1)}]});m.requireUser.mockResolvedValue({db,user:{id:uid}});const response=await GET();expect(response.status).toBe(413);expect(response.headers.get('cache-control')).toBe('private, no-store');});
 it('rejects exports over the global row limit',async()=>{const rows=Array.from({length:10001},(_,i)=>({id:String(i).padStart(6,'0')}));const {db}=database({interviews:rows});m.requireUser.mockResolvedValue({db,user:{id:uid}});expect((await GET()).status).toBe(413);});
});
