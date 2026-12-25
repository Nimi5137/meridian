import {vi} from 'vitest';
vi.mock('server-only',()=>({}));
import {afterEach,describe,expect,it} from 'vitest';
import {interviewCoachEnabledFor} from '../src/lib/features/interview-coach';

afterEach(()=>{delete process.env.MERIDIAN_INTERVIEW_COACH_BETA_ENABLED;delete process.env.MERIDIAN_INTERVIEW_COACH_BETA_USER_IDS;});

describe('private interview coach beta flag',()=>{
  it('is disabled unless both the switch and a user allowlist are present',()=>{
    expect(interviewCoachEnabledFor('candidate')).toBe(false);
    process.env.MERIDIAN_INTERVIEW_COACH_BETA_ENABLED='true';
    expect(interviewCoachEnabledFor('candidate')).toBe(false);
    process.env.MERIDIAN_INTERVIEW_COACH_BETA_USER_IDS='candidate';
    expect(interviewCoachEnabledFor('candidate')).toBe(true);
  });
  it('does not accept blank or unlisted identities',()=>{
    process.env.MERIDIAN_INTERVIEW_COACH_BETA_ENABLED='true';
    process.env.MERIDIAN_INTERVIEW_COACH_BETA_USER_IDS='one, two';
    expect(interviewCoachEnabledFor('')).toBe(false);
    expect(interviewCoachEnabledFor('three')).toBe(false);
    expect(interviewCoachEnabledFor('two')).toBe(true);
  });
});
