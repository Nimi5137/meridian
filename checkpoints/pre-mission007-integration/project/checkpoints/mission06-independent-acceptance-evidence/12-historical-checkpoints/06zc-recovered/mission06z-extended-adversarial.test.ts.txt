import {describe,expect,it} from 'vitest';  
import {  
 assessClaim,  
 buildCandidateEvidence,  
 type CandidateEvidence,  
} from '../src/lib/jobs/match';  
  
function ev(profile:Record<string,unknown>,careerEntries:Record<string,unknown>[]=[]):CandidateEvidence{  
 return buildCandidateEvidence({profile,careerEntries});  
}  
  
/**  
 * Mission 06ZC — extended adversarial regression for the 06ZC grounding /  
 * contradiction changes. Every case invokes the EXPORTED PRODUCTION  
 * assessClaim() through buildCandidateEvidence; none test internal helpers.  
 * Stable ZC-* case IDs.  
 */  
describe('Mission 06ZC — extended adversarial regression (assessClaim)', () => {  
 describe('06ZC-A: subject-identity completeness (canonical, multi-token)', () => {  
  const notSupported=(a:string):boolean=>a!=='supported'&&a!=='equivalent';  
  it('ZC-A01. "Google Cloud Platform certification" vs "I hold Google certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'I hold Google certification.'});  
   expect(notSupported(assessClaim('Google Cloud Platform certification',e).assessment)).toBe(true);  
  });  
  it('ZC-A02. "Google Cloud Platform experience" vs "I have Google Cloud Platform experience." -> SUPPORTED', () => {  
   const e=ev({summary:'I have Google Cloud Platform experience.'});  
   expect(assessClaim('Google Cloud Platform experience',e).assessment).toBe('supported');  
  });  
  it('ZC-A03. "Google Cloud Platform certification" vs "I hold the Google Cloud Platform certification." -> SUPPORTED', () => {  
   const e=ev({summary:'I hold the Google Cloud Platform certification.'});  
   expect(assessClaim('Google Cloud Platform certification',e).assessment).toBe('supported');  
  });  
 });  
  
 describe('06ZC-B: genuine positive predicate (isGenuinePositivePredicate)', () => {  
  const notSupported=(a:string):boolean=>a!=='supported'&&a!=='equivalent';  
  it('ZC-B01. "I have AWS certification experience." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'I have AWS certification experience.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B02. "I have AWS certification training." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'I have AWS certification training.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B03. "I am studying AWS certification requirements." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'I am studying AWS certification requirements.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B04. "I plan to obtain AWS certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'I plan to obtain AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B05. "I want to obtain AWS certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'I want to obtain AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B06. "I am going to obtain AWS certification." -> NOT SUPPORTED (going=intent)', () => {  
   const e=ev({summary:'I am going to obtain AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B07. "I will obtain AWS certification." -> NOT SUPPORTED (future modal)', () => {  
   const e=ev({summary:'I will obtain AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B08. "Perhaps I hold AWS certification." -> NOT SUPPORTED (hedge)', () => {  
   const e=ev({summary:'Perhaps I hold AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B09. "Maybe I have AWS certification." -> NOT SUPPORTED (hedge)', () => {  
   const e=ev({summary:'Maybe I have AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B10. "I might hold AWS certification." -> NOT SUPPORTED (hedge)', () => {  
   const e=ev({summary:'I might hold AWS certification.'});  
   expect(notSupported(assessClaim('AWS certification',e).assessment)).toBe(true);  
  });  
  it('ZC-B11. "I hold AWS certification." -> SUPPORTED', () => {  
   const e=ev({summary:'I hold AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  });  
  it('ZC-B12. "I have AWS certification." -> SUPPORTED', () => {  
   const e=ev({summary:'I have AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  });  
 });  
  
 describe('06ZC-C: experience relation verbs and study context', () => {  
  it('ZC-C01. "I worked with AWS." -> AWS experience SUPPORTED', () => {  
   const e=ev({summary:'I worked with AWS.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  });  
  it('ZC-C02. "I work with AWS." -> AWS experience SUPPORTED', () => {  
   const e=ev({summary:'I work with AWS.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  });  
  it('ZC-C03. "I worked with AWS." -> AWS certification NOT SUPPORTED', () => {  
   const e=ev({summary:'I worked with AWS.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-C04. "I did not work with AWS." -> AWS experience UNVERIFIED (bare negative)', () => {  
   const e=ev({summary:'I did not work with AWS.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-C05. "I am studying for a master degree." -> master degree NOT SUPPORTED', () => {  
   const e=ev({summary:'I am studying for a master degree.'});  
   expect(assessClaim('master degree',e).assessment).toBe('unverified');  
  });  
  it('ZC-C06. "I have a master degree." -> SUPPORTED', () => {  
   const e=ev({summary:'I have a master degree.'});  
   expect(assessClaim('master degree',e).assessment).toBe('supported');  
  });  
  it('ZC-C07. "I have a bachelor degree in Computer Science." -> SUPPORTED', () => {  
   const e=ev({summary:'I have a bachelor degree in Computer Science.'});  
   expect(assessClaim('bachelor degree',e).assessment).toBe('supported');  
  });  
 });  
  
 describe('06ZC-D: third-party attribution', () => {  
  it('ZC-D01. "My team holds AWS certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'My team holds AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-D02. "They awarded him AWS certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'They awarded him AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-D03. "My colleague holds AWS certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'My colleague holds AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-D04. "The team holds AWS certification." -> NOT SUPPORTED', () => {  
   const e=ev({summary:'The team holds AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-D05. "I am a senior software engineer with AWS experience." -> SUPPORTED (first person)', () => {  
   const e=ev({summary:'I am a senior software engineer with AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  });  
 });  
  
 describe('06ZC-E: experience-claim contradiction upgrades', () => {  
  it('ZC-E01. same sentence: "I hold AWS certification and do not have AWS experience." -> CONTRADICTED', () => {  
   const e=ev({summary:'I hold AWS certification and do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
  it('ZC-E02. same sentence: "I have AWS experience and do not have AWS experience." -> CONTRADICTED', () => {  
   const e=ev({summary:'I have AWS experience and do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
  it('ZC-E03. same field, separate sentences: "I hold AWS certification. I do not have AWS experience." -> CONTRADICTED', () => {  
   const e=ev({summary:'I hold AWS certification. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
  it('ZC-E04. same field, separate sentences: "I have AWS certification. I do not have AWS experience." -> CONTRADICTED', () => {  
   const e=ev({summary:'I have AWS certification. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
  it('ZC-E05. same field, separate sentences: "I have AWS experience. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have AWS experience. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E06. different subject: "I have Python experience. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have Python experience. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E07. cross-field: "I hold AWS certification in summary, no AWS experience in skills." -> UNVERIFIED', () => {  
   const e=ev({summary:'I hold AWS certification.',skills:'I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E08. non-genuine positive does not upgrade: "I use AWS. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I use AWS. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E09. credential-training positive does not upgrade: "I have AWS certification training. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have AWS certification training. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E10. lone negative: "I have no AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have no AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E11. lone negative: "I lack AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I lack AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-E12. cert-vs-experience category compatibility: cert positive upgrades experience denial', () => {  
   const e=ev({summary:'I hold AWS certification. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
  it('ZC-E13. exact claim positive+negative (same field) stays conservative -> UNVERIFIED', () => {  
   const e=ev({summary:'I have AWS experience. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
 });  
  
 describe('06ZC-F: negation sentence association precision', () => {  
  it('ZC-F01. "I use AWS. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I use AWS. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-F02. "I hold AWS certification. I do not have AWS experience." -> CONTRADICTED (field upgrade)', () => {  
   const e=ev({summary:'I hold AWS certification. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
  it('ZC-F03. "I have AWS certification experience. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have AWS certification experience. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-F04. "I am studying AWS certification requirements. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I am studying AWS certification requirements. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-F05. "I plan to obtain AWS certification. I do not have AWS experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I plan to obtain AWS certification. I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
 });  
  
 describe('06ZC-G: alias equivalence grounding', () => {  
  it('ZC-G01. "Kubernetes experience" vs "I have K8s experience." -> SUPPORTED', () => {  
   const e=ev({summary:'I have K8s experience.'});  
   expect(assessClaim('Kubernetes experience',e).assessment).toBe('supported');  
  });  
  it('ZC-G02. "PostgreSQL experience" vs "I have Postgres experience." -> SUPPORTED', () => {  
   const e=ev({summary:'I have Postgres experience.'});  
   expect(assessClaim('PostgreSQL experience',e).assessment).toBe('supported');  
  });  
  it('ZC-G03. "AWS experience" vs "I have K8s experience." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have K8s experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
 });  
  
 describe('06ZC-H: coordination and clause boundaries', () => {  
  it('ZC-H01. "I hold AWS certification and AWS experience." -> cert SUPPORTED (coordinated rescue)', () => {  
   const e=ev({summary:'I hold AWS certification and AWS experience.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
  });  
  it('ZC-H02. "I hold AWS certification and AWS experience." -> experience SUPPORTED', () => {  
   const e=ev({summary:'I hold AWS certification and AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('supported');  
  });  
  it('ZC-H03. "I hold AWS certification and PMP certification." -> both SUPPORTED', () => {  
   const e=ev({summary:'I hold AWS certification and PMP certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
   expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
  });  
  it('ZC-H04. "I have AWS certification experience and PMP certification." -> AWS unverified, PMP SUPPORTED', () => {  
   const e=ev({summary:'I have AWS certification experience and PMP certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
   expect(assessClaim('PMP certification',e).assessment).toBe('supported');  
  });  
  it('ZC-H05. "I hold AWS certification, but I do not hold PMP certification." -> AWS supported, PMP contradicted', () => {  
   const e=ev({summary:'I hold AWS certification, but I do not hold PMP certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('supported');  
   expect(assessClaim('PMP certification',e).assessment).toBe('contradicted');  
  });  
  it('ZC-H06. parenthetical: "I do not, in fact, hold AWS certification." -> AWS contradicted', () => {  
   const e=ev({summary:'I do not, in fact, hold AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  });  
  it('ZC-H07. parenthetical: "I do not actually have AWS experience." -> AWS experience contradicted (lone negative -> unverified)', () => {  
   const e=ev({summary:'I do not actually have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-H08. complement negation: "It is not true that I hold AWS certification." -> AWS contradicted', () => {  
   const e=ev({summary:'It is not true that I hold AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  });  
  it('ZC-H09. complement negation: "It is not the case that I have AWS experience." -> AWS experience UNVERIFIED', () => {  
   const e=ev({summary:'It is not the case that I have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-H10. empty-object-span negation: "AWS certification: not held" -> AWS contradicted', () => {  
   const e=ev({summary:'AWS certification: not held'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  });  
  it('ZC-H11. contraction cue with filler: "I do not, really, hold AWS certification." -> AWS contradicted', () => {  
   const e=ev({summary:'I do not, really, hold AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('contradicted');  
  });  
 });  
  
 describe('06ZC-I: education routing', () => {  
  it('ZC-I01. "AWS certification" with degree evidence -> UNVERIFIED', () => {  
   const e=ev({summary:'I have a master degree.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-I02. "AWS certification" with "I am studying AWS certification requirements." -> UNVERIFIED', () => {  
   const e=ev({summary:'I am studying AWS certification requirements.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-I03. "AWS experience" with "I am studying AWS certification requirements." -> UNVERIFIED', () => {  
   const e=ev({summary:'I am studying AWS certification requirements.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-I04. "AWS certification" with "I have AWS certification training." -> UNVERIFIED', () => {  
   const e=ev({summary:'I have AWS certification training.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-I05. "AWS certification" with "I plan to obtain AWS certification." -> UNVERIFIED', () => {  
   const e=ev({summary:'I plan to obtain AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-I06. "AWS certification" with "I want to obtain AWS certification." -> UNVERIFIED', () => {  
   const e=ev({summary:'I want to obtain AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-I07. "AWS certification" with "I am going to obtain AWS certification." -> UNVERIFIED', () => {  
   const e=ev({summary:'I am going to obtain AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-I08. "AWS certification" with "I will obtain AWS certification." -> UNVERIFIED', () => {  
   const e=ev({summary:'I will obtain AWS certification.'});  
   expect(assessClaim('AWS certification',e).assessment).toBe('unverified');  
  });  
 });  
  
 describe('06ZC-J: field/entry identity for contradiction', () => {  
  it('ZC-J01. separate fields: cert in summary, denial in skills -> experience UNVERIFIED', () => {  
   const e=ev({summary:'I hold AWS certification.',skills:'I do not have AWS experience.'});  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-J02. same field separate entries: cert entry, denial entry -> experience UNVERIFIED', () => {  
   const e=ev({},[{description:'I hold AWS certification.'},{description:'I do not have AWS experience.'}]);  
   expect(assessClaim('AWS experience',e).assessment).toBe('unverified');  
  });  
  it('ZC-J03. same entry: cert + denial -> CONTRADICTED', () => {  
   const e=ev({},[{description:'I hold AWS certification. I do not have AWS experience.'}]);  
   expect(assessClaim('AWS experience',e).assessment).toBe('contradicted');  
  });  
 });  
  
 describe('06ZC-K: compound claims', () => {  
  it('ZC-K01. "AWS certification and PMP certification" both held -> SUPPORTED', () => {  
   const e=ev({summary:'I hold AWS certification and PMP certification.'});  
   expect(assessClaim('AWS certification and PMP certification',e).assessment).toBe('supported');  
  });  
  it('ZC-K02. "AWS certification and PMP certification" PMP missing -> UNVERIFIED', () => {  
   const e=ev({summary:'I hold AWS certification.'});  
   expect(assessClaim('AWS certification and PMP certification',e).assessment).toBe('unverified');  
  });  
  it('ZC-K03. "AWS certification and PMP certification" PMP denied -> CONTRADICTED', () => {  
   const e=ev({summary:'I hold AWS certification and do not hold PMP certification.'});  
   expect(assessClaim('AWS certification and PMP certification',e).assessment).toBe('contradicted');  
  });  
 });  
  
 describe('06ZC-L: guard integration smoke (assessClaim inside guard)', () => {  
  it('ZC-L01. guard keeps genuine strengths', () => {  
   const {applyEvidenceSufficiencyGuard}=require('../src/lib/jobs/match');  
   const analysis={score:95,strengths:['AWS certification'],gaps:[],eligibility_concerns:[],opportunities:[],explanation:'x'};  
   const r=applyEvidenceSufficiencyGuard({description:'We need AWS certification.',analysis:analysis as any,candidateEvidence:ev({summary:'I hold AWS certification.'})});  
   expect(r.strengths).toContain('AWS certification');  
  });  
  it('ZC-L02. guard removes contradicted strength', () => {  
   const {applyEvidenceSufficiencyGuard}=require('../src/lib/jobs/match');  
   const analysis={score:95,strengths:['AWS experience'],gaps:[],eligibility_concerns:[],opportunities:[],explanation:'x'};  
   const r=applyEvidenceSufficiencyGuard({description:'We need AWS experience.',analysis:analysis as any,candidateEvidence:ev({summary:'I do not have AWS experience.'})});  
   expect(r.strengths).not.toContain('AWS experience');  
   expect(r.evidence.unverifiedClaims).toContain('AWS experience');  
  });  
  it('ZC-L03. guard removes unsupported strength', () => {  
   const {applyEvidenceSufficiencyGuard}=require('../src/lib/jobs/match');  
   const analysis={score:95,strengths:['AWS certification'],gaps:[],eligibility_concerns:[],opportunities:[],explanation:'x'};  
   const r=applyEvidenceSufficiencyGuard({description:'We need AWS certification.',analysis:analysis as any,candidateEvidence:ev({summary:'I use AWS.'})});  
   expect(r.strengths).toHaveLength(0);  
   expect(r.evidence.unsupportedClaims).toContain('AWS certification');  
  });  
 });  
});  
