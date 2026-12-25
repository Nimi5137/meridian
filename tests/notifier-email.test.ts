import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {notifyUser,getNotificationPreferences} from '../src/lib/notifications/notifier';
const UID='00000000-0000-4000-8000-000000000333',EMAIL='candidate@example.org';
function dbWith(result:unknown={data:[{notification_id:'notification-1',email_queued:true}],error:null}) {
 const rpc=vi.fn().mockResolvedValue(result);
 const prefBuilder={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),single:vi.fn().mockResolvedValue({data:null,error:{message:'not found'}}),maybeSingle:vi.fn().mockResolvedValue({data:null,error:{message:'not found'}}),upsert:vi.fn().mockResolvedValue({error:null})};
 const from=vi.fn(()=>prefBuilder);
 return {db:{rpc,from} as never,rpc,from,prefBuilder};
}
beforeEach(()=>vi.clearAllMocks());
describe('atomic notification email outbox',()=>{
 it('creates the in-app notice and opted-in email queue in one RPC',async()=>{
  const {db,rpc}=dbWith();
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'match_alert',title:'New match',message:'A role matches your profile.'})).toEqual({inApp:true,email:true});
  expect(rpc).toHaveBeenCalledWith('notify_user_with_email_outbox',{
   p_user_id:UID,p_type:'match_alert',p_title:'New match',p_message:'A role matches your profile.',
   p_dedup_key:null,p_email:EMAIL,p_respect_preference_for_in_app:false,
  });
 });
 it('keeps new-account emails disabled when no explicit preference row exists',async()=>{
  const {db,rpc}=dbWith({data:[{notification_id:'notification-1',email_queued:false}],error:null});
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body'})).toEqual({inApp:true,email:false});
  expect(rpc).toHaveBeenCalledWith('notify_user_with_email_outbox',expect.objectContaining({p_email:EMAIL}));
 });
 it('does not enqueue duplicates, failures or emails for unconfigured preference categories',async()=>{
  const duplicate=dbWith({data:[{notification_id:null,email_queued:false}],error:null});
  expect(await notifyUser(duplicate.db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body',dedupKey:'same-event'})).toEqual({inApp:false,email:false});
  const failed=dbWith({data:null,error:{message:'database unavailable'}});
  expect(await notifyUser(failed.db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body'})).toEqual({inApp:false,email:false});
  const system=dbWith({data:[{notification_id:'notification-2',email_queued:false}],error:null});
  await notifyUser(system.db,{userId:UID,email:EMAIL,type:'system',title:'System',message:'Body'});
  expect(system.rpc.mock.calls[0][1]).toMatchObject({p_email:null});
 });
 it('lets the database suppress in-app delivery when the event requires opt-in',async()=>{
  const {db,rpc}=dbWith({data:[{notification_id:null,email_queued:false}],error:null});
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'match_alert',title:'Match',message:'Body',respectPreferenceForInApp:true})).toEqual({inApp:false,email:false});
  expect(rpc).toHaveBeenCalledWith('notify_user_with_email_outbox',expect.objectContaining({p_respect_preference_for_in_app:true}));
 });
 it('fails closed on malformed types and invalid deduplication keys',async()=>{
  const {db,rpc}=dbWith();
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'invalid' as never,title:'X',message:'Y'})).toEqual({inApp:false,email:false});
  expect(await notifyUser(db,{userId:UID,email:EMAIL,type:'match_alert',title:'X',message:'Y',dedupKey:'x'.repeat(201)})).toEqual({inApp:false,email:false});
  expect(rpc).not.toHaveBeenCalled();
 });
 it('defaults preference reads to off and keeps updates partial',async()=>{
  const {db,prefBuilder}=dbWith();
  expect(await getNotificationPreferences(db,UID)).toEqual({match_alerts:false,subscription_reminders:false,security_alerts:false,application_updates:false});
  expect(prefBuilder.upsert).not.toHaveBeenCalled();
 });
});
