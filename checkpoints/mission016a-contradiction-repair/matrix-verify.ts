/**
 * Mission016A Phase 1 — verify every assessClaim row of the accepted
 * Mission06 acceptance matrix against the current implementation.
 * Read-only diagnostic; no source changes.
 */
import { assessClaim, buildCandidateEvidence, type CandidateEvidence } from '../../src/lib/jobs/match';

function ev(profile: Record<string, unknown>): CandidateEvidence {
  return buildCandidateEvidence({ profile });
}
const SUP = (a: string) => a === 'supported' || a === 'equivalent';

interface Row { id: string; profile: Record<string, unknown>; claim: string; expect: 'SUP' | 'CON' | 'UNV'; }

const rows: Row[] = [
  // Section 1 — 13 canonical
  { id: 'M01', profile: { summary: 'I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'M02', profile: { summary: 'I use AWS. I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'M03', profile: { summary: 'I hold AWS certification. I do not have AWS experience.' }, claim: 'AWS certification', expect: 'SUP' },
  { id: 'M04', profile: { summary: 'I hold AWS certification. I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'M05', profile: { summary: 'I have Python experience. I do not have AWS experience.' }, claim: 'Python experience', expect: 'SUP' },
  { id: 'M06', profile: { summary: 'I have Python experience. I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'M07', profile: { summary: 'I have AWS experience. I do not have AWS experience.' }, claim: 'AWS experience', expect: 'UNV' },
  { id: 'M08', profile: { summary: 'I do not hold AWS certification and have AWS experience.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'M09', profile: { summary: 'I do not hold AWS certification and have AWS experience.' }, claim: 'AWS experience', expect: 'SUP' },
  { id: 'M10', profile: { summary: 'I have AWS experience and do not hold AWS certification.' }, claim: 'AWS experience', expect: 'SUP' },
  { id: 'M11', profile: { summary: 'I have AWS experience and do not hold AWS certification.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'M12', profile: { summary: 'I hold AWS certification and am not proficient in AWS.' }, claim: 'AWS certification', expect: 'SUP' },
  { id: 'M13', profile: { summary: 'I hold AWS certification and am not proficient in AWS.' }, claim: 'AWS proficiency', expect: 'CON' },
  // Section 2 — adversarial
  { id: 'A01', profile: { summary: 'I have AWS experience.' }, claim: 'AWS experience', expect: 'SUP' },
  { id: 'A04', profile: { summary: 'I worked with AWS.' }, claim: 'AWS experience', expect: 'SUP' },
  { id: 'A06', profile: { summary: 'I use Python.' }, claim: 'Python', expect: 'SUP' },
  { id: 'B08', profile: { summary: 'I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'C04', profile: { summary: 'I use AWS. I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'C05', profile: { summary: 'I have AWS certification training. I do not hold AWS certification.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'D04', profile: { summary: 'I hold AWS and PMP certifications.' }, claim: 'AWS certification', expect: 'SUP' },
  { id: 'D06', profile: { summary: 'I do not, in fact, hold AWS certification.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'D08', profile: { summary: 'I do not hold AWS certification and hold PMP certification.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'E01', profile: { summary: 'I have AWS experience.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'E06', profile: { summary: 'I do not hold AWS certification, but I have AWS experience.' }, claim: 'AWS experience', expect: 'SUP' },
  { id: 'E08', profile: { summary: 'I am not proficient in AWS.' }, claim: 'AWS experience', expect: 'UNV' },
  { id: 'F07', profile: { summary: 'I hold AWS certification.', skills: 'I do not hold AWS certification.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'F08', profile: { summary: 'I hold AWS certification.', skills: 'I do not have AWS experience.' }, claim: 'AWS certification', expect: 'SUP' },
  { id: 'G01', profile: { summary: 'I use AWS certification management software.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'G10', profile: { summary: 'My colleague holds AWS certification.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'G14', profile: { summary: 'Perhaps I hold AWS certification.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'G17', profile: { summary: 'I will obtain AWS certification.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'G19', profile: { summary: 'I have AWS certification experience.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'H01', profile: { summary: 'I have Kubernetes experience.' }, claim: 'K8s experience', expect: 'SUP' },
  { id: 'H02', profile: { summary: 'I hold Google certification.' }, claim: 'Google Cloud Platform certification', expect: 'UNV' },
  { id: 'H03', profile: { summary: 'I hold the AWS Certified Solutions Architect credential.' }, claim: 'AWS certification', expect: 'SUP' },
  { id: 'H04', profile: { summary: 'I am certified as an AWS Solutions Architect.' }, claim: 'AWS certification', expect: 'SUP' },
  { id: 'H12', profile: { summary: 'I have AWS experience. I do not have AWS experience. I have AWS experience. I do not have AWS experience.' }, claim: 'AWS experience', expect: 'UNV' },
  // Section 4 — negation contractions
  { id: 'N1', profile: { summary: "I don't have AWS experience." }, claim: 'AWS experience', expect: 'CON' },
  { id: 'N2', profile: { summary: "I can't use Python." }, claim: 'Python', expect: 'CON' },
  { id: 'N3', profile: { summary: "I haven't obtained AWS certification." }, claim: 'AWS certification', expect: 'CON' },
  { id: 'N4', profile: { summary: "I won't claim AWS proficiency." }, claim: 'AWS proficiency', expect: 'UNV' },
  { id: 'N5', profile: { summary: 'I do not have AWS experience.' }, claim: 'AWS experience', expect: 'CON' },
  { id: 'N6', profile: { summary: "I won't obtain AWS certification." }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'N7', profile: { summary: "I wouldn't say I have AWS certification." }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'N8', profile: { summary: "I don't have AWS certification. I won't obtain it next year." }, claim: 'AWS certification', expect: 'CON' },
  { id: 'N9', profile: { summary: "I wasn't certified in AWS." }, claim: 'AWS certification', expect: 'CON' },
  { id: 'N10', profile: { summary: 'I was not certified in AWS.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'N11', profile: { summary: 'I am not certified in AWS.' }, claim: 'AWS certification', expect: 'CON' },
  { id: 'N12', profile: { summary: 'I hold AWS certification. I was not certified in AWS.' }, claim: 'AWS certification', expect: 'UNV' },
  { id: 'N13', profile: { summary: 'I am not certified in AWS.' }, claim: 'AWS experience', expect: 'UNV' },
  { id: 'N14', profile: { summary: 'I hold AWS certification. I do not have AWS experience.' }, claim: 'AWS certification', expect: 'SUP' },
  // Section 5 — bare-skill conflicts
  { id: 'C1', profile: { summary: 'I use Python.' }, claim: 'Python', expect: 'SUP' },
  { id: 'C2', profile: { summary: 'I do not know Python.' }, claim: 'Python', expect: 'CON' },
  { id: 'C3', profile: { summary: 'I use Python. I do not know Python.' }, claim: 'Python', expect: 'UNV' },
  { id: 'C4', profile: { summary: 'I use Python. I do not have AWS experience.' }, claim: 'Python', expect: 'SUP' },
  { id: 'C5', profile: { summary: 'I do not have AWS experience.' }, claim: 'Python', expect: 'UNV' },
  { id: 'C6', profile: { summary: 'I use Python. I do not know Java.' }, claim: 'Python', expect: 'SUP' },
];

let fail = 0;
for (const r of rows) {
  const a = assessClaim(r.claim, ev(r.profile)).assessment;
  const got = SUP(a) ? 'SUP' : a === 'contradicted' ? 'CON' : 'UNV';
  const ok = got === r.expect;
  if (!ok) fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${r.id}: ${r.claim} expect=${r.expect} got=${got} | ${JSON.stringify(r.profile)}`);
}
console.log(`\n${fail === 0 ? 'ALL MATRIX ROWS PASS' : `${fail} MATRIX ROW(S) FAIL`}`);
