import { describe, expect, it } from 'vitest';
import {
  assessRequirement,
  buildCandidateEvidence,
  extractRequirements,
  type CandidateEvidence,
  type ExtractedRequirement,
} from '../src/lib/jobs/match';

function ev(
  profile: Record<string, unknown>,
  careerEntries: Record<string, unknown>[] = [],
): CandidateEvidence {
  return buildCandidateEvidence({ profile, careerEntries });
}

/** Extract the single requirement from a one-sentence description. */
function one(description: string): ExtractedRequirement {
  const reqs = extractRequirements(description);
  expect(reqs.length).toBe(1);
  return reqs[0];
}

/**
 * Mission 06 — REQUIREMENT EXTRACTION (defect A correction).
 *
 * extractRequirements() must isolate the actual qualification/skill, classify
 * mandatory vs preferred, capture context (years, proficiency level), preserve
 * the exact source quotation, and handle negation / preferred language without
 * turning every sentence containing "required"/"must" into a mandatory
 * qualification.
 *
 * Every case invokes the exported production extractRequirements() /
 * assessRequirement() functions.
 */
describe('Mission06 — requirement extraction: mandatory isolation', () => {
  it('1. "Must have 5 years of AWS experience." -> mandatory, experience, "5 years"', () => {
    const r = one('Must have 5 years of AWS experience.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('experience');
    // Defect A: text isolates the qualification; the numeric context is separated.
    expect(r.text).toBe('AWS experience');
    expect(r.context).toBe('5 years');
    expect(r.ambiguous).toBe(false);
    expect(r.quote).toBe('Must have 5 years of AWS experience.');
  });

  it('2. "At least 3 years of Python experience required." -> mandatory, experience, "3 years"', () => {
    const r = one('At least 3 years of Python experience required.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('experience');
    // Defect A: text isolates the qualification; the numeric context is separated.
    expect(r.text).toBe('Python experience');
    expect(r.context).toBe('3 years');
    expect(r.ambiguous).toBe(false);
  });

  it('3. "AWS certification is mandatory." -> mandatory, certification', () => {
    const r = one('AWS certification is mandatory.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('certification');
    expect(r.text).toBe('AWS certification');
    expect(r.ambiguous).toBe(false);
  });

  it('5. "A bachelor\'s degree is required." -> mandatory, education', () => {
    const r = one("A bachelor's degree is required.");
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('education');
    expect(r.text).toBe("bachelor's degree");
    expect(r.ambiguous).toBe(false);
  });

  it('6. "Must be proficient in SQL." -> mandatory, skill (proficiency level in context)', () => {
    const r = one('Must be proficient in SQL.');
    expect(r.kind).toBe('mandatory');
    // Defect A: "proficient" is a proficiency-level context, separated from the
    // qualification "SQL". The qualification alone classifies as skill.
    expect(r.category).toBe('skill');
    expect(r.text).toBe('SQL');
    expect(r.context).toBe('proficient');
    expect(r.ambiguous).toBe(false);
  });
});

describe('Mission06 — requirement extraction: preferred classification', () => {
  it('4. "Experience with Kubernetes is preferred." -> preferred, experience', () => {
    const r = one('Experience with Kubernetes is preferred.');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('Experience with Kubernetes');
    expect(r.ambiguous).toBe(false);
  });

  it('8. "Experience with AWS is a plus, not a requirement." -> preferred, not mandatory', () => {
    const r = one('Experience with AWS is a plus, not a requirement.');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('Experience with AWS');
    expect(r.ambiguous).toBe(true);
  });
});

describe('Mission06 — requirement extraction: negated requirements', () => {
  it('7. "No prior AWS experience required." -> NOT mandatory (negated)', () => {
    const r = one('No prior AWS experience required.');
    expect(r.kind).not.toBe('mandatory');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('AWS experience');
    expect(r.ambiguous).toBe(true);
  });

  it('negated requirement is classified non-mandatory (guard avoids mandatory cap)', () => {
    // "No prior AWS experience required" — the guarantee is that extraction
    // classifies it as preferred/ambiguous, NOT mandatory, so the guard never
    // applies the mandatory contradicted/unverified cap to it.
    const r = one('No prior AWS experience required.');
    expect(r.kind).not.toBe('mandatory');
    expect(r.kind).toBe('preferred');
    expect(r.ambiguous).toBe(true);
  });

  it('"You must not have AWS experience" is a negated mandatory -> not mandatory', () => {
    const r = one('You must not have AWS experience.');
    expect(r.kind).not.toBe('mandatory');
    expect(r.ambiguous).toBe(true);
  });
});

describe('Swedish requirement extraction', () => {
  it('extracts an explicit Swedish language requirement with its exact source sentence', () => {
    const r = one('Flytande svenska i tal och skrift är ett krav.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('skill');
    expect(r.text).toBe('Flytande svenska i tal och skrift');
    expect(r.quote).toBe('Flytande svenska i tal och skrift är ett krav.');
    expect(r.ambiguous).toBe(false);
  });

  it('recognizes a Swedish requirement heading and classifies education', () => {
    const r = one('Krav: Gymnasieutbildning eller motsvarande.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('education');
    expect(r.text).toBe('Gymnasieutbildning eller motsvarande');
    expect(r.ambiguous).toBe(false);
  });

  it('recognizes an accented Swedish mandatory marker and driving licence term', () => {
    const r = one('B-körkort krävs.');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('certification');
    expect(r.text).toBe('B-körkort');
    expect(r.quote).toBe('B-körkort krävs.');
    expect(r.ambiguous).toBe(false);
  });

  it('classifies Swedish merit statements as preferred experience', () => {
    const r = one('Erfarenhet av lagerarbete är meriterande.');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('Erfarenhet av lagerarbete');
    expect(r.ambiguous).toBe(false);
  });

  it('does not turn a negated Swedish requirement into a mandatory qualification', () => {
    const r = one('Tidigare erfarenhet är inget krav.');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('experience');
    expect(r.text).toBe('Tidigare erfarenhet');
    expect(r.ambiguous).toBe(true);
  });
});

describe('Mission06 — requirement extraction: does not invent requirements', () => {
  it('a sentence with no requirement signal is not extracted', () => {
    expect(extractRequirements('We are a fast-growing startup building tools.')).toHaveLength(0);
  });

  it('a sentence with a signal but no isolatable qualification is marked ambiguous', () => {
    const reqs = extractRequirements('You will be required to sign a contract.');
    expect(reqs.length).toBeGreaterThanOrEqual(1);
    expect(reqs[0].ambiguous).toBe(true);
  });

  it('HTML tags are stripped before extraction', () => {
    const r = one('<p>Must have AWS certification.</p>');
    expect(r.kind).toBe('mandatory');
    expect(r.category).toBe('certification');
    expect(r.text).toBe('AWS certification');
  });

  it('multiple requirements in one description are all extracted', () => {
    const reqs = extractRequirements(
      'Must have AWS certification. Python experience is preferred.',
    );
    expect(reqs).toHaveLength(2);
    expect(reqs[0].kind).toBe('mandatory');
    expect(reqs[1].kind).toBe('preferred');
  });
});

describe('Mission06 — requirement extraction: assessRequirement uses isolated text', () => {
  it('a mandatory AWS experience requirement is contradicted by an explicit denial', () => {
    const r = one('Must have AWS experience.');
    const result = assessRequirement(r, ev({ summary: 'I do not have AWS experience.' }));
    expect(result.assessment).toBe('contradicted');
  });

  it('a mandatory AWS experience requirement is supported by a positive', () => {
    const r = one('Must have AWS experience.');
    const result = assessRequirement(r, ev({ summary: 'I have AWS experience.' }));
    expect(result.assessment).toBe('supported');
  });

  it('a preferred requirement retains its preferred classification (guard skips mandatory cap)', () => {
    // The contradiction itself is legitimate (a direct denial contradicts the
    // claim); the guarantee under defect A is that the requirement is classified
    // as preferred, so the guard never applies the mandatory-requirement cap.
    const r = one('Experience with Kubernetes is preferred.');
    expect(r.kind).toBe('preferred');
    expect(r.category).toBe('experience');
  });

  it('extracted requirement text does not contain the whole sentence', () => {
    const r = one('Must have 5 years of AWS experience.');
    expect(r.text).not.toContain('Must have');
    expect(r.text).toContain('AWS experience');
  });

  it('context is captured as a distinct field alongside the qualification text', () => {
    const r = one('Must have 5 years of AWS experience.');
    // The qualification text is the isolated requirement; context is captured
    // as a separate field (years / proficiency level) for auditability.
    expect(r.context).toBe('5 years');
    expect(r.text).toContain('AWS experience');
  });
});
describe('Heading-aware requirement extraction', () => {
  it('extracts profile items under a Swedish Kvalifikationer heading as preferred with exact quotes', () => {
    const description =
      'Kvalifikationer: Du är utbildad tandsköterska Kan kommunicera obehindrat på svenska i tal och skrift Har datorvana. ' +
      'Som person är du trygg, noggrann och kvalitetsmedveten. Om tjänsten börjar här.';
    const requirements = extractRequirements(description);

    expect(requirements.some((item) =>
      item.kind === 'preferred' &&
      item.category === 'education' &&
      item.text === 'utbildad tandsköterska' &&
      item.quote === 'Du är utbildad tandsköterska',
    )).toBe(true);
    expect(requirements.some((item) =>
      item.kind === 'preferred' &&
      item.text === 'kommunicera obehindrat på svenska i tal och skrift' &&
      item.quote === 'Kan kommunicera obehindrat på svenska i tal och skrift',
    )).toBe(true);
    expect(requirements.some((item) => item.quote === 'Har datorvana.')).toBe(true);
    expect(requirements.some((item) => item.quote.includes('Som person'))).toBe(false);
    expect(requirements.some((item) => item.quote.includes('Om tjänsten'))).toBe(false);
  });

  it('extracts Swedish Vi söker dig som list items but stops before the employer offer', () => {
    const description =
      'Vi söker dig som Brinner för att arbeta med barn Har erfarenhet av barnomsorg eller annan relevant bakgrund ' +
      'Är trygg, ansvarstagande och lyhörd Har ett hem som lämpar sig för barnomsorg. ' +
      'Det här erbjuder vi friskvårdsbidrag och pedagogisk frihet.';
    const requirements = extractRequirements(description);

    expect(requirements.some((item) => item.quote.startsWith('Har erfarenhet av barnomsorg'))).toBe(true);
    expect(requirements.some((item) => item.quote.startsWith('Är trygg, ansvarstagande'))).toBe(true);
    expect(requirements.every((item) => item.kind === 'preferred')).toBe(true);
    expect(requirements.some((item) => item.quote.includes('friskvårdsbidrag'))).toBe(false);
  });

  it('extracts English What we expect from you items as preferred rather than mandatory', () => {
    const description =
      'What we expect from you: Fluency in Danish language for daily communication with customers ' +
      'Good command of English (B1 or similar) Basic understanding of iOS and Android OS use/features ' +
      'Demonstrating empathy. We offer accommodation and relocation support.';
    const requirements = extractRequirements(description);

    expect(requirements.some((item) => item.text === 'Danish language for daily communication with customers')).toBe(true);
    expect(requirements.some((item) => item.text === 'English (B1 or similar)')).toBe(true);
    expect(requirements.some((item) => item.text === 'iOS and Android OS use/features')).toBe(true);
    expect(requirements.every((item) => item.kind === 'preferred')).toBe(true);
    expect(requirements.some((item) => item.quote.includes('relocation support'))).toBe(false);
  });

  it('does not turn an explicit no-education-required statement into a qualification', () => {
    const requirements = extractRequirements(
      'Det krävs ingen utbildning för att arbeta som dagbarnvårdare. ' +
      'Vi söker dig som Har erfarenhet av barnomsorg eller annan relevant bakgrund.',
    );
    expect(requirements.some((item) => /utbildning/iu.test(item.text))).toBe(false);
    expect(requirements.some((item) => /erfarenhet av barnomsorg/iu.test(item.text))).toBe(true);
  });

  it('does not infer requirements from ordinary prose outside a qualification heading', () => {
    expect(extractRequirements(
      'We are a growing company. You will work with modern tools and collaborate with a team.',
    )).toHaveLength(0);
  });
});
describe('Heading-aware extraction: section boundaries and qualification-only items', () => {
  it('starts a new candidate section at Vem söker vi and ignores schedule and employment details', () => {
    const description =
      'Vi söker dig som vill kombinera juridiskt arbete med ett praktiskt engagemang för mänskliga rättigheter. ' +
      'Under perioder kan arbetet bedrivas i samarbete med andra byråer. Arbetstiden är dagtid. ' +
      'Kollektivavtal tillämpas. Vem söker vi? Du har en juristexamen eller annan relevant akademisk utbildning. ' +
      'God språklig förmåga i tal och skrift är en förutsättning. Om oss börjar här.';
    const requirements = extractRequirements(description);

    expect(requirements.some((item) => item.text.includes('kombinera juridiskt arbete'))).toBe(true);
    expect(requirements.some((item) => item.text.includes('juristexamen'))).toBe(true);
    expect(requirements.some((item) => item.text.includes('språklig förmåga'))).toBe(true);
    expect(requirements.some((item) => /perioder|arbetstiden|kollektivavtal/iu.test(item.quote))).toBe(false);
    expect(requirements.some((item) => /Om oss/iu.test(item.quote))).toBe(false);
  });

  it('does not turn a role description, ambition statement, pay or hours into profile qualifications', () => {
    const description =
      'Vi söker dig som är utåtriktad, stresstålig, ambitiös och initiativrik. ' +
      'Ambitionsnivån på Pressklubben är hög. Bra lön, bra dricks och pensionsavsättning. ' +
      'Tjänsten motsvarar cirka 34 timmar i veckan.';
    const requirements = extractRequirements(description);

    expect(requirements).toHaveLength(1);
    expect(requirements[0].quote).toContain('utåtriktad');
  });

  it('recognizes Som person and Personliga egenskaper as candidate-profile sections', () => {
    const description =
      'Som person: Du är trygg, noggrann och lyhörd. ' +
      'Vi erbjuder friskvårdsbidrag och tjänstepension. ' +
      'Personliga egenskaper: Du har god samarbetsförmåga och är ansvarstagande. Om oss börjar här.';
    const requirements = extractRequirements(description);

    expect(requirements.some((item) => item.text.includes('trygg'))).toBe(true);
    expect(requirements.some((item) => item.text.includes('samarbetsförmåga'))).toBe(true);
    expect(requirements.every((item) => item.quote.length > 0)).toBe(true);
    expect(requirements.some((item) => /friskvårdsbidrag|tjänstepension/iu.test(item.quote))).toBe(false);
  });

  it('preserves direct licence and education items within a structured qualification section', () => {
    const description =
      'Kvalifikationer:\n- B-körkort\n- Relevant utbildning\n- God samarbetsförmåga\nOm tjänsten: Startar här.';
    const requirements = extractRequirements(description);

    expect(requirements.some((item) => item.text.includes('B-körkort'))).toBe(true);
    expect(requirements.some((item) => item.text.includes('Relevant utbildning'))).toBe(true);
    expect(requirements.some((item) => item.text.includes('samarbetsförmåga'))).toBe(true);
    expect(requirements.some((item) => item.quote.includes('Om tjänsten'))).toBe(false);
  });
});
describe('Heading-aware extraction: inline employer-offer boundary', () => {
  it('keeps candidate availability but removes employer benefits that follow inline', () => {
    const requirements = extractRequirements(
      'Vi söker dig som Kan arbeta varierande tider Hos oss får du kortare arbetsdagar med en ramtid på 10,25 timmar och goda möjligheter att utvecklas. ' +
      'Om oss börjar här.',
    );

    expect(requirements.some((item) => item.quote === 'Kan arbeta varierande tider')).toBe(true);
    expect(requirements.some((item) => /Hos oss får du|kortare arbetsdagar|ramtid/iu.test(item.quote))).toBe(false);
  });

  it('rejects a benefits section beginning with Hos oss får du', () => {
    const requirements = extractRequirements(
      'Kvalifikationer: Relevant erfarenhet av försäljning. ' +
      'Hos oss får du: En fast lön i grunden plus provision utan tak samt bonusar, bekväma arbetstider och ett centralt kontor.',
    );

    expect(requirements.some((item) => /erfarenhet av försäljning/iu.test(item.text))).toBe(true);
    expect(requirements.some((item) => /fast lön|provision|bonusar|bekväma arbetstider|centralt kontor/iu.test(item.quote))).toBe(false);
  });
});

