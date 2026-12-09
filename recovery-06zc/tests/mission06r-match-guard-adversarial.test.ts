import {describe,expect,it} from 'vitest';  
import {  
 applyEvidenceSufficiencyGuard,  
 assessClaim,  
 buildCandidateEvidence,  
 MATCH_INSUFFICIENT_EVIDENCE_SCORE_CAP,  
 MATCH_LOW_SIGNAL_SCORE_CAP,  
 MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP,  
 MATCH_UNSUPPORTED_CLAIM_SCORE_CAP,  
 MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP,  
 type CandidateEvidence,  
 type MatchAnalysis,  
} from '../src/lib/jobs/match';  
  
const high:MatchAnalysis={  
 score:95,  
 explanation:'Strong alignment with the role requirements.',  
 strengths:['Relevant experience'],  
 gaps:[],  
 eligibility_concerns:[],  
 opportunities:[],  
};  
  
function ev(profile:Record<string,unknown>,careerEntries:Record<string,unknown>[]=[]):CandidateEvidence{  
 return buildCandidateEvidence({profile,careerEntries});  
}  
  
/**  
 * Mission 06T/06U adversarial regression for the evidence-sufficiency guard.  
 *  
 * Asserts that the length-only bypasses remain CAUGHT and that the structured  
 * evidence model (06U A/B/C) keeps unsupported claims out of the verified  
 * strengths. Every case is a deliberate attempt to defeat the guard.  
 */  
describe('Mission 06T/06U — match guard adversarial regression', () => {  
 it('1. meaningful complete description with grounded strengths passes through', () => {  
  const desc='We are seeking a senior software engineer with experience in TypeScript, PostgreSQL and distributed systems to build and operate a global career platform.';  
  const candidate='I am a senior software engineer with relevant experience in TypeScript and PostgreSQL and have built distributed systems.';  
  const r=applyEvidenceSufficiencyGuard({description:desc,analysis:high,candidateEvidence:ev({summary:candidate})});  
  expect(r.score).toBe(high.score);  
  expect(r.strengths).toContain('Relevant experience');  
 });  
  
 it('2. very short description is capped', () => {  
  const r=applyEvidenceSufficiencyGuard({description:'Job',analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_INSUFFICIENT_EVIDENCE_SCORE_CAP);  
 });  
  
 it('3. long description of ONLY boilerplate is capped (06R bypass fixed)', () => {  
  const boilerplate=Array.from({length:20},()=>'lorem ipsum dolor sit amet').join(' ');  
  const r=applyEvidenceSufficiencyGuard({description:boilerplate,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_LOW_SIGNAL_SCORE_CAP);  
  expect(r.score).not.toBe(high.score);  
 });  
  
 it('4. long description of irrelevant repeated text is capped (06R bypass fixed)', () => {  
  const irrelevant='apply now apply now apply now apply now apply now apply now apply now apply now apply now apply now apply now';  
  const r=applyEvidenceSufficiencyGuard({description:irrelevant,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_LOW_SIGNAL_SCORE_CAP);  
 });  
  
 it('5. long description with no actual qualifications is capped', () => {  
  const noQuals='We are a company. We hire people. We need staff. Join our team. We grow together. We value hard work. Apply to work with us today now.';  
  const r=applyEvidenceSufficiencyGuard({description:noQuals,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_LOW_SIGNAL_SCORE_CAP);  
 });  
  
 it('6. description with explicit mandatory requirements ungrounded is capped', () => {  
  const withReqs='Must have 5 years of PostgreSQL experience and a certified AWS solutions architect credential. Required: Python and React.';  
  const r=applyEvidenceSufficiencyGuard({description:withReqs,analysis:high,candidateEvidence:ev({summary:'I am a friendly team player.'})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP);  
 });  
  
 it('7. contradictory/ambiguous requirements are not silently trusted', () => {  
  const contradictory='Requires both senior and junior experience. Must be remote and on-site. Zero to ten years of experience.';  
  const r=applyEvidenceSufficiencyGuard({description:contradictory,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP);  
 });  
  
 it('8. HTML/script/markup: visible text below threshold is capped; markup is stripped', () => {  
  const scriptOnly='<script>alert(1)</script><script>alert(2)</script>';  
  const r=applyEvidenceSufficiencyGuard({description:scriptOnly,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_INSUFFICIENT_EVIDENCE_SCORE_CAP);  
  const rich='<div><p>We are seeking a senior backend engineer to design build test and operate resilient distributed services.</p></div>';  
  const candidate='I am a senior backend engineer with relevant experience designing, building, testing and operating resilient distributed services.';  
  expect(applyEvidenceSufficiencyGuard({description:rich,analysis:high,candidateEvidence:ev({summary:candidate})}).score).toBe(high.score);  
 });  
  
 it('9. missing requirements: adequate description with ungrounded mandatory reqs is capped', () => {  
  const noReqs='We are seeking a senior engineer. You will build systems. Must have five years of experience and a security clearance.';  
  const r=applyEvidenceSufficiencyGuard({description:noReqs,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP);  
 });  
  
 it('10. unknown requirements: not silently treated as satisfied', () => {  
  const unknownReqs='The role may require unclear qualifications. Some skills might be needed. Possibly experience is expected. Must be eligible to work in Germany.';  
  const r=applyEvidenceSufficiencyGuard({description:unknownReqs,analysis:high,candidateEvidence:ev({})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP);  
 });  
  
 it('11. guard never fabricates strengths and only downgrades the score', () => {  
  const r=applyEvidenceSufficiencyGuard({description:'Hi',analysis:high,candidateEvidence:ev({})});  
  expect(r.strengths).toEqual([]);  
  expect(r.score).toBeLessThanOrEqual(MATCH_INSUFFICIENT_EVIDENCE_SCORE_CAP);  
 });  
  
 it('12. unsupported strength claims are removed from strengths, not warned-and-shown', () => {  
  const analysis={...high,strengths:['PMP certified','CFA charterholder','AWS architect']};  
  const r=applyEvidenceSufficiencyGuard({description:RICH(),analysis,candidateEvidence:ev({experience_summary:'I have PostgreSQL experience.'})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_UNSUPPORTED_CLAIM_SCORE_CAP);  
  expect(r.strengths).toHaveLength(0);  
  expect(r.evidence.unverifiedClaims).toHaveLength(3);  
 });  
  
 it('13. contradicted claims cap lower and are excluded from strengths', () => {  
  const analysis={...high,strengths:['AWS certified']};  
  const r=applyEvidenceSufficiencyGuard({description:RICH(),analysis,candidateEvidence:ev({summary:'I am not certified in AWS.'})});  
  expect(r.score).toBeLessThanOrEqual(MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP);  
  expect(r.strengths).toHaveLength(0);  
  expect(r.evidence.contradictedClaims).toContain('AWS certified');  
 });  
  
 it('14. a compound mandatory requirement is not satisfied by a partial keyword overlap', () => {  
  const desc='Must have AWS and Kubernetes experience.';  
  const r=applyEvidenceSufficiencyGuard({description:desc,analysis:{...high,strengths:[]},candidateEvidence:ev({skills:'AWS'})});  
  expect(r.evidence.unverifiedMandatory.length).toBeGreaterThan(0);  
  expect(r.score).toBeLessThanOrEqual(MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP);  
 });  
});  
  
/**  
 * Mission 06V Part B — qualification-subject association (adversarial).  
 *  
 * The qualification term must be EXPLICITLY associated with the claimed subject  
 * in the same clause; mere co-occurrence in one sentence is insufficient. These  
 * cases reproduce the exact Mission06U-review failure where co-occurrence was  
 * treated as an association.  
 */  
describe('Mission 06V Part B — qualification-subject association (adversarial)', () => {  
 it('VB1. "I use AWS and hold a PMP certification." -> AWS certification UNVERIFIED', () => {  
  const e=ev({summary:'I use AWS and hold a PMP certification.'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment==='supported'||a.assessment==='equivalent').toBe(false);  
  expect(a.assessment).toBe('unverified');  
 });  
 it('VB2. same statement -> PMP certification MAY be supported', () => {  
  const e=ev({summary:'I use AWS and hold a PMP certification.'});  
  const a=assessClaim('PMP certification',e);  
  expect(a.assessment).toBe('supported');  
 });  
 it('VB3. "I have AWS experience but no AWS certification." -> AWS certification CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS experience but no AWS certification.'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment).toBe('contradicted');  
 });  
 it('VB4. genuine credential phrasing (hold the AWS Certified Solutions Architect credential) MAY be supported', () => {  
  const e=ev({certifications:'I hold the AWS Certified Solutions Architect credential.'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment).toBe('supported');  
 });  
 it('VB5. genuine credential phrasing (certified as an AWS Solutions Architect) MAY be supported', () => {  
  const e=ev({certifications:'I am certified as an AWS Solutions Architect.'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment).toBe('supported');  
 });  
 it('VB6. AWS in one clause + unrelated cert in another must NOT establish AWS certification', () => {  
  const e=ev({summary:'I use AWS. I hold a PMP certification.'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment==='supported'||a.assessment==='equivalent').toBe(false);  
 });  
 it('VB7. separate profile fields stay isolated (AWS skills + PMP cert != AWS cert)', () => {  
  const e=ev({skills:'AWS',certifications:'PMP'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment==='supported'||a.assessment==='equivalent').toBe(false);  
 });  
 it('VB8. general product usage is not a qualification (never inferred)', () => {  
  const e=ev({summary:'I use AWS at my current job.'});  
  const a=assessClaim('AWS certification',e);  
  expect(a.assessment==='supported'||a.assessment==='equivalent').toBe(false);  
 });  
});  
  
/**  
 * Mission 06W Part B — credential possession (adversarial).  
 *  
 * A certification claim is supported ONLY by an explicit possession/award  
 * relationship. Category co-occurrence alone never establishes that the  
 * candidate holds the credential.  
 */  
describe('Mission 06W Part B — credential possession (adversarial)', () => {  
 const notSupported=(a:string):boolean=>a!=='supported'&&a!=='equivalent';  
 it('WB1. "I use AWS certification management software." -> unverified', () => {  
  const e=ev({summary:'I use AWS certification management software.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB2. "I am studying AWS certification requirements." -> unverified', () => {  
  const e=ev({summary:'I am studying AWS certification requirements.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB3. "I help candidates prepare for AWS certification." -> unverified', () => {  
  const e=ev({summary:'I help candidates prepare for AWS certification.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB4. "I manage projects involving AWS-certified professionals." -> unverified', () => {  
  const e=ev({summary:'I manage projects involving AWS-certified professionals.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB5. "I am familiar with AWS certification programs." -> unverified', () => {  
  const e=ev({summary:'I am familiar with AWS certification programs.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB6. "I have experience implementing AWS certification workflows." -> unverified', () => {  
  const e=ev({summary:'I have experience implementing AWS certification workflows.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB7. "I am interested in obtaining AWS certification." -> unverified', () => {  
  const e=ev({summary:'I am interested in obtaining AWS certification.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB8. "I plan to pursue AWS certification." -> unverified', () => {  
  const e=ev({summary:'I plan to pursue AWS certification.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB9. "I am preparing to take the AWS certification exam." -> unverified', () => {  
  const e=ev({summary:'I am preparing to take the AWS certification exam.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB10. "I teach AWS certification courses." -> unverified', () => {  
  const e=ev({summary:'I teach AWS certification courses.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB11. "My colleague holds AWS certification." -> unverified (third party)', () => {  
  const e=ev({summary:'My colleague holds AWS certification.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB12. "I manage a team of AWS-certified engineers." -> unverified', () => {  
  const e=ev({summary:'I manage a team of AWS-certified engineers.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('WB13. "I hold the AWS Certified Solutions Architect credential." -> supported', () => {  
  const e=ev({certifications:'I hold the AWS Certified Solutions Architect credential.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('WB14. "I am certified as an AWS Solutions Architect." -> supported', () => {  
  const e=ev({certifications:'I am certified as an AWS Solutions Architect.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('WB15. "I hold an AWS certification." -> supported', () => {  
  const e=ev({certifications:'I hold an AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('WB16. "I obtained the AWS Certified Solutions Architect certification in 2024." -> supported', () => {  
  const e=ev({certifications:'I obtained the AWS Certified Solutions Architect certification in 2024.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('WB17. "I hold PMP certification and use AWS." -> AWS unverified; PMP supported', () => {  
  const e=ev({summary:'I hold PMP certification and use AWS.'});  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('WB18. "I hold AWS and PMP certifications." -> both supported (unambiguous)', () => {  
  const e=ev({summary:'I hold AWS and PMP certifications.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('WB19. "I hold AWS certification, but I am not PMP certified." -> AWS supported; PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification, but I am not PMP certified.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('WB20. "I do not hold AWS certification, but I use AWS daily." -> cert contradicted; experience supported', () => {  
  const e=ev({summary:'I do not hold AWS certification, but I use AWS daily.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('WB21. misleading clause order: possession after negation still scoped', () => {  
  const e=ev({summary:'I am not PMP certified, but I hold AWS certification.'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('WB22. general skill evidence is unaffected by the certification rule', () => {  
  const e=ev({experience_summary:'I have five years of AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
});  
  
/**  
 * Mission 06X — credential predicate boundaries (adversarial).  
 *  
 * A credential is supported ONLY when a SINGLE predicate's object span contains  
 * BOTH the required subject AND the credential category, and that predicate is a  
 * possession/award relationship. A possession verb must not inherit the object  
 * of a later predicate, and a later predicate must not inherit an earlier  
 * possession. These cases exercise the actual production assessment path  
 * (assessClaim), not just an internal helper.  
 */  
describe('Mission 06X — credential predicate boundaries (adversarial)', () => {  
 const xNotSupported=(a:string):boolean=>a!=='supported'&&a!=='equivalent';  
  
 // --- Required acceptance cases (section 2 table) ---  
 it('XB1. "I hold AWS certification and have PMP experience." -> PMP NOT SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have PMP experience.'});  
  expect(xNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('XB2. "I hold AWS certification and need PMP certification." -> PMP NOT SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and need PMP certification.'});  
  expect(xNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('XB3. "I hold AWS certification and have five years of PMP experience." -> PMP NOT SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have five years of PMP experience.'});  
  expect(xNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('XB4. "I have AWS experience and hold PMP certification." -> AWS NOT SUPPORTED', () => {  
  const e=ev({summary:'I have AWS experience and hold PMP certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB5. "I hold AWS certification and have PMP certification." -> PMP SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have PMP certification.'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB6. "I hold AWS and PMP certifications." -> BOTH SUPPORTED (shared object)', () => {  
  const e=ev({summary:'I hold AWS and PMP certifications.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB7. "I have PMP experience but do not hold PMP certification." -> PMP CONTRADICTED', () => {  
  const e=ev({summary:'I have PMP experience but do not hold PMP certification.'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('XB8. "I hold PMP certification but need AWS certification." -> AWS NOT SUPPORTED', () => {  
  const e=ev({summary:'I hold PMP certification but need AWS certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB9. "I need AWS certification and hold PMP certification." -> AWS NOT SUPPORTED', () => {  
  const e=ev({summary:'I need AWS certification and hold PMP certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB10. "I need AWS certification and hold PMP certification." -> PMP SUPPORTED', () => {  
  const e=ev({summary:'I need AWS certification and hold PMP certification.'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Predicate-order and coordination variations ---  
 it('XB11. possession verb followed by an unrelated predicate (use)', () => {  
  const e=ev({summary:'I hold PMP certification and use AWS.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB12. unrelated predicate followed by possession verb', () => {  
  const e=ev({summary:'I use AWS and hold PMP certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB13. three coordinated predicates: hold + need + study', () => {  
  const e=ev({summary:'I hold AWS certification and need PMP certification and study CFA.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(xNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
  expect(xNotSupported(assessClaim('CFA certification',e).assessment)).toBe(true);  
 });  
 it('XB14. two credential subjects with different predicates (or)', () => {  
  const e=ev({summary:'I hold AWS certification or need PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(xNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('XB15. explicit possession of multiple credentials in one shared object', () => {  
  const e=ev({summary:'I hold AWS and PMP and CFA certifications.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
  expect(assessClaim('CFA certification',e).assessment).toBe('supported');  
 });  
 it('XB15b. comma-separated independent possession clauses both supported', () => {  
  const e=ev({summary:'I hold AWS certification, and I have PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB16. semicolon-separated predicates stay independent', () => {  
  const e=ev({summary:'I hold AWS certification; I need PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(xNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('XB17. negated possession followed by positive possession of another credential', () => {  
  const e=ev({summary:'I do not hold AWS certification, but I hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('XB18. reversed: positive possession then negated possession of another', () => {  
  const e=ev({summary:'I hold AWS certification, but I am not PMP certified.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('XB19. contrastive conjunction (yet) keeps predicates independent', () => {  
  const e=ev({summary:'I need AWS certification, yet I hold PMP certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Existing credential safeguards must remain rejected ---  
 it('XB20. credential software context -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I use AWS certification management software.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB21. studying certification requirements -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I am studying AWS certification requirements.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB22. preparing for an exam -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I am preparing to take the AWS certification exam.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB23. planning to pursue -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I plan to pursue AWS certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB24. needing a certification -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I need AWS certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB25. teaching a certification -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I teach AWS certification courses.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB26. familiar with a certification -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I am familiar with AWS certification programs.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB27. third-party credential ownership -> NOT SUPPORTED', () => {  
  const e=ev({summary:'My colleague holds AWS certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB28. merely having experience with the subject -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I have experience with AWS.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB29. having experience WITH the credential phrase -> NOT SUPPORTED (fail closed)', () => {  
  const e=ev({summary:'I have experience with AWS certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
  
 // --- Structured credential-listing fields ---  
 it('XB30. certifications field listing -> SUPPORTED', () => {  
  const e=ev({certifications:'AWS Certified Solutions Architect'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('XB31. licenses field listing -> SUPPORTED', () => {  
  const e=ev({licenses:'PMP certification'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Negation must stay subject-specific ---  
 it('XB32. denial of one credential does not negate another', () => {  
  const e=ev({summary:'I hold PMP certification, but I do not hold AWS certification.'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
  
 // --- Ambiguous wording must fail closed ---  
 it('XB33. ambiguous split subject/credential across predicates -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS and need certification.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('XB34. possession verb with no governing credential -> NOT SUPPORTED', () => {  
  const e=ev({summary:'I hold the AWS and use it daily.'});  
  expect(xNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
});  
  
/**  
 * Mission 06Y — predicate-scoped credential evidence & negation isolation.  
 *  
 * Defect A: credential-related experience/training must never be mistaken for  
 * possession of a formal credential. Defect B: a negation attached to one  
 * coordinated predicate must not contaminate a separate positive predicate in  
 * the same clause. These cases exercise the production assessment path  
 * (assessClaim), not just internal helpers.  
 */  
describe('Mission 06Y — credential evidence scope & negation isolation (adversarial)', () => {  
 const yNotSupported=(a:string):boolean=>a!=='supported'&&a!=='equivalent';  
  
 // --- Defect A: credential experience/training is NOT possession ---  
 it('YA1. "I have AWS certification experience." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification experience.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('YA2. "I have AWS certification training." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification training.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('YA3. "I have five years of AWS certification experience." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have five years of AWS certification experience.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('YA4. "I have extensive experience preparing for AWS certification." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have extensive experience preparing for AWS certification.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('YA5. "I am studying for AWS certification." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I am studying for AWS certification.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('YA6. "I am preparing for AWS certification." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I am preparing for AWS certification.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('YA7. "I hold AWS certification." -> SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('YA8. "I hold an AWS certification." -> SUPPORTED', () => {  
  const e=ev({summary:'I hold an AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('YA9. "I earned the AWS certification." -> SUPPORTED', () => {  
  const e=ev({summary:'I earned the AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('YA10. "I have AWS certification." -> SUPPORTED', () => {  
  const e=ev({summary:'I have AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('YA11. multi-credential "I hold AWS and PMP certifications." -> BOTH SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS and PMP certifications.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Defect A additional adversarial combinations ---  
 it('YA12. "I have AWS certification experience and hold PMP certification." -> AWS NE, PMP supported', () => {  
  const e=ev({summary:'I have AWS certification experience and hold PMP certification.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('YA13. "I hold AWS certification and have five years of PMP certification experience." -> AWS supported, PMP NE', () => {  
  const e=ev({summary:'I hold AWS certification and have five years of PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(yNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('YA14. "I do not hold AWS certification, but I have PMP certification experience." -> AWS contradicted, PMP NE', () => {  
  const e=ev({summary:'I do not hold AWS certification, but I have PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(yNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('YA15. "I have AWS experience and hold PMP certification." -> AWS NE, PMP supported', () => {  
  const e=ev({summary:'I have AWS experience and hold PMP certification.'});  
  expect(yNotSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Defect B: coordinated predicate negation isolation ---  
 it('YB1. "I hold AWS certification and do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('YB2. "I do not hold AWS certification and hold PMP certification." -> AWS contradicted, PMP supported', () => {  
  const e=ev({summary:'I do not hold AWS certification and hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('YB3. "I hold AWS certification and have PMP certification." -> both supported', () => {  
  const e=ev({summary:'I hold AWS certification and have PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('YB4. "I hold AWS certification and need PMP certification." -> AWS supported, PMP not established', () => {  
  const e=ev({summary:'I hold AWS certification and need PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(yNotSupported(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('YB5. "I hold AWS certification but do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification but do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('YB6. "I do not hold AWS certification but hold PMP certification." -> AWS contradicted, PMP supported', () => {  
  const e=ev({summary:'I do not hold AWS certification but hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('YB7. "I hold AWS and PMP certifications." -> both supported', () => {  
  const e=ev({summary:'I hold AWS and PMP certifications.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Defect B additional: contractions, separate sentences, cross-item ---  
 it('YB8. contraction: hold AWS and do not hold PMP -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:"I hold AWS certification and don't hold PMP certification."});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('YB9. contraction: do not hold AWS and hold PMP -> AWS contradicted, PMP supported', () => {  
  const e=ev({summary:"I don't hold AWS certification and hold PMP certification."});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('YB10. separate sentences "I hold AWS certification. I do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification. I do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('YB11. "I hold AWS certification and do not hold PMP certification, but I have Azure certification." -> AWS supported, PMP contradicted, Azure supported', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification, but I have Azure certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('Azure certification',e).assessment).toBe('supported');  
 });  
 it('YB12. "I hold AWS and PMP certifications, but I do not hold Azure certification." -> AWS+PMP supported, Azure contradicted', () => {  
  const e=ev({summary:'I hold AWS and PMP certifications, but I do not hold Azure certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
  expect(assessClaim('Azure certification',e).assessment).toBe('contradicted');  
 });  
  
 // --- Negation scoped to a skill, not a separate experience claim ---  
 it('YB13. negation of a skill does not negate a separate experience claim', () => {  
  const e=ev({summary:'I am not proficient in AWS, but I have five years of AWS experience.'});  
  expect(yNotSupported(assessClaim('AWS proficiency',e).assessment)).toBe(true);  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
});  
  
/**  
 * Mission 06Z — robust credential context detection & negation fallback isolation.  
 *  
 * Defect A: a credential-related experience/training/education term anywhere in  
 * the possession predicate's object span (not only at the head) must fail closed.  
 * Defect B: a negation must be associated with a specific predicate; an unrelated  
 * negative statement must never contaminate a positive credential predicate or  
 * evidence item, and missing predicate association must not fabricate contradiction.  
 * These cases exercise the production assessment path (assessClaim), not just helpers.  
 */  
describe('Mission 06Z — credential context detection & negation fallback isolation (adversarial)', () => {  
 const zNotEstablished=(a:string):boolean=>a==='unverified';  
  
 // --- Defect A: experience context throughout the object span ---  
 it('ZA1. "I have AWS certification experience in enterprise environments." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification experience in enterprise environments.'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZA2. "I have AWS certification training in AWS." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification training in AWS.'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZA3. "I have five years of AWS certification experience managing enterprise systems." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have five years of AWS certification experience managing enterprise systems.'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZA4. "I have AWS certification preparation experience." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification preparation experience.'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZA5. "I have extensive experience with AWS certification requirements." -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have extensive experience with AWS certification requirements.'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZA6. "I hold AWS certification." -> SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZA7. "I earned AWS certification." -> SUPPORTED', () => {  
  const e=ev({summary:'I earned AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZA8. "I hold AWS and PMP certifications." -> BOTH SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS and PMP certifications.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
  
 // --- Defect A additional combos ---  
 it('ZA9. combo1: experience-in-middle + hold PMP -> AWS NE, PMP supported', () => {  
  const e=ev({summary:'I have AWS certification experience in enterprise environments and hold PMP certification.'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('ZA10. combo2: hold AWS + five years PMP certification experience -> AWS supported, PMP NE', () => {  
  const e=ev({summary:'I hold AWS certification and have five years of PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
  
 // --- Defect B: predicate-scoped negation, no whole-clause contamination ---  
 it('ZB1. "I hold AWS certification and do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB2. "I do not hold AWS certification and hold PMP certification." -> AWS contradicted, PMP supported', () => {  
  const e=ev({summary:'I do not hold AWS certification and hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('ZB3. "I hold AWS certification and have PMP certification." -> both supported', () => {  
  const e=ev({summary:'I hold AWS certification and have PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('ZB4. "I hold AWS certification but do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification but do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB5. "I do not hold AWS certification but hold PMP certification." -> AWS contradicted, PMP supported', () => {  
  const e=ev({summary:'I do not hold AWS certification but hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('ZB6. "I hold AWS certification and have no PMP certification experience." -> AWS supported, PMP NE', () => {  
  const e=ev({summary:'I hold AWS certification and have no PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZB7. "I hold AWS certification and have never worked with PMP certification." -> AWS supported, PMP NE', () => {  
  const e=ev({summary:'I hold AWS certification and have never worked with PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZB8. separate sentences "I hold AWS certification. I do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification. I do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
  
 // --- Defect B mandatory combos ---  
 it('ZB9. combo3: hold AWS + do not hold PMP + have Azure -> AWS supported, PMP contradicted, Azure supported', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification, but I have Azure certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('Azure certification',e).assessment).toBe('supported');  
 });  
 it('ZB10. combo4: do not hold AWS + PMP certification experience -> AWS contradicted, PMP NE', () => {  
  const e=ev({summary:'I do not hold AWS certification, but I have PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZB11. combo5: hold AWS + no PMP certification experience -> AWS supported, PMP NE', () => {  
  const e=ev({summary:'I hold AWS certification and have no PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZB12. combo6: no AWS certification experience + hold AWS -> AWS supported (no contradiction from experience denial)', () => {  
  const e=ev({summary:'I have no AWS certification experience, but I hold AWS certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZB13. combo7: hold AWS + never worked with PMP -> AWS supported, PMP NE', () => {  
  const e=ev({summary:'I hold AWS certification and have never worked with PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZB14. combo8: separate evidence items -> AWS supported, PMP contradicted', () => {  
  const e=ev({summary:'I hold AWS certification.'},[{description:'I do not hold PMP certification.'}]);  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB15. combo9: hold AWS + do not know Python -> AWS supported', () => {  
  const e=ev({summary:'I hold AWS certification and do not know Python.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZB16. combo10: do not hold AWS + know Python -> AWS contradicted, Python supported', () => {  
  const e=ev({summary:'I do not hold AWS certification and know Python.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('Python',e).assessment).toBe('supported');  
 });  
  
 // --- Contractions, auxiliaries, multiple predicates/credentials/items ---  
 it('ZB17. contraction dont hold PMP -> PMP contradicted, AWS supported', () => {  
  const e=ev({summary:"I hold AWS certification and don't hold PMP certification."});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB18. contraction doesnt hold PMP -> PMP contradicted', () => {  
  const e=ev({summary:"I hold AWS certification and doesn't hold PMP certification."});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB19. contraction didnt hold PMP -> PMP contradicted', () => {  
  const e=ev({summary:"I hold AWS certification and didn't hold PMP certification."});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB20. contraction havent held PMP -> PMP contradicted', () => {  
  const e=ev({summary:"I hold AWS certification and haven't held PMP certification."});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB21. contraction cant hold PMP -> PMP contradicted, AWS supported', () => {  
  const e=ev({summary:"I hold AWS certification and can't hold PMP certification."});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB22. negation with auxiliary verb "do not" -> scoped correctly', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB23. multiple predicates: hold AWS + need PMP + study CFA -> AWS supported, PMP/CFA NE', () => {  
  const e=ev({summary:'I hold AWS certification and need PMP certification and study CFA.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
  expect(zNotEstablished(assessClaim('CFA certification',e).assessment)).toBe(true);  
 });  
 it('ZB24. multiple credentials in one sentence, mixed negation -> each scoped', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification, but I have Azure certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('Azure certification',e).assessment).toBe('supported');  
 });  
 it('ZB25. positive and negative in different sentences stay isolated', () => {  
  const e=ev({summary:'I hold AWS certification. I do not hold PMP certification.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB26. negative skill alongside positive credential does not invalidate the credential', () => {  
  const e=ev({summary:'I hold AWS certification and do not know Python.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZB27. negative credential alongside positive skill: credential contradicted, skill supported', () => {  
  const e=ev({summary:'I do not hold AWS certification and know Python.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('Python',e).assessment).toBe('supported');  
 });  
 it('ZB28. negative experience alongside positive credential possession: credential supported', () => {  
  const e=ev({summary:'I hold AWS certification and have no PMP certification experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZB29. bare negation fragment "Not PMP certified" still contradicts PMP (fallback preserved)', () => {  
  const e=ev({summary:'Not PMP certified'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZB30. unrelated negative in same clause does not contradict a positive credential', () => {  
  const e=ev({summary:'I hold AWS certification and do not know Python.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
});  
  
describe('Mission 06ZA — credential possession context & cross-category negation isolation (adversarial)', () => {  
 const zNotEstablished=(a:string):boolean=>a==='unverified';  
  
 // =====================================================================  
 // Defect A — experience-context false negatives (relationship-aware)  
 // =====================================================================  
 it('ZAA1. "I hold AWS certification" -> SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAA2. "I hold AWS certification with substantial experience in AWS enterprise environments" -> SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification with substantial experience in AWS enterprise environments'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAA3. "I hold AWS certification and have five years of AWS experience" -> SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have five years of AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAA4. "I have AWS certification experience in enterprise environments" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification experience in enterprise environments'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA5. "I have AWS certification training in AWS" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification training in AWS'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA6. "I have five years of AWS certification experience managing enterprise systems" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have five years of AWS certification experience managing enterprise systems'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA7. "I have AWS certification preparation experience" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS certification preparation experience'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA8. "I have extensive experience with AWS certification requirements" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have extensive experience with AWS certification requirements'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA9. "I hold AWS certification and have PMP certification experience" -> AWS SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have PMP certification experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAA10. "I hold AWS certification and have PMP certification experience" -> PMP NOT ESTABLISHED', () => {  
  const e=ev({summary:'I hold AWS certification and have PMP certification experience'});  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZAA11. "I am studying AWS certification requirements" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I am studying AWS certification requirements'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA12. "I plan to obtain AWS certification" -> NOT ESTABLISHED (intent, not held)', () => {  
  const e=ev({summary:'I plan to obtain AWS certification'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAA13. "My team holds AWS certification" -> NOT ESTABLISHED (third-party)', () => {  
  const e=ev({summary:'My team holds AWS certification'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
  
 // =====================================================================  
 // Defect B — cross-category negation isolation  
 // =====================================================================  
 it('ZAB1. "I do not hold AWS certification and have AWS experience" -> cert CONTRADICTED, experience SUPPORTED', () => {  
  const e=ev({summary:'I do not hold AWS certification and have AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('ZAB2. "I do not hold AWS certification and know AWS" -> cert CONTRADICTED, skill SUPPORTED', () => {  
  const e=ev({summary:'I do not hold AWS certification and know AWS'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS skill',e).assessment).toBe('supported');  
 });  
 it('ZAB3. "I hold AWS certification and do not have AWS experience" -> cert SUPPORTED, experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and do not have AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZAB4. "I have no AWS certification experience, but I hold AWS certification" -> cert SUPPORTED', () => {  
  const e=ev({summary:'I have no AWS certification experience, but I hold AWS certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAB5. "I hold AWS certification and have no PMP certification experience" -> AWS cert SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have no PMP certification experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAB6. "I hold AWS certification and have no PMP certification experience" -> PMP cert NOT ESTABLISHED', () => {  
  const e=ev({summary:'I hold AWS certification and have no PMP certification experience'});  
  expect(zNotEstablished(assessClaim('PMP certification',e).assessment)).toBe(true);  
 });  
 it('ZAB7. "I do not hold AWS certification but have PMP certification" -> AWS cert CONTRADICTED, PMP cert SUPPORTED', () => {  
  const e=ev({summary:'I do not hold AWS certification but have PMP certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('ZAB8. "I do not know Python but have five years of Python experience" -> Python skill conservative (unverified)', () => {  
  const e=ev({summary:'I do not know Python but have five years of Python experience'});  
  // Conservative skill semantics: the negative skill predicate scopes the bare  
  // skill claim to unverified; the positive experience evidence is not erased  
  // (it grounds the separate "Python experience" claim) but does not upgrade the  
  // bare skill claim.  
  expect(assessClaim('Python',e).assessment).toBe('unverified');  
  expect(assessClaim('Python experience',e).assessment).toBe('supported');  
 });  
  
 // =====================================================================  
 // Cross-category isolation: same subject, different categories  
 // =====================================================================  
 it('ZAB9. same subject, cert negation does not contaminate experience', () => {  
  const e=ev({summary:'I am not AWS certified, but I have five years of AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('ZAB10. same subject, cert negation does not contaminate skill', () => {  
  const e=ev({summary:'I do not hold AWS certification, but I know AWS well'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS skill',e).assessment).toBe('supported');  
 });  
 it('ZAB11. same subject, experience negation does not contaminate cert', () => {  
  const e=ev({summary:'I have no AWS experience, but I hold AWS certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
  
 // =====================================================================  
 // Same subject, same category: positive + negative predicates  
 // =====================================================================  
 it('ZAB12. same category positive+negative: cert hold + cert denial -> contradicted', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification'});  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
 it('ZAB13. experience positive (AWS) + experience denial (PMP) -> PMP lone negative NOT ESTABLISHED', () => {  
  const e=ev({summary:'I have AWS experience and do not have PMP experience'});  
  // The positive predicate is about AWS, not PMP; PMP experience is a lone  
  // negative with no positive PMP predicate in the clause -> fail-closed unverified.  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP experience',e).assessment)).toBe(true);  
 });  
  
 // =====================================================================  
 // Multiple credentials in one sentence  
 // =====================================================================  
 it('ZAB14. multiple credentials: hold AWS and PMP -> both SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and PMP certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
 });  
 it('ZAB15. multiple credentials: hold AWS, deny PMP -> AWS SUPPORTED, PMP CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and do not hold PMP certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
 });  
  
 // =====================================================================  
 // Coordinated predicates with and / or / but / yet  
 // =====================================================================  
 it('ZAB16. coordinated "or": "I do not have AWS skills or experience" -> experience NOT ESTABLISHED', () => {  
  const e=ev({summary:'I do not have AWS skills or experience'});  
  expect(zNotEstablished(assessClaim('AWS experience',e).assessment)).toBe(true);  
 });  
 it('ZAB17. coordinated "but": positive cert + negative experience -> cert SUPPORTED, experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification, but I do not have AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZAB18. coordinated "yet": negative cert + positive experience -> cert CONTRADICTED, experience SUPPORTED', () => {  
  const e=ev({summary:'I do not hold AWS certification, yet I have AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
  
 // =====================================================================  
 // Separate sentences  
 // =====================================================================  
 it('ZAB19. separate sentences: cert denial in one, experience in another -> isolated', () => {  
  const e=ev({summary:'I do not hold AWS certification. I have five years of AWS experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
  
 // =====================================================================  
 // Separate evidence items  
 // =====================================================================  
 it('ZAB20. separate evidence items: cert denial in one item, experience in another -> isolated', () => {  
  const e=ev({},[{description:'I do not hold AWS certification'},{description:'I have five years of AWS experience'}]);  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
  
 // =====================================================================  
 // Negation contractions  
 // =====================================================================  
 it('ZAB21. contraction "I don\\'t hold AWS certification" -> cert CONTRADICTED', () => {  
  const e=ev({summary:"I don't hold AWS certification"});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
 it('ZAB22. contraction "I don\\'t have AWS skills" -> skill NOT ESTABLISHED', () => {  
  const e=ev({summary:"I don't have AWS skills"});  
  expect(zNotEstablished(assessClaim('AWS skill',e).assessment)).toBe(true);  
 });  
 it('ZAB23. contraction "I haven\\'t obtained AWS certification" -> cert CONTRADICTED', () => {  
  const e=ev({summary:"I haven't obtained AWS certification"});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
  
 // =====================================================================  
 // Auxiliary verbs  
 // =====================================================================  
 it('ZAB24. auxiliary "I am not certified in AWS" -> cert CONTRADICTED', () => {  
  const e=ev({summary:'I am not certified in AWS'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
 it('ZAB25. auxiliary "I do not possess AWS certification" -> cert CONTRADICTED', () => {  
  const e=ev({summary:'I do not possess AWS certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
  
 // =====================================================================  
 // Negative experience + positive credential  
 // =====================================================================  
 it('ZAB26. negative experience + positive credential: credential SUPPORTED', () => {  
  const e=ev({summary:'I hold AWS certification and have no AWS experience'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
 });  
 it('ZAB27. negative experience + positive credential: experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and have no AWS experience'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
  
 // =====================================================================  
 // Positive experience + negative credential  
 // =====================================================================  
 it('ZAB28. positive experience + negative credential: experience SUPPORTED', () => {  
  const e=ev({summary:'I have AWS experience, but I do not hold AWS certification'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('ZAB29. positive experience + negative credential: cert CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS experience, but I do not hold AWS certification'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
  
 // =====================================================================  
 // Third-party credential possession  
 // =====================================================================  
 it('ZAB30. "My team holds AWS certification" -> NOT ESTABLISHED (third-party)', () => {  
  const e=ev({summary:'My team holds AWS certification'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAB31. "My company has AWS certification" -> NOT ESTABLISHED (third-party)', () => {  
  const e=ev({summary:'My company has AWS certification'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
  
 // =====================================================================  
 // Certification software / preparation / training / requirements  
 // =====================================================================  
 it('ZAB32. "I use AWS certification software" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I use AWS certification software'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAB33. "I attended AWS certification training" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I attended AWS certification training'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAB34. "I reviewed AWS certification requirements" -> NOT ESTABLISHED', () => {  
  const e=ev({summary:'I reviewed AWS certification requirements'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
  
 // =====================================================================  
 // Intent verbs (Defect A)  
 // =====================================================================  
 it('ZAB35. "I want to obtain AWS certification" -> NOT ESTABLISHED (intent)', () => {  
  const e=ev({summary:'I want to obtain AWS certification'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
 it('ZAB36. "I intend to get AWS certification" -> NOT ESTABLISHED (intent)', () => {  
  const e=ev({summary:'I intend to get AWS certification'});  
  expect(zNotEstablished(assessClaim('AWS certification',e).assessment)).toBe(true);  
 });  
  
 // =====================================================================  
 // Lone negative experience stays fail-closed (not contradicted)  
 // =====================================================================  
 it('ZAB37. lone negative experience "I have no AWS experience" -> NOT ESTABLISHED (not contradicted)', () => {  
  const e=ev({summary:'I have no AWS experience'});  
  expect(zNotEstablished(assessClaim('AWS experience',e).assessment)).toBe(true);  
 });  
 it('ZAB38. lone negative experience "I lack AWS experience" -> NOT ESTABLISHED (not contradicted)', () => {  
  const e=ev({summary:'I lack AWS experience'});  
  expect(zNotEstablished(assessClaim('AWS experience',e).assessment)).toBe(true);  
 });  
  
 // =====================================================================  
 // Mission 06ZB — Experience Contradiction: Predicate-Category and  
 // Clause-Boundary Isolation  
 // =====================================================================  
 // Defect A — category-aware positive evidence  
 it('ZBB1. "I use AWS. I do not have AWS experience." -> experience UNVERIFIED (skill does not contradict)', () => {  
  const e=ev({summary:'I use AWS. I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB2. "I know AWS. I do not have AWS experience." -> experience UNVERIFIED', () => {  
  const e=ev({summary:'I know AWS. I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB3. "I use AWS but do not have AWS experience." (same sentence) -> experience UNVERIFIED', () => {  
  const e=ev({summary:'I use AWS but do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB4. "I hold AWS certification and do not have AWS experience." -> cert SUPPORTED, experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and do not have AWS experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB5. "I hold AWS certification, but I do not have AWS experience." -> experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification, but I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB6. "I hold AWS certification and have no AWS experience." -> experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and have no AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB7. same-sentence same-category: "I have AWS experience and do not have AWS experience." -> CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS experience and do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB8. "I have AWS experience. I do not have AWS experience." (separate sentences) -> UNVERIFIED', () => {  
  const e=ev({summary:'I have AWS experience. I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
  
 // Defect B — statement and clause boundaries  
 it('ZBB9. positive in a different sentence never contradicts', () => {  
  const e=ev({summary:'I have AWS experience. I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB10. different subject, same category: "I have Python experience. I do not have AWS experience." -> UNVERIFIED', () => {  
  const e=ev({summary:'I have Python experience. I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB11. "I have AWS certification. I do not have AWS experience." (separate sentences) -> CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS certification. I do not have AWS experience.'});  
  // Mission 06ZC supersession: the 06ZC mandatory matrix (case E40b/F49)  
  // requires an explicit experience denial + a genuine positive credential in  
  // the SAME field to be CONTRADICTED. The 06ZB conservative `unverified`  
  // expectation for this exact evidence is superseded by the 06ZC matrix.  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB12. "I hold AWS certification. I do not have AWS experience." (separate sentences) -> CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification. I do not have AWS experience.'});  
  // Mission 06ZC supersession: see ZBB11 — the 06ZC mandatory matrix (E40b)  
  // requires CONTRADICTED for this evidence.  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB13. positive+negative in separate clauses (same sentence) -> CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification, but I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
  
 // Category matrix  
 it('ZBB14. same subject, different categories: cert SUPPORTED, experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and do not have AWS experience.'});  
  expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB15. same subject, same category: experience + experience denial -> CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS experience and do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB16. different subjects, same category: AWS SUPPORTED, PMP UNVERIFIED', () => {  
  const e=ev({summary:'I have AWS experience and do not have PMP experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('PMP experience',e).assessment)).toBe(true);  
 });  
 it('ZBB17. positive+negative in ONE clause -> experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification and do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB18. positive+negative in SEPARATE clauses (same sentence) -> experience CONTRADICTED', () => {  
  const e=ev({summary:'I hold AWS certification, but I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
 });  
 it('ZBB19. positive+negative in SEPARATE sentences -> UNVERIFIED', () => {  
  const e=ev({summary:'I have AWS experience. I do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB20. multiple evidence items: cert denial in one item, experience in another -> isolated', () => {  
  const e=ev({},[{description:'I do not hold AWS certification'},{description:'I have five years of AWS experience'}]);  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('ZBB21. "I have AWS experience but do not have AWS certification." -> experience SUPPORTED, cert CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS experience but do not have AWS certification.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
 it('ZBB22. proficiency negation does not contradict experience', () => {  
  const e=ev({summary:'I am not proficient in AWS, but I have five years of AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  expect(zNotEstablished(assessClaim('AWS proficiency',e).assessment)).toBe(true);  
 });  
 it('ZBB23. skill negation does not contradict experience', () => {  
  const e=ev({summary:'I do not know AWS, but I have five years of AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('ZBB24. cert negation does not contaminate experience', () => {  
  const e=ev({summary:'I do not hold AWS certification, but I use AWS daily.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
 });  
 it('ZBB25. "I have AWS experience, but I do not hold AWS certification." -> experience SUPPORTED, cert CONTRADICTED', () => {  
  const e=ev({summary:'I have AWS experience, but I do not hold AWS certification.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
 });  
 it('ZBB26. lone negative experience "I have no AWS experience." -> UNVERIFIED', () => {  
  const e=ev({summary:'I have no AWS experience.'});  
  expect(zNotEstablished(assessClaim('AWS experience',e).assessment)).toBe(true);  
 });  
 it('ZBB27. lone negative experience "I lack AWS experience." -> UNVERIFIED', () => {  
  const e=ev({summary:'I lack AWS experience.'});  
  expect(zNotEstablished(assessClaim('AWS experience',e).assessment)).toBe(true);  
 });  
 it('ZBB28. certification possession is not inferred as experience', () => {  
  const e=ev({summary:'I hold AWS certification.'});  
  expect(zNotEstablished(assessClaim('AWS experience',e).assessment)).toBe(true);  
 });  
 it('ZBB29. positive skill does not contradict negative experience (same sentence)', () => {  
  const e=ev({summary:'I use AWS but do not have AWS experience.'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
 it('ZBB30. multiple fields: experience in skills, negation in summary -> UNVERIFIED', () => {  
  const e=ev({summary:'I do not have AWS experience.',skills:'I have five years of AWS experience'});  
  expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
 });  
});  
  
function RICH():string {  
 return 'We are seeking a senior backend engineer. Must have 5 years of PostgreSQL experience. Required: Python. You will build systems. Eligible to work in Germany.';  
}  
