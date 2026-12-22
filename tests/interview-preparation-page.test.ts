import {beforeEach,describe,expect,it,vi} from 'vitest';
vi.mock('server-only',()=>({}));
const m=vi.hoisted(()=>({from:vi.fn(),select:vi.fn(),eq:vi.fn(),order:vi.fn(),limit:vi.fn(),maybeSingle:vi.fn()}));
vi.mock('next/navigation',()=>({notFound:()=>{throw new Error('NOT_FOUND');}}));
vi.mock('@/lib/auth',()=>({requireUser:async()=>({db:{from:m.from},user:{id:'owner-user',email:'owner@example.org'}})}));
import InterviewPreparation from '../src/app/applications/[id]/interview-prep/page';
const id='5bca9447-210f-4c10-90a5-e77b862651a0';
beforeEach(()=>{vi.clearAllMocks();process.env.MERIDIAN_INTERVIEW_COACH_BETA_ENABLED='true';process.env.MERIDIAN_INTERVIEW_COACH_BETA_USER_IDS='owner-user';const q={select:m.select,eq:m.eq,order:m.order,limit:m.limit,maybeSingle:m.maybeSingle};m.from.mockReturnValue(q);m.select.mockReturnValue(q);m.eq.mockReturnValue(q);m.order.mockReturnValue(q);m.limit.mockReturnValue(q);m.maybeSingle.mockResolvedValue({data:{id,jobs:{title:'Role',company:'Example'}},error:null});});
describe('interview preparation access',()=>{
 it('filters application and career entries to the authenticated owner',async()=>{await InterviewPreparation({params:Promise.resolve({id})});expect(m.from).toHaveBeenCalledWith('applications');expect(m.from).toHaveBeenCalledWith('career_entries');expect(m.eq.mock.calls.filter(([column])=>column==='user_id')).toEqual([['user_id','owner-user'],['user_id','owner-user'],['user_id','owner-user']]);});
 it('hides the page when the private beta is disabled',async()=>{process.env.MERIDIAN_INTERVIEW_COACH_BETA_ENABLED='false';await expect(InterviewPreparation({params:Promise.resolve({id})})).rejects.toThrow('NOT_FOUND');expect(m.from).not.toHaveBeenCalled();});
 it('returns not found when the owner cannot access the application',async()=>{m.maybeSingle.mockResolvedValue({data:null,error:null});await expect(InterviewPreparation({params:Promise.resolve({id})})).rejects.toThrow('NOT_FOUND');expect(m.from).not.toHaveBeenCalledWith('career_entries');});
 it('fails safely before querying on malformed ids',async()=>{await expect(InterviewPreparation({params:Promise.resolve({id:'../profile'})})).rejects.toThrow('NOT_FOUND');expect(m.from).not.toHaveBeenCalled();});
 it('shows a safe retry message on application database errors without loading candidate data',async()=>{m.maybeSingle.mockResolvedValue({data:null,error:{message:'unavailable'}});const page=await InterviewPreparation({params:Promise.resolve({id})});expect(page).toBeTruthy();expect(m.from).not.toHaveBeenCalledWith('career_entries');});
});
