import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({adminFrom:vi.fn(),queueInsert:vi.fn(),queueSelect:vi.fn(),queueMaybeSingle:vi.fn()}));
vi.mock('@/lib/supabase/admin',()=>({adminClient:()=>({from:m.adminFrom})}));
import {notifyUser,getNotificationPreferences} from '../src/lib/notifications/notifier';
const UID='00000000-0000-4000-8000-000000000333',EMAIL='candidate@example.org';
function dbWith(opts:{prefs?:Record<string,boolean>|null;rpcData?:unknown;rpcError?:unknown;insertData?:unknown;insertError?:unknown}={}) {
 const rpc=vi.fn().mockResolvedValue({data:opts.rpcData===undefined?'notification-1':opts.rpcData,error:opts.rpcError??null});
 const preferenceBuilder={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),single:vi.fn().mockResolvedValue({data:opts.prefs??null,error:null}),maybeSingle:vi.fn().mockResolvedValue({data:opts.prefs??null,error:null})};
 const notificationBuilder={insert:vi.fn().mockReturnThis(),select:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:opts.insertData===undefined?{notif_id:'notification-1'}:opts.insertData,error:opts.insertError??null})};
 const from=vi.fn((table:string)=>table==='notification_preferences'?preferenceBuilder:notificationBuilder);
 return {db:{from,rpc} as never,rpc,from,notificationBuilder,preferenceBuilder};
}
beforeEach(()=>{
 vi.clearAllMocks();
 m.queueInsert.mockReturnThis();m.queueSelect.mockReturnThis();m.queueMaybeSingle.mockResolvedValue({data:{id:'outbox-1'},error:null});
 m.adminFrom.mockImplementation(()=>({insert:m.queueInsert,select:m.queueSelect,maybeSingle:m.queueMaybeSingle}));
});
describe('notification email outbox enqueue',()=>{
 it('queues an email only after a new notification is persisted and the category is opted in',async()=>{
  const {db,rpc}=dbWith({prefs:{match_alerts:true}});
  const result=await notifyUser(db,{userId:UID,email:EMAIL,type:'match_alert',title:'New match',message:'A role matches your profile.'});
  expect(result).toEqual({inApp:true,email:true});
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(m.queueInsert).toHaveBeenCalledWith(expect.objectContaining({notification_id:'notification-1',user_id:UID,recipient_email:EMAIL,subject:'New match',body:'A role matches your profile.'}));
 });
 it('keeps email disabled for users without an explicit preference row',async()=>{
  const {db}=dbWith({prefs:null});
  const result=await notifyUser(db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body'});
  expect(result).toEqual({inApp:true,email:false});expect(m.queueInsert).not.toHaveBeenCalled();
 });
 it('does not enqueue a duplicate or failed notification',async()=>{
  const duplicate=dbWith({prefs:{match_alerts:true},rpcData:null});
  expect(await notifyUser(duplicate.db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body'})).toEqual({inApp:false,email:false});
  expect(m.queueInsert).not.toHaveBeenCalled();
  const failed=dbWith({prefs:{match_alerts:true},rpcData:null,rpcError:{message:'unavailable'}});
  expect(await notifyUser(failed.db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body'})).toEqual({inApp:false,email:false});
  expect(m.queueInsert).not.toHaveBeenCalled();
 });
 it('does not enqueue if the outbox insert fails while preserving the in-app notice',async()=>{
  m.queueMaybeSingle.mockResolvedValue({data:null,error:{message:'outbox unavailable'}});
  const {db}=dbWith({prefs:{application_updates:true}});
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'application',title:'Update',message:'Body'})).toEqual({inApp:true,email:false});
 });
 it('does not queue without a recipient address or when opt-out is explicit',async()=>{
  const optedOut=dbWith({prefs:{match_alerts:false}});
  expect(await notifyUser(optedOut.db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body'})).toEqual({inApp:true,email:false});
  const missing=dbWith({prefs:{match_alerts:true}});
  expect(await notifyUser(missing.db,{userId:UID,type:'match_alert',title:'Match',message:'Body'})).toEqual({inApp:true,email:false});
  expect(m.queueInsert).not.toHaveBeenCalled();
 });
 it('fails closed on malformed notification types and defaults preferences off',async()=>{
  const {db}=dbWith({prefs:null});
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'invalid' as never,title:'X',message:'Y'})).toEqual({inApp:false,email:false});
  expect(await getNotificationPreferences(db,UID)).toEqual({match_alerts:false,subscription_reminders:false,security_alerts:false,application_updates:false});
 });
 it('uses the service-role notification insert id as the outbox foreign key',async()=>{
  const {db,notificationBuilder}=dbWith({prefs:{security_alerts:true}});
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'security',title:'Alert',message:'Body',useServiceRolePersistence:true})).toEqual({inApp:true,email:true});
  expect(notificationBuilder.insert).toHaveBeenCalledWith(expect.objectContaining({user_id:UID,type:'security'}));
  expect(m.queueInsert).toHaveBeenCalledWith(expect.objectContaining({notification_id:'notification-1'}));
 });
});
