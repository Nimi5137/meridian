/**
 * Mission016A Phase 1 read-only diagnosis.
 * Runs the eight canonical contradiction cases from the task spec against the
 * current production implementation and prints actual assessments.
 */
import { assessClaim, buildCandidateEvidence } from '../../src/lib/jobs/match';

function assess(statement: string, claim: string): string {
  const e = buildCandidateEvidence({ profile: { summary: statement } });
  return assessClaim(claim, e).assessment;
}

interface Case {
  id: number;
  statement: string;
  claim: string;
  expected: string;
}

const cases: Case[] = [
  { id: 1, statement: 'I do not have AWS experience.', claim: 'AWS experience', expected: 'contradicted' },
  { id: 2, statement: 'I use AWS. I do not have AWS experience.', claim: 'AWS experience', expected: 'contradicted' },
  { id: 3, statement: 'I hold AWS certification. I do not have AWS experience.', claim: 'AWS certification', expected: 'supported' },
  { id: 4, statement: 'I hold AWS certification. I do not have AWS experience.', claim: 'AWS experience', expected: 'contradicted' },
  { id: 5, statement: 'I have Python experience. I do not have AWS experience.', claim: 'Python experience', expected: 'supported' },
  { id: 6, statement: 'I have Python experience. I do not have AWS experience.', claim: 'AWS experience', expected: 'contradicted' },
  { id: 7, statement: 'I have AWS experience. I do not have AWS experience.', claim: 'AWS experience', expected: 'unverified' },
  { id: 8, statement: 'I do not hold AWS certification and have AWS experience.', claim: 'AWS certification', expected: 'contradicted' },
  { id: 9, statement: 'I do not hold AWS certification and have AWS experience.', claim: 'AWS experience', expected: 'supported' },
  { id: 10, statement: 'I have AWS experience and do not hold AWS certification.', claim: 'AWS experience', expected: 'supported' },
  { id: 11, statement: 'I have AWS experience and do not hold AWS certification.', claim: 'AWS certification', expected: 'contradicted' },
  { id: 12, statement: 'I hold AWS certification and do not have AWS proficiency.', claim: 'AWS certification', expected: 'supported' },
  { id: 13, statement: 'I hold AWS certification and do not have AWS proficiency.', claim: 'AWS proficiency', expected: 'contradicted' },
];

let failures = 0;
for (const c of cases) {
  const actual = assess(c.statement, c.claim);
  const ok = actual === c.expected;
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'} case ${c.id}: claim=${c.claim} expected=${c.expected} actual=${actual} | "${c.statement}"`,
  );
}
console.log(`\n${failures === 0 ? 'ALL MATCH' : `${failures} MISMATCH(ES)`}`);
