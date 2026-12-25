import { z } from 'zod';

// =============================================================================
// Compatibility exports (existing consumers: match-actions.ts, jobs pages,
// tests/match.test.ts). These MUST remain exported with the same names.
// =============================================================================

const list = z.array(z.string().min(1).max(500)).max(8);
export const matchSchema = z
  .object({
    score: z.number().int().min(0).max(100),
    explanation: z.string().min(1).max(2000),
    strengths: list,
    gaps: list,
    eligibility_concerns: list,
    opportunities: list,
  })
  .strict();
export const matchInstruction =
  'Return a JSON object with exactly these keys: score (integer 0 to 100), explanation (string), ' +
  'strengths (array of strings), gaps (array of strings), eligibility_concerns (array of strings), ' +
  'opportunities (array of strings). Assess only explicit profile and job information; say when ' +
  'evidence is missing. Identify mandatory requirements separately in eligibility_concerns. Never ' +
  'infer work authorization, protected characteristics or qualifications. Score measures fit, not ' +
  'likelihood of an interview or offer.';

// =============================================================================
// Status model
// =============================================================================

/** The four assessment outcomes the engine can produce for a claim. */
export type AssessmentStatus = 'supported' | 'equivalent' | 'contradicted' | 'unverified';

/** A single claim assessment with a human-readable rationale (provenance). */
export interface ClaimAssessment {
  assessment: AssessmentStatus;
  rationale: string;
}

function supported(rationale: string): ClaimAssessment {
  return { assessment: 'supported', rationale };
}
function equivalent(rationale: string): ClaimAssessment {
  return { assessment: 'equivalent', rationale };
}
function contradicted(rationale: string): ClaimAssessment {
  return { assessment: 'contradicted', rationale };
}
function unverified(rationale: string): ClaimAssessment {
  return { assessment: 'unverified', rationale };
}

/** Qualification categories the engine distinguishes. */
export type QualificationCategory =
  | 'certification'
  | 'experience'
  | 'education'
  | 'skill'
  | 'responsibility'
  | 'constraint';

// =============================================================================
// Vocabulary
// =============================================================================

/** Words that denote a certification, licensing or formal qualification. */
const CERTIFICATION_TERMS = new Set([
  'cert', 'certification', 'certified', 'license', 'licensed', 'credential', 'qualification',
  // Swedish qualification and licence terms. normalizeToken removes diacritics.
  'certifikat', 'certifiering', 'korkort', 'b-korkort', 'legitimation', 'behorighet',
]);

/** Hands-on experience / expertise attributes (non-certification). */
const EXPERIENCE_TERMS = new Set(['experience', 'experienced', 'expert', 'erfarenhet']);

/** Proficiency is an experience-family attribute but a DISTINCT attribute from
 *  "experience": a proficiency denial must not contradict an experience claim and
 *  vice versa. */
const PROFICIENCY_TERMS = new Set(['proficiency', 'proficient']);

/** Skill-category marker terms. These denote the category itself (like
 *  "experience"/"certification") and must NOT be treated as required subject
 *  tokens (e.g. "SQL skills" -> subject is "SQL", not "SQL skill"). */
const SKILL_TERMS = new Set(['skill', 'skills']);

/**
 * Proficiency-LEVEL terms recognized by requirement extraction. These denote a
 * LEVEL of a skill (beginner/intermediate/advanced/expert) and are routed to a
 * subject-specific level assessment, distinct from the proficiency family
 * (proficiency/proficient), the experience family, certification, and education.
 *
 * NOTE: "expert" is also an EXPERIENCE_TERMS attribute token. When it appears
 * as a requirement level ("expert SQL skills") it is a LEVEL; the category
 * attribute (if present) is preserved in the requirement text separately.
 */
const SKILL_LEVEL_TERMS = new Set(['beginner', 'intermediate', 'advanced', 'expert']);

/** Education markers. "degree"/"diploma" route to education, never certification. */
const EDUCATION_TERMS = new Set([
  'degree', 'diploma', 'bachelor', 'master', 'phd', 'education', 'studied', 'studying',
  'utbildning', 'utbildad', 'utbildade', 'utbildningsbakgrund', 'examen', 'gymnasieutbildning',
  'gymnasieexamen', 'universitetsutbildning', 'yrkesutbildning',
]);

/** Experience-family context tokens (used to detect credential-modified contexts). */
const EXPERIENCE_CONTEXT_TOKENS = new Set([
  ...EXPERIENCE_TERMS, ...PROFICIENCY_TERMS,
]);

/** All qualified-category tokens (anything that makes a predicate non-pure-skill). */
const QUALIFICATION_CATEGORY_TOKENS = new Set([
  ...CERTIFICATION_TERMS, ...EXPERIENCE_TERMS, ...PROFICIENCY_TERMS, ...EDUCATION_TERMS,
]);

/** Verbs that establish a genuine WORK-EXPERIENCE relationship with the subject. */
const EXPERIENCE_RELATION_VERBS = new Set(['worked', 'working', 'work', 'works', 'use', 'uses', 'used', 'know', 'knows', 'knew']);

/** Possession / award verbs: a certification is held, not merely mentioned. */
const POSSESSION_VERBS = new Set([
  'hold', 'holds', 'held', 'have', 'has', 'had', 'earn', 'earns', 'earned',
  'obtain', 'obtains', 'obtained', 'award', 'awards', 'awarded', 'receive',
  'receives', 'received', 'get', 'gets', 'got', 'possess', 'possesses', 'possessed',
]);

/** Intent / future verbs: "plan to obtain" is not a held credential. */
const INTENT_VERBS = new Set([
  'plan', 'intend', 'hope', 'aim', 'want', 'try', 'seek', 'consider', 'looking', 'going',
]);

/** Future/irrealis modals: "I will obtain X" is a future plan, not a held credential. */
const FUTURE_MODAL_TOKENS = new Set(['will', 'shall', 'would']);

/** Hedge / uncertainty markers: a hedged clause is not a definite achievement. */
const HEDGE_TOKENS = new Set([
  'perhaps', 'maybe', 'possibly', 'probably', 'likely', 'uncertain', 'unsure', 'might',
  'could', 'suggest', 'suggested', 'suggests', 'appears', 'apparently', 'reportedly',
  'allegedly', 'supposedly', 'presumably', 'suppose', 'supposed', 'guess', 'guessed',
  'unclear', 'doubt', 'questionable',
]);

/** Terms that mark a STUDY/PREPARATION context for an education claim. */
const EDUCATION_STUDY_CONTEXT_TERMS = new Set([
  'studying', 'study', 'studied', 'preparing', 'prep', 'course', 'training', 'pursuing',
  'pursue', 'pursued', 'enrolled', 'enrolling',
]);

/** Terms that, within a possession object span, denote a non-possession context. */
const NON_POSSESSION_TOKENS = new Set([
  'software', 'workflow', 'workflows', 'program', 'programs', 'course', 'courses', 'exam',
  'exams', 'requirement', 'requirements', 'management', 'managing', 'study', 'studies',
  'preparation', 'preparing', 'training', 'teaching', 'teach', 'reviewing', 'reviewed',
  'familiar', 'interested', 'requires', 'required',
]);

/** Negation cues. */
const NEGATION_CUE_TOKENS = new Set([
  'not', 'no', 'never', 'none', 'lack', 'lacks', 'lacked', 'without', 'cannot', 'cant',
  'wont', 'dont', 'doesnt', 'didnt', 'havent', 'hasnt', 'hadnt', 'isnt', 'arent', 'wasnt',
  'werent', 'neither', 'nor',
]);

/** Contracted negation stems (the following token is "t"). */
const NEGATION_CONTRACTION_STEMS = new Set([
  'don', 'doesn', 'didn', 'haven', 'hasn', 'hadn', 'cant', 'wont', 'isnt', 'arent', 'wasnt',
  'werent',
]);

/** Speech-act verbs: when a negation governs one of these, it negates the act
 *  of claiming/denying/reporting, NOT the qualification itself (e.g. "I won't
 *  claim AWS proficiency" does not deny AWS proficiency). */
const META_CLAIM_VERBS = new Set([
  'claim', 'claims', 'claimed', 'say', 'says', 'said', 'state', 'states', 'stated',
  'assert', 'asserts', 'asserted', 'mention', 'mentions', 'mentioned', 'report',
  'reports', 'reported', 'acknowledge', 'acknowledges', 'acknowledged', 'deny',
  'denies', 'denied',
]);

/** Attitude / feeling / preference predicate complements. A BE-verb predicate
 *  whose complement is one of these expresses an attitude TOWARD the object, not
 *  a qualification of it. Negating such a predicate ("I am not interested in X")
 *  denies the attitude, NOT possession/experience/proficiency of X, and the
 *  predicate itself is not a genuine positive for a qualification claim. */
const ATTITUDE_PREDICATE_TERMS = new Set([
  'interested', 'uninterested', 'happy', 'unhappy', 'fond', 'tired', 'exhausted',
  'bored', 'excited', 'disappointed', 'satisfied', 'dissatisfied', 'keen', 'averse',
  'reluctant', 'willing', 'unwilling', 'ready', 'eager', 'afraid', 'scared',
  'worried', 'concerned', 'proud', 'grateful', 'annoyed', 'frustrated', 'impressed',
  'anxious', 'jealous', 'comfortable', 'uncomfortable', 'enthusiastic', 'skeptical',
  'supportive', 'opposed', 'indifferent', 'curious', 'passionate', 'confident',
  'embarrassed', 'ashamed', 'angry', 'sad', 'glad', 'pleased', 'content',
]);

/**
 * Adverbial degree / manner / distance modifiers that may INTERVENE between a
 * BE-verb copula and its predicative complement ("I am not [particularly |
 * really | at all] interested in X"). When identifying the predicative
 * complement head of a BE-verb predicate, these tokens are skipped together
 * with negation cues and fillers, so the complement head ("interested") is
 * still recognized. This is a principled complement-adverb strategy, not a
 * set of one-off exceptions for individual examples.
 *
 * Vocabulary limitation: this is a curated list of common adverbial modifiers,
 * not a full adverb lexicon. Unlisted adverbs between the copula and an
 * attitude complement will not be skipped, and the predicate may then be
 * misclassified as a direct qualification denial.
 */
const COMPLEMENT_ADVERBIAL_TOKENS = new Set([
  // degree / intensity
  'really', 'particularly', 'especially', 'particular', 'quite', 'rather', 'pretty',
  'just', 'even', 'much', 'far', 'too', 'so', 'very', 'highly', 'deeply', 'truly',
  'absolutely', 'totally', 'completely', 'fully', 'entirely', 'thoroughly', 'extremely',
  'somewhat', 'slightly', 'moderately', 'incredibly', 'remarkably', 'fairly',
  'reasonably', 'merely', 'purely', 'solely', 'greatly', 'strongly', 'mildly',
  'barely', 'hardly', 'scarcely', 'nearly', 'almost',
  // frequency / distance / manner
  'occasionally', 'always', 'often', 'sometimes', 'rarely', 'ever', 'all', 'any',
  'way', 'ways', 'manner', 'sense', 'sort', 'kind', 'bit', 'least', 'degree',
  'only', 'simply', 'literally', 'actually', 'seriously', 'honestly', 'frankly',
  'briefly', 'surely', 'indeed', 'essentially', 'basically', 'virtually',
  'practically',
]);

/** Determiners/adverbs that open a possession object span with negation. */
const OBJECT_NEGATION_DETERMINERS = new Set(['no', 'never', 'none', 'zero']);

/** Third-party holders: the credential belongs to someone else. */
const THIRD_PARTY_HOLDERS = new Set([
  'team', 'colleague', 'colleagues', 'company', 'employer', 'manager', 'they', 'them',
  'his', 'her', 'their', 'its', 'our', 'us',
]);

/** First-person markers: a holder mention alongside first person is the candidate's own role. */
const FIRST_PERSON_TOKENS = new Set(['i', 'my', 'me', 'we', 'mine']);

/** Filler tokens excluded from material scope. */
const FILLER_TOKENS = new Set([
  'a', 'an', 'the', 'with', 'in', 'on', 'at', 'for', 'to', 'of', 'and', 'or', 'but', 'yet',
  'also', 'plus', 'is', 'are', 'am', 'be', 'been', 'being', 'as', 'by', 'from', 'into',
  'over', 'under', 'about', 'that', 'this', 'it', 'its', 'myself', 'yourself',
]);

/** Parenthetical interjections that interrupt a negation cue and its verb. */
const PARENTHETICAL_INTERJECTIONS = new Set([
  'fact', 'really', 'actually', 'indeed', 'surely', 'honestly', 'truly', 'seriously',
  'frankly', 'briefly', 'simply', 'literally',
]);

/** Comma-bounded parenthetical phrases collapsed before clause splitting. */
const PARENTHETICAL_PHRASE_RE =
  /\s*,\s*(?:in fact|really|actually|indeed|surely|honestly|truly|seriously|frankly|briefly|simply|literally)\s*,?\s*/gi;

/**
 * Factive complement-negation markers. In a construction like
 * "It is not true/the case/so/fact that ...", the negation of the BE-verb
 * predicate governs the ENTIRE complement clause, so the predicates inside
 * the complement ("that I hold X") are negated too. Without propagation the
 * inner possession predicate is read as a genuine positive and an explicit
 * denial is misreported as SUPPORTED (violates the explicit-negative rule).
 */
const COMPLEMENT_NEGATION_MARKERS = new Set(['true', 'case', 'so', 'fact']);

/** Narrow alias equivalence rule: equivalent forms of the same subject. */
const ALIAS_MAP: Record<string, string> = {
  k8s: 'kubernetes',
  postgres: 'postgresql',
  aws: 'aws',
  gcp: 'google cloud platform',
  azure: 'azure',
};

/** Inflection map: map inflected forms to their canonical attribute/base token. */
const INFLECTION_MAP: Record<string, string> = {
  proficient: 'proficiency',
  experienced: 'experience',
  certifications: 'certification',
  certs: 'certification',
  licenses: 'license',
  credentials: 'credential',
  qualifications: 'qualification',
  degrees: 'degree',
  diplomas: 'diploma',
  skills: 'skill',
  experiences: 'experience',
  experts: 'expert',
  studied: 'study',
  studying: 'study',
  worked: 'work',
  working: 'work',
  uses: 'use',
  used: 'use',
  knowing: 'know',
  knows: 'know',
  holding: 'hold',
  holds: 'hold',
  having: 'have',
  has: 'have',
  had: 'have',
  earned: 'earn',
  obtains: 'obtain',
  obtained: 'obtain',
  awarded: 'award',
  receives: 'receive',
  received: 'receive',
  gets: 'get',
  got: 'get',
  plans: 'plan',
  intended: 'intend',
  wants: 'want',
  aims: 'aim',
  hopes: 'hope',
  tries: 'try',
  seeks: 'seek',
  considers: 'consider',
  manages: 'manage',
  managed: 'manage',
  requires: 'require',
  required: 'require',
  needs: 'need',
  needed: 'need',
  lacks: 'lack',
  lacked: 'lack',
  completes: 'complete',
  completed: 'complete',
  finishes: 'finish',
  finished: 'finish',
  teaches: 'teach',
  taught: 'teach',
  prepares: 'prepare',
  prepared: 'prepare',
  pursuing: 'pursue',
  pursued: 'pursue',
  enrolls: 'enroll',
  enrolled: 'enroll',
  offer: 'offer',
  offers: 'offer',
  offered: 'offer',
  possess: 'possess',
  possesses: 'possess',
  possessed: 'possess',
};

// =============================================================================
// Tokenization and canonicalization
// =============================================================================

/**
 * Common English contractions expanded to their component words before
 * tokenization, so negation cues ("not") and verbs are recognized consistently
 * regardless of whether the source uses "don't" or "do not".
 */
const CONTRACTION_EXPANSIONS: Record<string, string> = {
  "i'm": 'i am',
  "you're": 'you are',
  "we're": 'we are',
  "they're": 'they are',
  "don't": 'do not',
  "doesn't": 'does not',
  "didn't": 'did not',
  "haven't": 'have not',
  "hasn't": 'has not',
  "hadn't": 'had not',
  "can't": 'can not',
  "couldn't": 'could not',
  "won't": 'will not',
  "wouldn't": 'would not',
  "shouldn't": 'should not',
  "isn't": 'is not',
  "aren't": 'are not',
  "wasn't": 'was not',
  "weren't": 'were not',
  "ain't": 'is not',
};

function tokenize(text: string): string[] {
  let expanded = text.toLowerCase();
  for (const [contraction, replacement] of Object.entries(CONTRACTION_EXPANSIONS)) {
    expanded = expanded.split(contraction).join(replacement);
  }
  // Keep accented European words intact (e.g. Swedish "körkort" and "krävs").
  const matches = expanded.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return matches ? matches : [];
}

function normalizeToken(token: string): string {
  return token
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/^['’-]+|['’-]+$/g, '')
    .replace(/'s$/, '');
}

function canonicalToken(token: string): string {
  const norm = normalizeToken(token);
  if (ALIAS_MAP[norm]) return ALIAS_MAP[norm];
  if (INFLECTION_MAP[norm]) return INFLECTION_MAP[norm];
  return norm;
}

function canonicalSet(text: string): Set<string> {
  return new Set(tokenize(text).map(canonicalToken));
}

function materialScopeOf(tokens: Iterable<string>): string[] {
  const out: string[] = [];
  for (const t of tokens) {
    const c = canonicalToken(t);
    if (c && !FILLER_TOKENS.has(c)) out.push(c);
  }
  return out;
}

// =============================================================================
// Sentence / clause splitting
// =============================================================================

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function splitClauses(text: string): string[] {
  return text
    .replace(PARENTHETICAL_PHRASE_RE, ' ')
    // Split on sentence boundaries first, then on clause boundaries within each
    // sentence. This keeps a positive in one sentence from being contaminated by
    // a negation or qualification mention in a different sentence.
    .split(/(?<=[.!?])\s+/)
    .flatMap((sentence) =>
      sentence.split(/[,;]|\n|\s+(?:but|yet)\s+/i),
    )
    .map((c) => c.trim())
    .filter(Boolean);
}

// =============================================================================
// Predicate model
// =============================================================================

interface Predicate {
  verb: string;
  isPossession: boolean;
  /** Canonical tokens governed by this verb (the object span). */
  objectSpan: Set<string>;
  objectTokens: string[];
  negated: boolean;
  intent: boolean;
  /** True when this predicate is governed by an intervening speech-act verb
   *  (say/claim/...), making it reported speech rather than a direct
   *  assertion ("I wouldn't say I have X"). Reported predicates are not
   *  direct positive evidence nor direct denials. */
  reported: boolean;
}

/** Predicate verbs the parser recognizes. Participle forms that ALSO carry a
 *  qualification attribute (certified/licensed/experienced) are intentionally
 *  EXCLUDED so they do not truncate object spans within a noun phrase
 *  ("the AWS Certified Solutions Architect credential"); the BE verb carries
 *  them in its object span instead. */
const PREDICATE_VERBS = new Set([
  'hold', 'holds', 'held', 'have', 'has', 'had', 'earn', 'earns', 'earned', 'obtain',
  'obtains', 'obtained', 'award', 'awards', 'awarded', 'receive', 'receives', 'received',
  'get', 'gets', 'got', 'possess', 'possesses', 'possessed', 'work', 'works', 'worked',
  'working', 'use', 'uses', 'used', 'using', 'know', 'knows', 'knew', 'known', 'teach',
  'teaches', 'taught', 'study', 'studies', 'studied', 'studying', 'prepare', 'prepares',
  'prepared', 'preparing', 'plan', 'plans', 'planned', 'want', 'wants', 'intend',
  'intends', 'pursue', 'pursues', 'pursued', 'enroll', 'enrolls', 'enrolled', 'manage',
  'manages', 'managed', 'require', 'requires', 'required', 'need', 'needs', 'needed',
  'lack', 'lacks', 'lacked', 'complete', 'completes', 'completed', 'finish', 'finishes',
  'finished', 'qualify', 'qualifies', 'certify', 'certifies', 'license', 'licenses',
  'offer', 'offers', 'offered', 'seek', 'seeks', 'seeking', 'try', 'tries', 'tried',
  'aim', 'aims', 'aimed', 'hope', 'hopes', 'hoped', 'consider', 'considers',
  'considered', 'going', 'reviewing', 'reviewed', 'attending', 'attended',
]);

const BE_VERBS = new Set(['is', 'are', 'am', 'be', 'been', 'being', 'was', 'were']);

function regionHasNegation(region: string[]): boolean {
  return region.some((t) => {
    const c = canonicalToken(t);
    return NEGATION_CUE_TOKENS.has(c) || NEGATION_CONTRACTION_STEMS.has(c);
  });
}

function clausePredicates(clause: string): Predicate[] {
  const rawToks = tokenize(clause);
  const toks = rawToks.map(canonicalToken);
  const predicates: Predicate[] = [];
  let prevVerbIdx = -1;
  let prevObjEnd = 0;
  for (let i = 0; i < toks.length; i++) {
    const verb = toks[i];
    if (!PREDICATE_VERBS.has(verb) && !BE_VERBS.has(verb)) continue;
    // Object span: tokens after the verb up to the next predicate verb.
    let objEnd = toks.length;
    for (let j = i + 1; j < toks.length; j++) {
      if (PREDICATE_VERBS.has(toks[j]) || BE_VERBS.has(toks[j])) {
        objEnd = j;
        break;
      }
    }
    const objectTokens = rawToks.slice(i + 1, objEnd).map(canonicalToken);
    const objectSpan = new Set(objectTokens);
    const isPossession = POSSESSION_VERBS.has(verb);
    // Negation region.
    let negationRegion: string[];
    if (BE_VERBS.has(verb)) {
      negationRegion = rawToks.slice(i + 1, objEnd);
    } else {
      negationRegion = auxiliaryRegionFor(rawToks, prevVerbIdx, prevObjEnd, i);
    }
    let negated = regionHasNegation(negationRegion);
    if (!negated && isPossession && objectTokens.length > 0) {
      if (OBJECT_NEGATION_DETERMINERS.has(objectTokens[0])) negated = true;
    }
    if (NEGATION_CONTRACTION_STEMS.has(verb) || NEGATION_CUE_TOKENS.has(verb)) {
      // A standalone negation verb (lack) or contracted negation as the verb.
      if (NEGATION_CUE_TOKENS.has(verb) || verb === 'lack') negated = true;
    }
    // Intent: infinitival complement of an intent verb, or future modal governed.
    let intent = false;
    if (isPossession && rawToks[i - 1] === 'to') {
      if (rawToks.slice(0, i).map(canonicalToken).some((t) => INTENT_VERBS.has(t))) {
        intent = true;
      }
    }
    // Intent: future modal directly before the verb ("I will obtain X") OR a
    // future modal before a negation cue ("I won't obtain X" = "I will not
    // obtain X") — a future intention, not a denial of a held qualification.
    if (isPossession) {
      const prev1 = canonicalToken(rawToks[i - 1] ?? '');
      const prev2 = canonicalToken(rawToks[i - 2] ?? '');
      if (FUTURE_MODAL_TOKENS.has(prev1) || (NEGATION_CUE_TOKENS.has(prev1) && FUTURE_MODAL_TOKENS.has(prev2))) {
        intent = true;
      }
    }
    // Reported: an intervening speech-act verb (say/claim/...) governs this
    // predicate, so it is reported speech rather than a direct assertion.
    const gapStart = prevObjEnd;
    const reported =
      isPossession &&
      [...new Set(rawToks.slice(gapStart, i).map(canonicalToken))].some((t) =>
        META_CLAIM_VERBS.has(t),
      );
    predicates.push({ verb, isPossession, objectSpan, objectTokens, negated, intent, reported });
    prevVerbIdx = i;
    prevObjEnd = objEnd;
  }
  // Complement-clause negation propagation: a negated BE-verb predicate in a
  // factive complement construction ("It is not true/the case that ...")
  // negates the predicates of the complement clause it governs. The negation
  // of the BE verb alone would leave the inner possession predicate looking
  // like a genuine positive, misreporting an explicit denial as SUPPORTED.
  for (let m = 0; m < predicates.length; m++) {
    const p = predicates[m];
    if (!p.negated) continue;
    if (!BE_VERBS.has(canonicalToken(p.verb))) continue;
    if (!p.objectSpan.has('that')) continue;
    const hasComplementMarker = [...p.objectSpan].some((t) =>
      COMPLEMENT_NEGATION_MARKERS.has(t),
    );
    if (!hasComplementMarker) continue;
    for (let q = m + 1; q < predicates.length; q++) {
      predicates[q].negated = true;
    }
  }
  return predicates;
}

/** Auxiliary negation region for the predicate verb at index `i`. */
function auxiliaryRegionFor(
  rawToks: string[],
  prevVerbIdx: number,
  prevObjEnd: number,
  i: number,
): string[] {
  const region: string[] = [];
  // A negation that governs an intervening META-CLAIM verb (say/claim/...) does
  // NOT attach to a later possession verb. Find the last meta-claim verb in the
  // gap and start the negation region after it, so "wouldn't say I have X" does
  // not negate the "have X" possession.
  let gapStart = prevObjEnd;
  for (let k = prevObjEnd; k < i; k++) {
    if (META_CLAIM_VERBS.has(canonicalToken(rawToks[k]))) gapStart = k + 1;
  }
  for (let k = gapStart; k < i; k++) region.push(rawToks[k]);
  for (let k = prevVerbIdx + 1; k < prevObjEnd; k++) {
    const isContraction =
      NEGATION_CONTRACTION_STEMS.has(rawToks[k]) && rawToks[k + 1] === 't';
    if (!NEGATION_CUE_TOKENS.has(rawToks[k]) && !isContraction) continue;
    const afterCue = isContraction ? k + 2 : k + 1;
    if (afterCue > i) continue;
    let gapIsFiller = true;
    for (let m = afterCue; m < i; m++) {
      const gapTok = canonicalToken(rawToks[m]);
      const isGapFiller =
        FILLER_TOKENS.has(gapTok) || PARENTHETICAL_INTERJECTIONS.has(gapTok);
      if (!isGapFiller) {
        gapIsFiller = false;
        break;
      }
    }
    if (gapIsFiller && (PREDICATE_VERBS.has(canonicalToken(rawToks[i])) || BE_VERBS.has(canonicalToken(rawToks[i])))) {
      region.push(rawToks[k]);
      if (isContraction) region.push(rawToks[k + 1]);
    }
  }
  return region;
}

// =============================================================================
// Negation model
// =============================================================================

interface NegationStatement {
  statement: string;
  clause: string;
  scopeTokens: string[];
  negatesPossession: boolean;
  field: string;
  entryId?: string;
}

/** Does a possession object span denote an experience/training/preparation
 *  context (i.e. NOT a genuine held credential)? */
function objectSpanIsExperienceContext(objectTokens: string[]): boolean {
  return objectTokens.some((t) => {
    const c = canonicalToken(t);
    return EXPERIENCE_CONTEXT_TOKENS.has(c) || NON_POSSESSION_TOKENS.has(c);
  });
}

/** Split an object span into conjunct segments on conjunction tokens. Each
 *  conjunct is a separate noun phrase ("I hold AWS certification and AWS
 *  experience" -> ["aws certification", "aws experience"]). */
function conjunctSegments(objectTokens: string[]): string[][] {
  const segments: string[][] = [[]];
  for (const t of objectTokens) {
    if (OBJECT_CONJUNCTION_TOKENS.has(t)) {
      segments.push([]);
    } else {
      segments[segments.length - 1].push(t);
    }
  }
  return segments;
}

/**
 * Does the object span block CREDENTIAL grounding for the given required
 * subject? A credential mention blocks grounding only when the credential and
 * the experience/non-possession context lie in the SAME conjunct segment
 * (e.g. "AWS certification experience"). An experience token in a DIFFERENT
 * conjunct ("I hold AWS certification and AWS experience") must not
 * contaminate the credential segment — coordinated objects ground each
 * conjunct independently. When the required subject spans multiple segments
 * (distributed plural, e.g. "I hold AWS and PMP certifications"), the full
 * span is checked, preserving the established list-clause behavior.
 */
function objectSpanBlocksCredentialFor(
  objectTokens: string[],
  requiredCanon: string[],
): boolean {
  if (requiredCanon.length > 0) {
    const segments = conjunctSegments(objectTokens);
    const subjectIdx = segments.findIndex((seg) =>
      requiredCanon.every((t) => seg.includes(t)),
    );
    if (subjectIdx >= 0) {
      const subjectSegment = segments[subjectIdx];
      const hasCert = subjectSegment.some((t) =>
        CERTIFICATION_TERMS.has(canonicalToken(t)),
      );
      if (!hasCert) return false;
      // An experience token in a segment BEFORE the credential segment means
      // the main predicate is about experience ("I have experience with AWS
      // certification") — the credential is in a "with" phrase, not held.
      // Only counts if the preceding segment is PURE experience (no cert
      // term) — a preceding segment with its own credential ("AWS certification
      // experience and PMP certification") is a separate conjunct, not an
      // experience-with-credential context.
      const precedingHasExperience = segments
        .slice(0, subjectIdx)
        .some(
          (seg) =>
            objectSpanIsExperienceContext(seg) &&
            !seg.some((t) => CERTIFICATION_TERMS.has(canonicalToken(t))),
        );
      if (precedingHasExperience) return true;
      // "with" modifier pattern: "I hold AWS certification with substantial
      // experience..." — the experience is a modifier AFTER "with", not a
      // contamination of the credential. Split the segment at "with" and
      // check only the pre-"with" portion for experience context.
      const withIdx = subjectSegment.indexOf('with');
      if (withIdx >= 0) {
        const preWith = subjectSegment.slice(0, withIdx);
        return objectSpanIsExperienceContext(preWith);
      }
      return objectSpanIsExperienceContext(subjectSegment);
    }
  }
  return objectSpanIsExperienceContext(objectTokens);
}

/** Does a predicate express an ATTITUDE / feeling / preference toward its
 *  object (rather than a qualification of it)? Only BE-verb predicates can be
 *  attitude predicates. The predicative complement is the first CONTENT token
 *  after the BE verb, skipping negation cues, fillers, and adverbial degree /
 *  manner / distance modifiers (e.g. "not particularly interested", "not at all
 *  interested"). If that complement head is an attitude term, the clause states
 *  an attitude toward the object, not a qualification of it. */
function isAttitudePredicate(p: Predicate): boolean {
  if (!BE_VERBS.has(canonicalToken(p.verb))) return false;
  for (const t of p.objectTokens) {
    const c = canonicalToken(t);
    if (
      NEGATION_CUE_TOKENS.has(c) ||
      FILLER_TOKENS.has(c) ||
      COMPLEMENT_ADVERBIAL_TOKENS.has(c)
    ) {
      continue;
    }
    return ATTITUDE_PREDICATE_TERMS.has(c);
  }
  return false;
}

/**
 * Does a NEGATED predicate explicitly deny possession of a held credential?
 *
 * Two forms count:
 *  - A possession-verb denial ("I do not hold AWS certification").
 *  - A negated BE-verb statement whose object span carries a certification
 *    attribute ("I am/was not certified in AWS") — an explicit, unambiguous
 *    denial of the exact certification claim. The BE verb is not a possession
 *    verb, so this must be handled explicitly rather than via `isPossession`.
 *
 * This is used ONLY to decide whether a negation contradicts a certification
 * claim; category isolation is preserved because the caller still checks the
 * claim's own attribute family against the negation scope.
 */
function predicateNegatesCertPossession(p: Predicate): boolean {
  if (!p.negated) return false;
  // An attitude predicate ("I am not interested in X") denies the attitude,
  // not possession of a credential — never a cert-possession negation.
  if (isAttitudePredicate(p)) return false;
  if (p.isPossession && !objectSpanIsExperienceContext(p.objectTokens)) return true;
  if (BE_VERBS.has(canonicalToken(p.verb)) && setHasFamily(p.objectSpan, 'certification')) {
    return true;
  }
  return false;
}

/** Does a clause attribute the relationship to a third-party holder? */
function clauseAttributesToThirdParty(clauseText: string): boolean {
  const raw = tokenize(clauseText);
  for (let i = 0; i < raw.length; i++) {
    if (!PREDICATE_VERBS.has(canonicalToken(raw[i])) && !BE_VERBS.has(canonicalToken(raw[i]))) continue;
    const subjectToken = i > 0 ? canonicalToken(raw[i - 1]) : '';
    if (THIRD_PARTY_HOLDERS.has(subjectToken)) return true;
    break;
  }
  const hasFirstPerson = raw.some((t) => FIRST_PERSON_TOKENS.has(canonicalToken(t)));
  if (!hasFirstPerson && [...THIRD_PARTY_HOLDERS].some((t) => raw.includes(t))) {
    return true;
  }
  return false;
}

/** Extract negation statements from a single evidence statement. */
function extractNegations(statement: string, field: string, entryId?: string): NegationStatement[] {
  const out: NegationStatement[] = [];
  const clauses = splitClauses(statement);
  for (const clause of clauses) {
    const predicates = clausePredicates(clause);
    const negatedPredicates = predicates.filter((p) => p.negated);
    const protectedObjects = new Set<string>();
    for (const p of predicates) {
      if (p.negated) continue;
      for (const t of p.objectSpan) protectedObjects.add(canonicalToken(t));
    }
    const clauseMaterial = materialScopeOf(canonicalSet(clause));
    const fallbackTokens = clauseMaterial.filter((t) => !protectedObjects.has(t));
    const fallbackNegatesPossession = clauseHasCategory(new Set(clauseMaterial), 'certification');

    if (negatedPredicates.length > 0) {
      for (const p of negatedPredicates) {
        // A negation governed by a future modal ("won't obtain X" = "will not
        // obtain X") is a future intention, not a denial of a held
        // qualification — do not record it as a negation. A REPORTED predicate
        // (governed by a speech-act verb) is likewise not a direct denial.
        if (p.intent || p.reported) continue;
        // An attitude predicate ("I am not interested in X") negates the
        // attitude, not the qualification — do not record it as a negation.
        if (isAttitudePredicate(p)) continue;
        const tokens =
          p.objectSpan.size > 0 ? materialScopeOf(p.objectSpan) : fallbackTokens;
        out.push({
          statement,
          clause,
          scopeTokens: tokens,
          negatesPossession: predicateNegatesCertPossession(p),
          field,
          entryId,
        });
      }
    } else if (regionHasNegation(tokenize(clause))) {
      // Bare negation fragment with no carrying predicate.
      // If a speech-act verb is present, the negation governs the act of
      // claiming/denying, not the qualification itself — do not attribute it
      // to the qualification (e.g. "I won't claim AWS proficiency").
      const clauseToks = canonicalSet(clause);
      if ([...clauseToks].some((t) => META_CLAIM_VERBS.has(t))) {
        // Negation does not apply to the qualification; skip.
      } else {
        out.push({
          statement,
          clause,
          scopeTokens: fallbackTokens,
          negatesPossession: fallbackNegatesPossession,
          field,
          entryId,
        });
      }
    }
  }
  return out;
}

// =============================================================================
// Evidence model
// =============================================================================

interface EvidenceItem {
  field: string;
  origin: string;
  statement: string;
  entryId?: string;
  /** Exact normalized role title for narrowly scoped experience evidence. */
  roleTitle?: string;
}

export interface CandidateEvidence {
  items: EvidenceItem[];
  negations: NegationStatement[];
}

export interface BuildCandidateEvidenceInput {
  profile?: Record<string, unknown>;
  careerEntries?: Array<Record<string, unknown>>;
}

/** Known profile text fields used for evidence, mapped to a provenance field name. */
const PROFILE_TEXT_FIELDS: Array<{ key: string; field: string }> = [
  { key: 'summary', field: 'summary' },
  { key: 'skills', field: 'skills' },
  { key: 'certifications', field: 'certifications' },
  { key: 'licenses', field: 'licenses' },
  { key: 'education', field: 'education' },
  { key: 'experience', field: 'experience' },
  { key: 'experience_summary', field: 'experience_summary' },
  { key: 'projects', field: 'projects' },
  { key: 'volunteering', field: 'volunteering' },
  { key: 'awards', field: 'awards' },
  { key: 'publications', field: 'publications' },
];

/** Build structured candidate evidence from a profile and career entries. */
export function buildCandidateEvidence(input: BuildCandidateEvidenceInput): CandidateEvidence {
  const items: EvidenceItem[] = [];
  const profile = input.profile ?? {};
  const entries = input.careerEntries ?? [];

  for (const { key, field } of PROFILE_TEXT_FIELDS) {
    const value = profile[key];
    if (typeof value === 'string' && value.trim()) {
      // Structured credential fields (certifications, licenses) are listing
      // assertions — wrap them in an explicit possession statement so the
      // engine's predicate-level grounding recognizes them as held credentials.
      const statement =
        field === 'certifications' || field === 'licenses'
          ? `I hold ${value}`
          : value;
      items.push({ field, origin: 'profile', statement });
    }
  }
  entries.forEach((entry, idx) => {
    const kind = typeof entry.kind === 'string' ? entry.kind : 'experience';
    const title = typeof entry.title === 'string' ? entry.title : '';
    const description = typeof entry.description === 'string' ? entry.description : '';
    const entryId = `${kind}:${title || String(idx)}`;
    const confirmedEntry = entry.review_state === 'accepted'
      && (entry.verification_level === 'user_confirmed'
        || entry.verification_level === 'independently_verified');
    const roleTitle = title.replace(/[.!?;\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();

    // A confirmed work-history title establishes the role held, not the skills
    // associated with that role. Keep it in a dedicated evidence field so
    // skill, certification, education, and proficiency checks cannot use it.
    if (
      kind === 'experience'
      && confirmedEntry
      && roleTitle
      && !/\b(?:not|no|never|without)\b/i.test(roleTitle)
    ) {
      items.push({
        field: 'experience_title',
        origin: 'career_entries',
        statement: `I worked as ${roleTitle}.`,
        entryId,
        roleTitle,
      });
    }

    if (description.trim()) {
      items.push({
        field: kind,
        origin: 'career_entries',
        statement: description,
        entryId,
      });
    }
  });

  const negations: NegationStatement[] = [];
  for (const item of items) {
    // Generated role-title statements are positive role labels, not a source
    // for interpreting negation or contradictory qualifications.
    if (item.field === 'experience_title') continue;
    for (const neg of extractNegations(item.statement, item.field, item.entryId)) {
      negations.push(neg);
    }
  }
  return { items, negations };
}

function allItems(evidence: CandidateEvidence): EvidenceItem[] {
  return evidence.items;
}

// =============================================================================
// Claim helpers
// =============================================================================

/** Category token sets used to route claims to a qualification category. */
const CATEGORY_TOKEN_SETS: Record<QualificationCategory, string[]> = {
  certification: [...CERTIFICATION_TERMS],
  experience: [...EXPERIENCE_TERMS, ...PROFICIENCY_TERMS],
  education: [...EDUCATION_TERMS],
  skill: [...SKILL_TERMS],
  responsibility: [],
  constraint: [],
};

/** The distinct attribute families the engine recognizes. Proficiency and
 *  experience are SEPARATE families so a proficiency denial does not contradict
 *  an experience claim (or vice versa). */
type AttributeFamily = 'certification' | 'experience' | 'proficiency' | 'education';

/**
 * Work-history titles can substantiate role-specific experience only. They are
 * deliberately excluded from bare skills, proficiency, certification, and
 * education checks because a job title does not prove those qualifications.
 */
function itemsForClaimFamily(
  evidence: CandidateEvidence,
  claimFamily: AttributeFamily | null,
  requiredTokens?: readonly string[],
): EvidenceItem[] {
  const required = new Set((requiredTokens ?? []).map(canonicalToken));
  return allItems(evidence).filter((item) => {
    if (item.field !== 'experience_title') return true;
    if (claimFamily !== 'experience' || !item.roleTitle || required.size === 0) return false;
    const roleTokens = subjectTokens(item.roleTitle);
    // A title supports only a role-experience requirement that explicitly
    // names the complete title; it must not imply a tool/skill experience
    // claim merely because a technology appears inside the title.
    return roleTokens.length > 0 && roleTokens.every((token) => required.has(token));
  });
}

/** Map a raw token to its attribute family (checking both canonical and raw forms
 *  so inflected forms canonicalization may strip still resolve). */
function attributeFamilyOf(rawToken: string): AttributeFamily | null {
  const c = canonicalToken(rawToken);
  if (CERTIFICATION_TERMS.has(c) || CERTIFICATION_TERMS.has(rawToken)) return 'certification';
  if (PROFICIENCY_TERMS.has(c) || PROFICIENCY_TERMS.has(rawToken)) return 'proficiency';
  if (EXPERIENCE_TERMS.has(c) || EXPERIENCE_TERMS.has(rawToken)) return 'experience';
  if (EDUCATION_TERMS.has(c) || EDUCATION_TERMS.has(rawToken)) return 'education';
  return null;
}

/** Does any token in a set belong to the given attribute family? */
function setHasFamily(tokens: Iterable<string>, family: AttributeFamily): boolean {
  for (const t of tokens) {
    if (attributeFamilyOf(t) === family) return true;
  }
  return false;
}

/** Does any token in a set belong to any qualification family? */
function setHasAnyQualification(tokens: Iterable<string>): boolean {
  for (const t of tokens) {
    if (attributeFamilyOf(t) !== null) return true;
  }
  return false;
}

/** Determine the qualification category of a claim. */
export function requirementCategory(claim: string): QualificationCategory {
  const set = canonicalSet(claim);
  if ([...CERTIFICATION_TERMS].some((t) => set.has(t))) return 'certification';
  if ([...EDUCATION_TERMS].some((t) => set.has(t))) return 'education';
  if ([...EXPERIENCE_TERMS, ...PROFICIENCY_TERMS].some((t) => set.has(t))) return 'experience';
  return 'skill';
}

/** The attribute family a claim asserts (certification/experience/proficiency/
 *  education), or null for a bare skill claim with no attribute token. */
function claimAttributeFamily(claim: string): AttributeFamily | null {
  const set = canonicalSet(claim);
  for (const t of set) {
    const f = attributeFamilyOf(t);
    if (f !== null) return f;
  }
  return null;
}

/** The subject (material) tokens of a claim: canonical tokens minus category
 *  attribute tokens (certification/experience/proficiency/education) and skill
 *  category markers, and minus filler. */
function subjectTokens(claim: string): string[] {
  const set = canonicalSet(claim);
  return [...set].filter(
    (t) =>
      attributeFamilyOf(t) === null &&
      !CATEGORY_TOKEN_SETS.skill.includes(t) &&
      !FILLER_TOKENS.has(t) &&
      t.length > 1,
  );
}

function clauseHasCategory(tokens: Set<string>, category: QualificationCategory): boolean {
  const cats = CATEGORY_TOKEN_SETS[category] ?? [];
  return [...tokens].some((t) => cats.includes(t));
}

/** Does a negation explicitly contradict a claim? The negation scope must carry
 *  the COMPLETE subject AND the claim's attribute family. */
function negationContradictsClaim(
  neg: NegationStatement,
  required: string[],
  claimFamily: AttributeFamily | null,
): boolean {
  const scope = new Set(neg.scopeTokens.map((t) => canonicalToken(t)));
  if (!required.every((t) => scope.has(canonicalToken(t)))) return false;
  if (claimFamily !== null) {
    return setHasFamily(scope, claimFamily);
  }
  // Bare skill claim: the negation must be a PURE skill negation.
  return !setHasAnyQualification(scope);
}

/** Does the predicate's span (verb + object) carry the claim's attribute family?
 *  The verb is included because "I am certified" carries certification via the
 *  verb, and "I worked with AWS" carries experience via the work-relation verb. */
function predicateCarriesFamily(p: Predicate, family: AttributeFamily | null, strict = false): boolean {
  if (family === null) {
    return !setHasAnyQualification([p.verb, ...p.objectSpan]);
  }
  if (family === 'experience' && !strict && EXPERIENCE_RELATION_VERBS.has(p.verb)) return true;
  return setHasFamily([p.verb, ...p.objectSpan], family);
}

/**
 * Does a predicate carry a specific skill LEVEL (beginner/intermediate/advanced/
 * expert)? The level must appear in the predicate's governed span (the object
 * span, or the verb itself) so it is LINKED to whatever subject the predicate
 * governs. A level attached to a different subject (e.g. "advanced Python")
 * will not satisfy a requirement for SQL because the subject-governing check
 * (required tokens present in the object span) fails first.
 */
function predicateCarriesLevel(p: Predicate, levels: string[]): boolean {
  const objCanon = new Set(p.objectTokens.map(canonicalToken));
  if (levels.some((l) => objCanon.has(l))) return true;
  return levels.some((l) => canonicalToken(p.verb) === l);
}

/** Does the predicate establish a genuine positive relationship that could
 *  ground a qualification claim? Used both for conflict detection and grounding.
 *
 *  When `family` is null the claim is a BARE SKILL: a non-negated, non-intent
 *  predicate governing a pure-skill object span is genuine (e.g. "I use Python",
 *  "I know Python"). Predicates that carry a qualification attribute are NOT
 *  bare-skill grounding (they belong to qualification claims and are handled
 *  with a non-null family). */
function isGenuinePositivePredicate(
  p: Predicate,
  family: AttributeFamily | null = null,
  requiredCanon: string[] = [],
  strict = false,
): boolean {
  if (p.negated || p.intent || p.reported) return false;
  // An attitude predicate ("I am unhappy with my X experience") states an
  // attitude toward the object, not a qualification of it — not a genuine
  // positive for any qualification claim.
  if (isAttitudePredicate(p)) return false;
  const hasQualification = [p.verb, ...p.objectSpan].some((t) =>
    QUALIFICATION_CATEGORY_TOKENS.has(t),
  );
  if (family === null) {
    // Bare-skill grounding: genuine when the predicate governs a non-empty
    // pure-skill object span and carries no qualification attribute.
    if (hasQualification) return false;
    return p.objectSpan.size > 0;
  }
  // An experience-relation verb ("I worked with AWS") establishes work
  // experience even without an explicit "experience" token. In strict mode
  // (used when a contradicting negation exists), relation verbs are NOT
  // accepted — only predicates carrying an explicit qualification token.
  const isExperienceRelation =
    family === 'experience' && !strict && EXPERIENCE_RELATION_VERBS.has(p.verb);
  if (!hasQualification && !isExperienceRelation) return false;
  const hasCredential = [p.verb, ...p.objectSpan].some((t) =>
    CERTIFICATION_TERMS.has(t),
  );
  if (hasCredential) {
    // Credential-modified context: genuine only when it's a true possession OR a
    // BE-verb statement of certification ("I am certified"), and NOT a mere
    // mention of certification-experience/training. The experience-context
    // gate is scoped to the conjunct segment carrying the required subject so
    // an experience token in a DIFFERENT conjunct does not contaminate the
    // credential segment (coordinated objects ground each conjunct
    // independently).
    const isBeStatement = BE_VERBS.has(p.verb) && setHasFamily(p.objectSpan, 'certification');
    return (p.isPossession || isBeStatement) &&
      !objectSpanBlocksCredentialFor(p.objectTokens, requiredCanon);
  }
  // Pure experience/proficiency/education object, or an experience-relation verb
  // ("I worked with AWS"): genuine if not negated/intent.
  return true;
}

/** Does the evidence carry a GENUINE positive predicate about the complete
 *  required subject AND the claim's attribute family? */
function hasGenuinePositive(
  evidence: CandidateEvidence,
  required: string[],
  claimFamily: AttributeFamily | null,
  strict = false,
): boolean {
  return findGenuinePositiveItem(evidence, required, claimFamily, strict) !== null;
}

/** Find the evidence item containing a genuine positive predicate for the
 *  required subject and claim family. Returns the item or null.
 *
 *  When `strict` is true (used when a contradicting negation exists),
 *  experience-relation verbs (e.g. "use", "know") do NOT establish a
 *  genuine positive for the experience family — only predicates carrying
 *  an explicit qualification token (e.g. "experience") count. This prevents
 *  a skill statement like "I use AWS" from overriding an explicit experience
 *  negation like "I do not have AWS experience". */
function findGenuinePositiveItem(
  evidence: CandidateEvidence,
  required: string[],
  claimFamily: AttributeFamily | null,
  strict = false,
): EvidenceItem | null {
  const requiredCanon = required.map(canonicalToken);
  if (requiredCanon.length === 0) return null;
  for (const item of itemsForClaimFamily(evidence, claimFamily, required)) {
    for (const clause of splitClauses(item.statement)) {
      for (const p of clausePredicates(clause)) {
        if (!isGenuinePositivePredicate(p, claimFamily, requiredCanon, strict)) continue;
        const objectCanon = new Set(p.objectTokens.map(canonicalToken));
        if (!requiredCanon.every((t) => objectCanon.has(t))) continue;
        if (claimFamily !== null) {
          if (!predicateCarriesFamily(p, claimFamily, strict)) continue;
        } else if ([p.verb, ...p.objectSpan].some((t) => QUALIFICATION_CATEGORY_TOKENS.has(t))) {
          continue;
        }
        return item;
      }
    }
  }
  return null;
}

/** Find the clause text containing a genuine positive predicate for the
 *  required subject and claim family. Returns the clause or null. */
function findGenuinePositiveClause(
  evidence: CandidateEvidence,
  required: string[],
  claimFamily: AttributeFamily | null,
  strict = false,
): string | null {
  const requiredCanon = required.map(canonicalToken);
  if (requiredCanon.length === 0) return null;
  for (const item of itemsForClaimFamily(evidence, claimFamily, required)) {
    for (const clause of splitClauses(item.statement)) {
      for (const p of clausePredicates(clause)) {
        if (!isGenuinePositivePredicate(p, claimFamily, requiredCanon, strict)) continue;
        const objectCanon = new Set(p.objectTokens.map(canonicalToken));
        if (!requiredCanon.every((t) => objectCanon.has(t))) continue;
        if (claimFamily !== null) {
          if (!predicateCarriesFamily(p, claimFamily, strict)) continue;
        } else if ([p.verb, ...p.objectSpan].some((t) => QUALIFICATION_CATEGORY_TOKENS.has(t))) {
          continue;
        }
        return clause;
      }
    }
  }
  return null;
}

/** True when a genuine positive and a contradicting negation for the same
 *  subject+family appear in the SAME clause (sentence). Uses strict mode so
 *  experience-relation verbs don't create a false positive. */
function isSameStatementContradiction(
  evidence: CandidateEvidence,
  required: string[],
  claimFamily: AttributeFamily | null,
  contradicting: NegationStatement[],
): boolean {
  const positiveClause = findGenuinePositiveClause(evidence, required, claimFamily, true);
  if (!positiveClause) return false;
  return contradicting.some((n) => n.clause === positiveClause);
}

/** Find a grounding predicate for a qualification claim. Grounding is
 *  PREDICATE-level: a single predicate must genuinely carry the claim's
 *  attribute family AND govern the complete required subject. This prevents
 *  cross-contamination (e.g. "I use AWS and hold a PMP certification" must not
 *  ground AWS certification via the PMP clause). Returns the item and whether it
 *  used an alias form. */
function findGroundingItem(
  evidence: CandidateEvidence,
  required: string[],
  claimFamily: AttributeFamily | null,
): { item: EvidenceItem; alias: boolean } | null {
  const requiredCanon = required.map(canonicalToken);
  if (requiredCanon.length === 0) return null;
  for (const item of itemsForClaimFamily(evidence, claimFamily, required)) {
    const clauses = splitClauses(item.statement);
    for (const clause of clauses) {
      // A clause grounds only if it does not negate this subject+family.
      if (clauseNegatesSubject(clause, required, claimFamily)) continue;
      // Gates evaluated at the clause level.
      const clauseToks = materialScopeOf(canonicalSet(clause));
      if (clauseAttributesToThirdParty(clause)) continue;
      if ([...clauseToks].some((t) => HEDGE_TOKENS.has(t))) continue;
      if (
        claimFamily === 'education' &&
        [...clauseToks].some((t) => EDUCATION_STUDY_CONTEXT_TERMS.has(t))
      ) {
        continue;
      }
      // Predicate-level: find a genuine positive predicate governing the
      // complete subject and carrying the claim's family.
      const predicates = clausePredicates(clause);
      for (const p of predicates) {
        if (!isGenuinePositivePredicate(p, claimFamily, requiredCanon)) continue;
        const objectCanon = new Set(p.objectTokens.map(canonicalToken));
        if (!requiredCanon.every((t) => objectCanon.has(t))) continue;
        if (!predicateCarriesFamily(p, claimFamily)) continue;
        // Intent/future predicates never ground a held qualification.
        if (p.intent) continue;
        return { item, alias: usesAlias(item.statement, required) };
      }
    }
  }
  return null;
}

/** Does the evidence statement use an alias form of any required subject token? */
function usesAlias(statement: string, required: string[]): boolean {
  const lower = statement.toLowerCase();
  return required.some((t) => {
    for (const [alt, canon] of Object.entries(ALIAS_MAP)) {
      if (canon === t && alt !== t && lower.includes(alt)) return true;
    }
    return false;
  });
}

/** Does a clause negate a specific subject for a specific attribute family? */
function clauseNegatesSubject(
  clause: string,
  subjectTokensArr: string[],
  claimFamily: AttributeFamily | null,
): boolean {
  const predicates = clausePredicates(clause);
  const subjectCanon = subjectTokensArr.map(canonicalToken);
  const governs = (p: Predicate) =>
    subjectCanon.length > 0 && subjectCanon.every((t) => p.objectSpan.has(t));
  const carries = (p: Predicate): boolean => predicateCarriesFamily(p, claimFamily);
  if (predicates.some((p) => p.negated && governs(p) && carries(p))) return true;
  if (predicates.some((p) => !p.negated && governs(p) && carries(p))) return false;
  if (predicates.some((p) => governs(p))) return false;
  return regionHasNegation(tokenize(clause));
}

// =============================================================================
// Claim assessment
// =============================================================================

/**
 * Find a positive predicate that establishes a specific skill LEVEL for the
 * complete required subject. Grounding is PREDICATE-level and subject-specific:
 * a single predicate must govern the complete required subject AND carry the
 * level token in its governed span. This prevents a level attached to an
 * unrelated subject (e.g. "advanced Python") or a level merely co-occurring
 * with the subject in the same field from manufacturing a level qualification.
 */
function findLeveledGrounding(
  evidence: CandidateEvidence,
  requiredCanon: string[],
  levels: string[],
): { item: EvidenceItem; alias: boolean } | null {
  if (requiredCanon.length === 0) return null;
  for (const item of itemsForClaimFamily(evidence, null)) {
    const clauses = splitClauses(item.statement);
    for (const clause of clauses) {
      const clauseToks = materialScopeOf(canonicalSet(clause));
      if (clauseAttributesToThirdParty(clause)) continue;
      if ([...clauseToks].some((t) => HEDGE_TOKENS.has(t))) continue;
      const predicates = clausePredicates(clause);
      for (const p of predicates) {
        if (p.negated || p.intent || p.reported) continue;
        if (isAttitudePredicate(p)) continue;
        const objCanon = new Set(p.objectTokens.map(canonicalToken));
        if (!requiredCanon.every((t) => objCanon.has(t))) continue;
        if (!predicateCarriesLevel(p, levels)) continue;
        return { item, alias: usesAlias(item.statement, requiredCanon) };
      }
    }
  }
  return null;
}

/**
 * Assess a skill requirement that carries a LEVEL context (beginner/
 * intermediate/advanced/expert) against the evidence.
 *
 * Semantic rule: a negated predicate that governs the complete required
 * subject AND carries the EXACT required level is an explicit denial of that
 * level and yields CONTRADICTED (absent conflicting positive evidence). A
 * positive predicate that governs the subject and carries the level yields
 * SUPPORTED. A positive for a DIFFERENT level or a DIFFERENT subject yields
 * UNVERIFIED. Bare-skill use evidence alone never satisfies a leveled
 * requirement.
 */
function assessSkillLevelClaim(
  claim: string,
  levels: string[],
  evidence: CandidateEvidence,
  required: string[],
): ClaimAssessment {
  const requiredCanon = required.map(canonicalToken);
  if (requiredCanon.length === 0) {
    return unverified('Claim has no groundable subject tokens.');
  }
  // Explicit denial of the exact level, scoped to the complete subject.
  const contradicting = evidence.negations.filter((n) => {
    const scope = new Set(n.scopeTokens.map((t) => canonicalToken(t)));
    return (
      levels.some((l) => scope.has(l)) &&
      requiredCanon.every((t) => scope.has(t))
    );
  });
  if (contradicting.length > 0) {
    if (findLeveledGrounding(evidence, requiredCanon, levels)) {
      return unverified(
        `Conflicting evidence for \"${claim}\": both a level-positive and a level-denial are present.`,
      );
    }
    return contradicted(
      `Your profile explicitly denies \"${claim}\" at the required level; this claim is contradicted.`,
    );
  }
  const ground = findLeveledGrounding(evidence, requiredCanon, levels);
  if (ground) {
    return supported(
          `Grounded in a single statement from \"${ground.item.field}\" (${ground.item.origin}).`,
        );
  }
  return unverified(`No candidate evidence establishes \"${claim}\" at the required level.`);
}

/** Assess a SINGLE qualification component against structured evidence.
 *  `contextLevel` carries a requirement's proficiency-level context so a
 *  skill requirement can be assessed as a proficiency claim on the skill
 *  subject rather than a bare-skill claim. */
function assessOneQualification(
  claim: string,
  category: QualificationCategory,
  evidence: CandidateEvidence,
  contextLevel?: string,
): ClaimAssessment {
  // For education claims the subject IS the attribute ("master degree"), so
  // subjectTokens may be empty — fall back to all non-filler claim tokens.
  let required = subjectTokens(claim);
  if (required.length === 0) {
    required = [...canonicalSet(claim)].filter(
      (t) => !FILLER_TOKENS.has(t) && t.length > 1,
    );
  }
  if (required.length === 0) {
    return unverified('Claim has no groundable subject tokens.');
  }
  const claimFamily = claimAttributeFamily(claim);

  // ---- Certification: explicit denial of possession -> CONTRADICTED ----
  if (category === 'certification') {
    const contradicting = evidence.negations.filter(
      (n) =>
        negationContradictsClaim(n, required, claimFamily) &&
        n.negatesPossession,
    );
    if (contradicting.length > 0) {
      if (hasGenuinePositive(evidence, required, claimFamily, true)) {
        if (isSameStatementContradiction(evidence, required, claimFamily, contradicting)) {
          return contradicted(
            `Your profile contains contradictory statements about "${claim}".`,
          );
        }
        return unverified(
          `Conflicting evidence for "${claim}": both possession and denial are present.`,
        );
      }
      return contradicted(
        `Your profile explicitly denies "${claim}"; this claim is contradicted.`,
      );
    }
    // Grounding requires an explicit possession relationship.
    const ground = findGroundingItem(evidence, required, claimFamily);
    if (ground) {
      return supported(
            `Grounded in a single statement from "${ground.item.field}" (${ground.item.origin}).`,
          );
    }
    return unverified(`No candidate evidence establishes "${claim}".`);
  }

  // ---- Experience (and proficiency): explicit denial -> CONTRADICTED ----
  if (category === 'experience') {
    // A claim routed to the experience category but carrying no explicit
    // attribute token (e.g. the bare "AWS" component of a compound
    // "AWS and Python experience", assessed under the shared experience
    // attribute) is an EXPERIENCE-family claim, not a bare-skill claim.
    const experienceFamily: AttributeFamily = claimFamily ?? 'experience';
    const contradicting = evidence.negations.filter((n) =>
      negationContradictsClaim(n, required, experienceFamily),
    );
    if (contradicting.length > 0) {
      if (hasGenuinePositive(evidence, required, experienceFamily, true)) {
        // Same-statement self-contradiction is a direct contradiction, not
        // merely conflicting evidence from different statements.
        if (isSameStatementContradiction(evidence, required, experienceFamily, contradicting)) {
          return contradicted(
            `Your profile contains contradictory statements about "${claim}".`,
          );
        }
        return unverified(
          `Conflicting evidence for "${claim}": both a positive and a negative statement are present.`,
        );
      }
      // Cert-vs-experience category compatibility: a genuine certification
      // positive for the same subject in the SAME evidence item (field) implies
      // experience, so an explicit experience denial contradicts the
      // cert-implied experience. Only applies within the same field — a cert
      // positive in a different field does not upgrade the denial.
      const certItem = findGenuinePositiveItem(evidence, required, 'certification', true);
      if (certItem && contradicting.some((n) => n.statement === certItem.statement)) {
        return contradicted(
          `Your profile holds a certification for "${claim}", which implies experience, but explicitly denies it; this claim is contradicted.`,
        );
      }
      // Lone negation (no establishing positive for experience family):
      // the profile explicitly denies the claim -> CONTRADICTED. A denial is
      // self-sufficient: it contradicts the claim without requiring a prior
      // positive to refute.
      return contradicted(
        `Your profile explicitly denies "${claim}"; this claim is contradicted.`,
      );
    }
    const ground = findGroundingItem(evidence, required, experienceFamily);
    if (ground) {
      return supported(
            `Grounded in a single statement from "${ground.item.field}" (${ground.item.origin}).`,
          );
    }
    return unverified(`No candidate evidence establishes "${claim}".`);
  }

  // ---- Education ----
  if (category === 'education') {
    const contradicting = evidence.negations.filter((n) =>
      negationContradictsClaim(n, required, claimFamily),
    );
    if (contradicting.length > 0) {
      if (hasGenuinePositive(evidence, required, claimFamily, true)) {
        if (isSameStatementContradiction(evidence, required, claimFamily, contradicting)) {
          return contradicted(
            `Your profile contains contradictory statements about "${claim}".`,
          );
        }
        return unverified(
          `Conflicting evidence for "${claim}": both a positive and a negative statement are present.`,
        );
      }
      // Lone negation (no establishing positive): the profile explicitly
      // denies the claim -> CONTRADICTED. A denial is self-sufficient.
      return contradicted(
        `Your profile explicitly denies "${claim}"; this claim is contradicted.`,
      );
    }
    const ground = findGroundingItem(evidence, required, claimFamily);
    if (ground) {
      return supported(
            `Grounded in a single statement from "${ground.item.field}" (${ground.item.origin}).`,
          );
    }
    return unverified(`No candidate evidence establishes "${claim}".`);
  }

  // ---- Skill: bare-skill claim, proficiency-level claim, or leveled claim ----
  if (category === 'skill') {
    const ctxSet = contextLevel ? canonicalSet(contextLevel) : new Set<string>();
    const hasProficiencyCtx = [...ctxSet].some((t) => PROFICIENCY_TERMS.has(t));
    const levels = [...ctxSet].filter((t) => SKILL_LEVEL_TERMS.has(t));
    // A leveled context (beginner/intermediate/advanced/expert) routes to a
    // subject-specific level assessment. Proficiency-family context keeps the
    // existing proficiency path; an empty context is a bare-skill claim.
    if (levels.length > 0 && !hasProficiencyCtx) {
      return assessSkillLevelClaim(claim, levels, evidence, required);
    }
    // A proficiency-level context ("proficient") makes this a PROFICIENCY claim
    // on the skill subject; without one it is a bare-skill claim. A bare-skill
    // claim is grounded by use/knowledge; a proficiency claim requires the
    // evidence to actually express proficiency in the skill.
    const effFamily: AttributeFamily | null = hasProficiencyCtx
      ? 'proficiency'
      : null;
    const contradicting = evidence.negations.filter((n) =>
      negationContradictsClaim(n, required, effFamily),
    );
    if (contradicting.length > 0) {
      if (hasGenuinePositive(evidence, required, effFamily, true)) {
        if (isSameStatementContradiction(evidence, required, effFamily, contradicting)) {
          return contradicted(
            `Your profile contains contradictory statements about "${claim}".`,
          );
        }
        return unverified(
          `Conflicting evidence for "${claim}": both a positive and a negative statement are present.`,
        );
      }
      // Lone negation (no establishing positive for THIS family):
      // the profile explicitly denies the claim -> CONTRADICTED. A denial
      // is self-sufficient.
      return contradicted(
        `Your profile explicitly denies "${claim}"; this claim is contradicted.`,
      );
    }
    const ground = findGroundingItem(evidence, required, effFamily);
    if (ground) {
      return supported(
            `Grounded in a single statement from "${ground.item.field}" (${ground.item.origin}).`,
          );
    }
    return unverified(`No candidate evidence establishes "${claim}".`);
  }

  return unverified(`Category "${category}" is not assessable as a qualification claim.`);
}

/** Split a compound claim on connectives. */
function splitCompound(claim: string): string[] {
  return claim
    .split(/\s+(?:and|but|yet|also|plus|,)\s+/i)
    .map((c) => c.trim())
    .filter(Boolean);
}

/**
 * Apply a requirement's context (years / level) verification to a component's
 * assessment. Context is verified PER COMPONENT against that component's own
 * subject tokens: unrelated components are not required to appear in the same
 * evidence statement, and one component's context cannot satisfy another.
 * A supported/equivalent component whose context cannot be verified is
 * conservatively downgraded to UNVERIFIED; a contradicted component is left
 * intact (an explicit denial outranks a missing context).
 */
function applyContextVerification(
  result: ClaimAssessment,
  componentText: string,
  category: QualificationCategory,
  evidence: CandidateEvidence,
  contextLevel?: string,
): ClaimAssessment {
  if (!contextLevel) return result;
  if (result.assessment !== 'supported' && result.assessment !== 'equivalent') {
    return result;
  }
  if (category === 'responsibility' || category === 'constraint') return result;
  if (!verifyRequirementContext(contextLevel, evidence, componentText)) {
    return unverified(
      `The qualification "${componentText}" is present, but the required context (${contextLevel}) could not be verified against your profile.`,
    );
  }
  return result;
}

/** Assess a qualification/skill claim, decomposing compound claims. */
export function assessQualificationClaim(
  claim: string,
  category: QualificationCategory,
  evidence: CandidateEvidence,
  contextLevel?: string,
): ClaimAssessment {
  const components = splitCompound(claim);
  if (components.length <= 1) {
    const result = assessOneQualification(claim, category, evidence, contextLevel);
    return applyContextVerification(result, claim, category, evidence, contextLevel);
  }
  // Each component retains the requirement's context and is assessed
  // independently against its own subject; context verification is per
  // component so one component's context cannot satisfy another.
  const claimCategory = requirementCategory(claim);
  const results = components.map((c) => {
    const cat = requirementCategory(c);
    // A compound qualification claim shares its attribute across conjuncts:
    // "AWS and Python experience" decomposes to ["AWS", "Python experience"],
    // where the bare "AWS" component must be assessed under the claim's
    // experience category (the "experience" applies to both), not as a bare
    // skill. A component that already carries its own attribute is left as-is.
    const effectiveCat =
      cat === 'skill' && claimCategory !== 'skill' ? claimCategory : cat;
    const result = assessOneQualification(c, effectiveCat, evidence, contextLevel);
    return applyContextVerification(result, c, effectiveCat, evidence, contextLevel);
  });
  if (results.some((r) => r.assessment === 'contradicted')) {
    return contradicted(
      `A material component of the compound claim is contradicted by your profile: ${claim}.`,
    );
  }
  if (results.every((r) => r.assessment === 'supported' || r.assessment === 'equivalent')) {
    return supported(
      `All material components of the compound claim are grounded in single statements: ${claim}.`,
    );
  }
  return unverified(
    `Compound claim not fully verified — a material component is missing: ${claim}.`,
  );
}

/** Assess a general/compound (e.g. bare skill) claim. */
export function assessGeneralClaim(claim: string, evidence: CandidateEvidence): ClaimAssessment {
  const claimTokens = canonicalSet(claim);
  if (claimTokens.size === 0) return unverified('Claim has no groundable tokens.');

  const components = splitCompound(claim);
  const parts = components.length > 1 ? components : [claim];

  const negatives: string[] = [];
  const positives: string[] = [];
  for (const part of parts) {
    const negated = /\b(not|without|never|no)\b/i.test(part);
    const cleaned = part
      .replace(/\b(not|without|never|no)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (negated) negatives.push(cleaned);
    else positives.push(part);
  }

  const items = itemsForClaimFamily(evidence, null);

  const unverifiedComponents: string[] = [];
  const contradictedComponents: string[] = [];
  const supportedComponents: string[] = [];
  let anyAlias = false;

  for (const comp of positives) {
    const toks = subjectTokens(comp);
    if (toks.length === 0) {
      unverifiedComponents.push(comp);
      continue;
    }
    // Negation scoped to this subject (pure skill negation, family=null).
    const negated = evidence.negations.some((n) =>
      negationContradictsClaim(n, toks, null),
    );
    if (negated) {
      // Conflict check: a genuine positive for the same bare skill?
      const hasPos = hasGenuinePositive(evidence, toks, null);
      if (hasPos) {
        // Positive + negative on the same skill -> conflicting evidence.
        unverifiedComponents.push(comp);
      } else {
        // Lone negation: the profile explicitly denies the claim -> CONTRADICTED.
        // A denial is self-sufficient: it contradicts the claim without
        // requiring a prior positive to refute.
        contradictedComponents.push(comp);
      }
      continue;
    }
    let groundedItem: EvidenceItem | null = null;
    for (const item of items) {
      const clauses = splitClauses(item.statement);
      if (
        clauses.some((c) =>
          clauseEstablishesSubject(
            { text: c, tokens: canonicalSet(c) },
            toks,
          ),
        )
      ) {
        groundedItem = item;
        break;
      }
    }
    if (groundedItem) {
      if (usesAlias(groundedItem.statement, toks)) anyAlias = true;
      supportedComponents.push(comp);
    } else {
      unverifiedComponents.push(comp);
    }
  }

  if (contradictedComponents.length > 0) {
    return contradicted(
      `A material component of the compound claim is contradicted by your profile: ${contradictedComponents.join(', ')}.`,
    );
  }
  if (unverifiedComponents.length > 0) {
    return unverified(
      `Compound claim is not fully verified: material component(s) not grounded in a single clause [${unverifiedComponents.join(', ')}].`,
    );
  }
  if (negatives.length && supportedComponents.length === 0) {
    return unverified('Claim asserts only absences; no positive grounding to verify.');
  }
  const basis = `All material components grounded in single clauses: [${[...supportedComponents, ...negatives].join(', ')}].`;
  return supported(basis);
}

/** Does a single clause positively establish a bare-skill subject (no
 *  negation of the subject, all subject tokens present, no qualification
 *  attribute token that would make it a qualification claim)? */
function clauseEstablishesSubject(
  clause: ClauseRecord,
  subjectTokensArr: string[],
): boolean {
  if (clauseNegatesSubject(clause.text, subjectTokensArr, null)) return false;
  const subjectCanon = subjectTokensArr.map(canonicalToken);
  if (subjectCanon.length === 0) return false;
  const predicates = clausePredicates(clause.text);
  if (predicates.length > 0) {
    // Predicate-level isolation: a qualification attribute in a DIFFERENT
    // predicate/conjunct must not block bare-skill grounding ("I do not hold
    // AWS certification and know AWS" still grounds the "AWS" skill via the
    // "know AWS" predicate). A predicate grounds the bare-skill subject only
    // when it is a genuine positive governing the complete subject and its own
    // span carries no qualification attribute.
    for (const p of predicates) {
      if (p.negated || p.intent || p.reported) continue;
      if (isAttitudePredicate(p)) continue;
      if ([p.verb, ...p.objectSpan].some((t) => QUALIFICATION_CATEGORY_TOKENS.has(t))) {
        continue;
      }
      if (!subjectCanon.every((t) => p.objectSpan.has(t))) continue;
      return true;
    }
    return false;
  }
  // No carrying predicate: bare clause-level establishment (e.g. a skill
  // listing). The clause must not carry a qualification attribute.
  if (setHasAnyQualification(clause.tokens)) return false;
  return subjectCanon.every((t) => clause.tokens.has(t));
}

interface ClauseRecord {
  text: string;
  tokens: Set<string>;
}

/** Dispatch a claim to the appropriate assessor based on its category. */
export function assessClaim(claim: string, evidence: CandidateEvidence): ClaimAssessment {
  const category = requirementCategory(claim);
  if (category === 'certification' || category === 'experience' || category === 'education') {
    return assessQualificationClaim(claim, category, evidence);
  }
  return assessGeneralClaim(claim, evidence);
}

// =============================================================================
// Requirement assessment
// =============================================================================

export interface ExtractedRequirement {
  kind: 'mandatory' | 'preferred' | 'qualification' | 'responsibility' | 'constraint';
  category?: QualificationCategory;
  /** The isolated qualification/skill being required (not the whole sentence). */
  text: string;
  /** Exact source quotation for auditability. */
  quote: string;
  /** Relevant context such as years of experience or proficiency level. */
  context?: string;
  /** Central AI importance weight (1–5); legacy deterministic extraction defaults to 3. */
  importance?: number;
  ambiguous?: boolean;
}

/** Conjunction tokens that start a new conjunct within a predicate's object
 *  span. A duration ("5 years") attaches only to the noun phrase in its own
 *  conjunct, not to a subject introduced by a later conjunction. */
const OBJECT_CONJUNCTION_TOKENS = new Set(['and', 'or', 'but', 'yet', 'plus', 'also']);

/** Tokens that denote a years unit following a numeric duration. */
const YEARS_UNIT_TOKENS = new Set(['year', 'years', 'yr', 'yrs']);

/**
 * Does a predicate's object span carry a years duration that is associated
 * with the required subject? The duration and the complete subject must lie in
 * the SAME conjunct segment of a SINGLE predicate's object span. A duration in
 * a different conjunct (e.g. "5 years of Python experience and AWS
 * experience") is associated with the first conjunct's subject, not the later
 * one, so it must not satisfy a years requirement for the later subject.
 */
function predicateObjectCarriesYearsForSubject(
  objectTokens: string[],
  years: string,
  requiredCanon: string[],
): boolean {
  // Split the object span into conjunct segments on conjunctions.
  const segments: string[][] = [[]];
  for (const t of objectTokens) {
    if (OBJECT_CONJUNCTION_TOKENS.has(t)) {
      segments.push([]);
    } else {
      segments[segments.length - 1].push(t);
    }
  }
  const yearsCanon = canonicalToken(years);
  return segments.some((seg) => {
    // The segment must carry the duration: a token equal to the years number
    // immediately followed by a years-unit token.
    let hasYears = false;
    for (let i = 0; i < seg.length; i++) {
      if (seg[i] === yearsCanon && YEARS_UNIT_TOKENS.has(seg[i + 1] ?? '')) {
        hasYears = true;
        break;
      }
    }
    if (!hasYears) return false;
    // The complete required subject must be in this same segment.
    return requiredCanon.every((t) => seg.includes(t));
  });
}

/** Does any evidence predicate govern the complete qualification subject AND
 *  carry the required years duration in the same conjunct segment?
 *  Predicate-level and subject-specific: the years must be associated with the
 *  subject by a single predicate, not merely co-occur with the subject
 *  somewhere in the same statement. */
function evidenceHasYearsForSubject(
  evidence: CandidateEvidence,
  years: string,
  subjectTokensArr: string[],
): boolean {
  const requiredCanon = subjectTokensArr.map(canonicalToken);
  if (requiredCanon.length === 0) return false;
  return itemsForClaimFamily(evidence, null).some((item) =>
    splitClauses(item.statement).some((clause) =>
      clausePredicates(clause).some((p) => {
        if (p.negated || p.intent || p.reported) return false;
        if (isAttitudePredicate(p)) return false;
        // The predicate must govern the complete required subject.
        if (!requiredCanon.every((t) => p.objectSpan.has(t))) return false;
        // The years duration must be in the same conjunct segment as the subject.
        return predicateObjectCarriesYearsForSubject(
          p.objectTokens.map(canonicalToken),
          years,
          requiredCanon,
        );
      }),
    ),
  );
}

/** Does any evidence statement contain the given level AND the qualification subject?
 *  Predicate-level and subject-specific: the level must be carried by a single
 *  predicate that governs the complete subject, not merely co-occur with the
 *  subject somewhere in the same field. */
function evidenceHasLevelForSubject(
  evidence: CandidateEvidence,
  level: string,
  subjectTokensArr: string[],
): boolean {
  const levelCanon = canonicalToken(level);
  const requiredCanon = subjectTokensArr.map(canonicalToken);
  if (requiredCanon.length === 0) return false;
  return itemsForClaimFamily(evidence, null).some((item) =>
    splitClauses(item.statement).some((clause) =>
      clausePredicates(clause).some((p) => {
        if (p.negated || p.intent || p.reported) return false;
        if (isAttitudePredicate(p)) return false;
        const objCanon = new Set(p.objectTokens.map(canonicalToken));
        if (!requiredCanon.every((t) => objCanon.has(t))) return false;
        return objCanon.has(levelCanon) || canonicalToken(p.verb) === levelCanon;
      }),
    ),
  );
}

/**
 * Conservatively verify a requirement's context (years / proficiency level)
 * against the candidate evidence. Each context part must be evidenced together
 * with the qualification subject in the same statement. Unknown context parts
 * cannot be verified and return false (conservative).
 */
function verifyRequirementContext(
  context: string,
  evidence: CandidateEvidence,
  qualificationText: string,
): boolean {
  const parts = context.split(';').map((s) => s.trim()).filter(Boolean);
  const subjectTokensArr = subjectTokens(qualificationText);
  for (const part of parts) {
    const years = part.match(/^(\d+)\s*(years?|yrs?)$/i);
    if (years) {
      if (!evidenceHasYearsForSubject(evidence, years[1], subjectTokensArr)) return false;
      continue;
    }
    const level = part.toLowerCase();
    if (LEVEL_CONTEXT_TOKENS.has(level)) {
      if (!evidenceHasLevelForSubject(evidence, level, subjectTokensArr)) return false;
      continue;
    }
    // Context we cannot interpret cannot be verified — be conservative.
    return false;
  }
  return true;
}

/** Assess a single extracted requirement against the candidate evidence. */
export function assessRequirement(
  requirement: ExtractedRequirement,
  evidence: CandidateEvidence,
): ClaimAssessment {
  if (requirement.category === 'responsibility') {
    return unverified('This is a role responsibility, not a candidate qualification to verify.');
  }
  if (requirement.ambiguous && requirement.kind === 'mandatory') {
    return unverified(
      'Ambiguous wording (mixed mandatory and preferred signals); treated as unverified, not as a clean mandatory.',
    );
  }
  if (requirement.category === 'constraint') {
    return assessGeneralClaim(requirement.text, evidence);
  }
  const category = requirement.category ?? requirementCategory(requirement.text);
  // Context (years / level) verification is applied per component inside
  // assessQualificationClaim, so a compound requirement verifies each
  // component against its own subject rather than requiring all components in
  // one evidence statement.
  return assessQualificationClaim(requirement.text, category, evidence, requirement.context);
}

// =============================================================================
// Evidence schema + evidence-sufficiency guard (provenance for the AI match flow)
// =============================================================================

const requirementSchema = z.object({
  kind: z.enum(['mandatory', 'preferred', 'qualification', 'responsibility', 'constraint']),
  category: z
    .enum(['certification', 'experience', 'education', 'skill', 'responsibility', 'constraint'])
    .optional(),
  text: z.string(),
  quote: z.string(),
  context: z.string().optional(),
  ambiguous: z.boolean().optional(),
});

export const matchEvidenceSchema = z.object({
  requirements: z.array(requirementSchema),
  scoreCap: z.number().min(0).max(100),
  reasons: z.array(z.string()),
  unverifiedMandatory: z.array(z.string()),
  unverifiedPreferred: z.array(z.string()).optional(),
  contradictedMandatory: z.array(z.string()),
  contradictedClaims: z.array(z.string()),
  unverifiedClaims: z.array(z.string()),
  unsupportedClaims: z.array(z.string()).optional(),
  candidateEvidence: z.unknown().optional(),
});

export interface MatchAnalysis {
  score: number;
  strengths: string[];
  gaps: string[];
  eligibility_concerns: string[];
  opportunities: string[];
  explanation: string;
}

// Score caps: the score and displayed evidence state must never contradict.
export const MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP = 15;
export const MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP = 40;
export const MATCH_UNSUPPORTED_CLAIM_SCORE_CAP = 50;
export const MATCH_AMBIGUOUS_MANDATORY_CAP = 30;
export const MATCH_INSUFFICIENT_EVIDENCE_SCORE_CAP = 20;
export const MATCH_LOW_SIGNAL_SCORE_CAP = 30;

function computeScoreCap(input: {
  contradictedMandatory: string[];
  unverifiedMandatory: string[];
  contradictedClaims: string[];
  unsupportedClaims: string[];
  ambiguousMandatory: string[];
  insufficient: boolean;
  lowSignal: boolean;
}): { cap: number; reasons: string[] } {
  const reasons: string[] = [];
  let cap = 100;
  if (input.contradictedMandatory.length) {
    cap = Math.min(cap, MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP);
    reasons.push('The score is capped because a mandatory requirement is contradicted by your profile.');
  }
  if (input.ambiguousMandatory.length) {
    cap = Math.min(cap, MATCH_AMBIGUOUS_MANDATORY_CAP);
    reasons.push('The score is capped because a mandatory requirement has ambiguous wording and could not be cleanly verified.');
  }
  if (input.unverifiedMandatory.length) {
    cap = Math.min(cap, MATCH_MISSING_REQUIREMENT_EVIDENCE_CAP);
    reasons.push('The score is capped because mandatory requirements could not be confirmed against your profile.');
  }
  if (input.contradictedClaims.length) {
    cap = Math.min(cap, MATCH_CONTRADICTED_EVIDENCE_SCORE_CAP);
    reasons.push('The score is capped because a claimed strength is contradicted by your profile.');
  }
  if (input.unsupportedClaims.length) {
    cap = Math.min(cap, MATCH_UNSUPPORTED_CLAIM_SCORE_CAP);
    reasons.push('The score is capped because a claimed strength is unsupported by your profile.');
  }
  if (input.insufficient || input.lowSignal) {
    cap = Math.min(
      cap,
      input.insufficient ? MATCH_INSUFFICIENT_EVIDENCE_SCORE_CAP : MATCH_LOW_SIGNAL_SCORE_CAP,
    );
    reasons.push('The score is capped because the evidence is insufficient or low-signal to assess this listing reliably.');
  }
  return { cap, reasons };
}

/** Regexes detecting mandatory / preferred requirement signals in a sentence. */
const MANDATORY_SIGNAL_RE =
  /(?<![\p{L}\p{N}])(?:must have|must be|is required|are required|is mandatory|are mandatory|required|requires|requirement|need to|needs to|need|essential|mandatory|must|krav|krävs|kräver|obligatorisk|obligatoriskt|nödvändig|nödvändigt|måste)(?![\p{L}\p{N}])/iu;
const PREFERRED_SIGNAL_RE =
  /(?<![\p{L}\p{N}])(?:is preferred|are preferred|preferred|prefer|nice to have|should|is a plus|are a plus|a plus|plus|beneficial|desirable|helpful|advantage|meriterande|önskvärt|önskvärd|önskvärda|en fördel|fördel)(?![\p{L}\p{N}])/iu;

/**
 * Phrases removed from a sentence to isolate the qualification, regardless of
 * the detected kind. Longer phrases are removed first so partial matches do not
 * leave stray signal words in the extracted text.
 */
const SIGNAL_PHRASES = [
  'must have', 'must be', 'is required', 'are required', 'is mandatory', 'are mandatory',
  'not a requirement', 'not required', 'not mandatory',
  'is preferred', 'are preferred', 'nice to have', 'is a plus', 'are a plus',
  'required', 'requires', 'requirement', 'need to', 'needs to', 'need',
  'essential', 'mandatory', 'must',
  'preferred', 'prefer', 'should', 'a plus', 'plus',
  'beneficial', 'desirable', 'helpful', 'advantage',
  // Swedish requirement and preference cues. Longer phrases are removed first.
  'är inte ett krav', 'är inget krav', 'är ej ett krav', 'inte ett krav',
  'inget krav', 'ej ett krav', 'är ett krav', 'ett krav', 'krav på',
  'är meriterande', 'är önskvärt', 'är önskvärd', 'är en fördel',
  'meriterande', 'önskvärt', 'önskvärd', 'önskvärda', 'en fördel', 'fördel',
  'krävs', 'kräver', 'obligatoriskt', 'obligatorisk', 'nödvändigt', 'nödvändig',
  'måste', 'krav',
].sort((a, b) => b.length - a.length);

/** Leading context/filler removed after signal phrases are stripped. */
const LEADING_FILLER_RE = /^\s*(at least|minimum|no prior|no|not|without|never|a|an|the|of|in|with)\s+/i;

/**
 * Proficiency-level context words. These denote a LEVEL of qualification
 * (like years of experience) and are separated from the qualification text
 * into `context`, so the assessed qualification is the skill/attribute itself
 * ("AWS experience", "SQL") rather than the level-qualified phrase.
 *
 * NOTE: "expert" is included as a level word; the category attribute
 * ("experience") is preserved in the text when present, so removing "expert"
 * does not change the requirement's category.
 */
const LEVEL_CONTEXT_TOKENS = new Set([
  'beginner', 'intermediate', 'advanced', 'expert', 'proficient', 'proficiency',
]);

/**
 * Context phrases removed from the qualification text after signal removal:
 * numeric years ("5 years", "3 yrs") and proficiency-level words. These are
 * retained in `context` (via extractRequirementContext) rather than discarded.
 */
const CONTEXT_PHRASE_RE =
  /(?<![\p{L}\p{N}])\d+\s*(?:years?|yrs?|år)(?![\p{L}\p{N}])|\b(beginner|intermediate|advanced|expert|proficient|proficiency)\b/giu;

/**
 * Verb-like tokens that indicate the extraction did not cleanly isolate a
 * qualification (used to flag ambiguous requirements rather than invent one).
 */
const LEFTOVER_VERB_MARKERS = new Set([
  'will', 'be', 'do', 'does', 'did', 'have', 'has', 'had', 'sign', 'work', 'works',
  'worked', 'able', 'can', 'could', 'would', 'should', 'may', 'might', 'must', 'need',
  'needs', 'require', 'requires', 'required',
]);

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Extract years-of-experience / proficiency-level context from a sentence. */
function extractRequirementContext(sentence: string): string {
  const parts: string[] = [];
  const years = sentence.match(/(?<![\p{L}\p{N}])(\d+)\s*(years?|yrs?|år)(?![\p{L}\p{N}])/iu);
  if (years) parts.push(`${years[1]} ${years[2].toLowerCase()}`);
  const level = sentence.match(
    /\b(beginner|intermediate|advanced|expert|proficient|proficiency)\b/i,
  );
  if (level) parts.push(level[1].toLowerCase());
  return parts.join('; ');
}

/** Isolate the qualification phrase from a requirement sentence.
 *  Removes signal phrases, then strips numeric-years and proficiency-level
 *  context (retained separately in `context`), then cleans leading filler. */
function isolateQualification(sentence: string): string {
  let text = sentence;
  for (const phrase of SIGNAL_PHRASES) {
    const phrasePattern = new RegExp(
      '(?<![\\p{L}\\p{N}])' + escapeRegex(phrase) + '(?![\\p{L}\\p{N}])',
      'giu',
    );
    text = text.replace(phrasePattern, ' ');
  }
  text = text.replace(CONTEXT_PHRASE_RE, ' ');
  text = text.replace(/^[\s:：\-–—]+/, '').replace(/\s+/g, ' ').trim();
  // Strip leading filler repeatedly: removing context/signal words can expose a
  // new leading filler word (e.g. "of" after "3 years" is removed).
  let prev: string;
  do {
    prev = text;
    text = text.replace(LEADING_FILLER_RE, ' ').replace(/\s+/g, ' ').trim();
  } while (text !== prev);
  text = text.replace(/[\s.,;:]+$/g, '').trim();
  return text;
}

/**
 * Deterministic requirement extraction (heuristic, conservative).
 *
 * Separates the requirement's actual qualification/skill from its
 * mandatory/preferred classification, relevant context (years of experience,
 * proficiency level), and the exact source quotation. Negated requirements
 * ("No prior X required") are not treated as mandatory. Sentences whose
 * qualification cannot be cleanly isolated are marked ambiguous rather than
 * invented.
 */
/**
 * Section headings that introduce candidate qualifications without explicitly
 * labelling every line as mandatory or preferred. These are deliberately
 * classified as preferred: a heading alone is not enough evidence to assert a
 * hard requirement.
 */
const QUALIFICATION_SECTION_HEADINGS = new Set([
  'kvalifikationer',
  'kravprofil',
  'vi söker dig som',
  'din profil',
  'what we expect from you',
  'qualifications',
  'your profile',
  'who you are',
  'what you bring',
  "what you'll bring",
  'som person',
  'personliga egenskaper',
  'vem söker vi',
  'din erfarenhet',
  'din bakgrund',
  'dina kvalifikationer',
  'vem är du',
  'formella krav',
]);

/**
 * Swedish and English section markers. The first group introduces a candidate
 * profile; the remaining markers terminate that section so duties, benefits,
 * employer copy and application instructions are never pulled in as candidate
 * qualifications.
 */
const REQUIREMENT_SECTION_MARKER_RE =
  /(^|[\r\n]|[.!?]\s+)(Kvalifikationer|Kravprofil|Vi söker dig som|Din profil|What we expect from you|Qualifications|Requirements|Your profile|Who you are|What you bring|What you'll bring|Som person|Personliga egenskaper|Vem söker vi|Din erfarenhet|Din bakgrund|Dina kvalifikationer|Vem är du|Formella krav|Om tjänsten|Om jobbet|Om rollen|Ditt uppdrag|Din roll|Arbetsuppgifter|Dina arbetsuppgifter|Vi erbjuder|Det här erbjuder|Om arbetsplatsen|Om verksamheten|Om oss|Anställningsvillkor|Anställningsform|Arbetstid|Arbetstiden|Kollektivavtal|Lön|Övrigt|Så ansöker du|Ansökan|Om rekryteringsprocessen|What we offer|We offer|What you'll do|Responsibilities|Your tasks|About the role|About us|Benefits|How to apply|Job description|Your responsibilities)\??\s*:?\s*/giu;

/**
 * Split flattened ATS/imported qualification sections into short list-like
 * statements. The phrase starts are intentionally limited to common
 * qualification and candidate-profile constructions in Swedish and English.
 */
/**
 * Guard against pulling ordinary narrative, schedule, contract and employer
 * information into a candidate profile section. Items must look like a
 * qualification statement or contain a concrete qualification signal.
 */
const HEADING_QUALIFICATION_START_RE =
  /^(?:du\s+(?:är|har|kan)\b|(?:har|är|kan)\s+[\p{L}\p{N}][\p{L}\p{N}-]*\b|behärskar\b|brinner\s+för\b|vill\b|fluency\s+in\b|fluent\s+in\b|good\s+command\s+of\b|basic\s+understanding\s+of\b|experience\s+(?:of|with|in)\b|knowledge\s+of\b|proficiency\s+in\b|ability\s+to\b|familiarity\s+with\b|demonstrating\b|demonstrated\b|desire\s+to\b|willing\s+to\b|result[- ]oriented\b|friendly\s+and\s+outgoing\b|excellent\b|strong\b|god\s+[\p{L}-]+\b|flytande\s+[\p{L}-]+\b|erfarenhet\s+av\b|kunskap\s+om\b|vana\s+av\b|förmåga\s+att\b|b[- ]?körkort\b|körkort\b|legitimerad\b|utbildad\b|utbildade\b|(?:relevant\s+)?utbildning\b|(?:master|kandidat|högskole|universitets|yrkes)?examen\b|[a-c][12]\b)/iu;

const HEADING_QUALIFICATION_CONTENT_RE =
  /(?:erfarenhet|utbildning|utbildad|examen|körkort|license|licen[cs]e|legitimation|behörighet|certifikat|certification|degree|diploma|fluency|fluent|proficiency|proficient|kunskap|kompetens|färdighet|förmåga|samarbetsförmåga|kommunik|språk|language|skills?|digitala verktyg|ansvarstagande|självständig|självständigt|lyhörd|noggrann|stresstålig|initiativrik|strukturerad|serviceinriktad|collaborative|responsible|self[- ]motivated|independent|organis[sz]ed|adaptable|customer[- ]focused)/iu;

const HEADING_NON_QUALIFICATION_START_RE =
  /^(?:hos\s+oss\s+får\s+du|det\s+här\s+får\s+du|vi\s+erbjuder(?:\s+också)?|våra\s+förmåner|förmåner|our\s+benefits|what\s+you(?:'ll|\s+will)\s+get|you(?:'ll|\s+will)\s+get|we\s+provide)\b/iu;

function isHeadingQualificationItem(item: string): boolean {
  if (HEADING_NON_QUALIFICATION_START_RE.test(item)) return false;
  return HEADING_QUALIFICATION_START_RE.test(item) || HEADING_QUALIFICATION_CONTENT_RE.test(item);
}

function splitHeadingSectionItems(section: string): string[] {
  const normalized = section
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:li|p|div|ul|ol|h[1-6]|section)>/giu, '\n')
    .replace(/<(?:li|p|div|ul|ol|h[1-6]|section)\b[^>]*>/giu, '\n')
    .replace(/<[^>]*>/gu, ' ')
    .replace(/[•●▪◦]/gu, '\n')
    .replace(/\s+[–—]\s+/gu, '\n');

  const fragments = normalized.split(/[\r\n;]+|(?<=[.!?])\s+/u);
  const itemStart =
    /\s+(?=(?:hos\s+oss\s+får\s+du\b|det\s+här\s+får\s+du\b|du\s+(?:är|har|kan)\b|har\s+[\p{L}][\p{L}-]*\b|(?<!du )är\s+[\p{L}][\p{L}-]*\b|(?<!du )kan\s+[\p{L}][\p{L}-]*\b|behärskar\b|brinner\s+för\b|(?<!har )erfarenhet\s+av\b|kunskap\s+om\b|vana\s+av\b|förmåga\s+att\b|god\s+[\p{L}-]+\b|flytande\s+[\p{L}-]+\b|fluent\s+in\b|fluency\s+in\b|good\s+command\s+of\b|basic\s+understanding\s+of\b|experience\s+(?:of|with|in)\b|knowledge\s+of\b|proficiency\s+in\b|ability\s+to\b|familiarity\s+with\b|demonstrating\s+[\p{L}]+\b|demonstrated\s+[\p{L}]+\b|desire\s+to\b|willing\s+to\b|result[- ]oriented\b|friendly\s+and\s+outgoing\b|excellent\s+[\p{L}-]+\b|strong\s+[\p{L}-]+\b|bachelor'?s?\s+degree\b|master'?s?\s+degree\b|at\s+least\s+\d+\b))/giu;

  return fragments
    .flatMap((fragment) => fragment.split(itemStart))
    .map((item) => item.replace(/^[\s:：\-–—•●▪◦]+|[\s]+$/gu, '').replace(/\s+/gu, ' ').trim())
    .filter(Boolean)
    .filter(isHeadingQualificationItem);
}

/** Remove introductory grammar while retaining the actual qualification text. */
function isolateHeadingQualification(quote: string): string {
  return quote
    .replace(
      /^(?:du\s+(?:är|har|kan)|(?:har|är|kan|behärskar)|fluency\s+in|fluent\s+in|good\s+command\s+of|basic\s+understanding\s+of|experience\s+(?:with|of|in)|knowledge\s+of|proficiency\s+in|ability\s+to|familiarity\s+with|demonstrating|demonstrated|desire\s+to|willing\s+to)\s+/iu,
      '',
    )
    .replace(/^(?:a|an|the)\s+/iu, '')
    .replace(/^[\s:：\-–—]+|[\s.,;:]+$/gu, '')
    .trim();
}

/**
 * Explicit negative education statements are not candidate requirements:
 * "no education is required" must not become a positive preferred item merely
 * because it appears near a profile section.
 */
const EXPLICIT_NO_EDUCATION_REQUIRED_RE =
  /(?:det\s+)?krävs\s+ingen\s+(?:formell\s+)?utbildning|ingen\s+(?:formell\s+)?utbildning\s+krävs|(?:no|without)\s+(?:formal\s+)?(?:education|degree)\s+(?:is\s+)?(?:required|needed|necessary)/iu;

function extractHeadingSectionRequirements(
  description: string,
  existing: ExtractedRequirement[],
): ExtractedRequirement[] {
  const source = description
    .replace(/<br\s*\/?>/giu, '\n')
    .replace(/<\/(?:li|p|div|ul|ol|h[1-6]|section)>/giu, '\n')
    .replace(/<(?:li|p|div|ul|ol|h[1-6]|section)\b[^>]*>/giu, '\n')
    .replace(/<[^>]*>/gu, ' ');

  const markers = [...source.matchAll(REQUIREMENT_SECTION_MARKER_RE)];
  const existingQuotes = new Set(existing.map((item) => item.quote.toLocaleLowerCase()));
  const extracted: ExtractedRequirement[] = [];

  for (let index = 0; index < markers.length; index += 1) {
    const marker = markers[index];
    const heading = (marker[2] ?? '').toLocaleLowerCase();
    if (!QUALIFICATION_SECTION_HEADINGS.has(heading)) continue;

    const start = (marker.index ?? 0) + marker[0].length;
    const nextMarker = markers[index + 1];
    let end = nextMarker?.index ?? source.length;
    // Keep a preceding sentence-ending punctuation mark in the exact source quote.
    if (nextMarker && /^[.!?]/u.test(nextMarker[1] ?? '')) end += 1;
    const section = source.slice(start, end);

    for (const rawItem of splitHeadingSectionItems(section)) {
      const quote = rawItem.replace(/\s+/gu, ' ').trim();
      if (quote.length < 8 || quote.length > 300) continue;
      if (existingQuotes.has(quote.toLocaleLowerCase())) continue;
      // Explicitly signalled requirements are handled by the normal parser so
      // their mandatory/preferred kind and negation handling remain unchanged.
      if (MANDATORY_SIGNAL_RE.test(quote) || PREFERRED_SIGNAL_RE.test(quote)) continue;
      if (EXPLICIT_NO_EDUCATION_REQUIRED_RE.test(quote)) continue;

      const text = isolateHeadingQualification(quote);
      if (text.length < 4) continue;

      const normalizedQuote = quote.toLocaleLowerCase();
      if (existingQuotes.has(normalizedQuote)) continue;
      existingQuotes.add(normalizedQuote);

      extracted.push({
        kind: 'preferred',
        category: requirementCategory(text),
        text,
        quote,
        context: extractRequirementContext(quote),
        ambiguous: false,
      });
    }
  }

  return extracted;
}

/**
 * Deterministic requirement extraction (heuristic, conservative).
 *
 * Separates explicit requirement signals from heading-based candidate-profile
 * sections. Heading-based items are preferred, not mandatory, and preserve the
 * exact source quotation. The absence of an explicit mandatory signal is never
 * converted into a hard requirement.
 */
export function extractRequirements(description: string): ExtractedRequirement[] {
  const out: ExtractedRequirement[] = [];
  const sentences = splitSentences(description.replace(/<[^>]*>/g, ' '));
  for (const sentence of sentences) {
    const lower = sentence.toLowerCase();
    // Employer-offer sections are not candidate requirements. This guard also
    // prevents words such as "plus" in salary/benefit copy from being read as
    // preferred qualification signals.
    if (HEADING_NON_QUALIFICATION_START_RE.test(lower)) continue;

    const hasMandatory = MANDATORY_SIGNAL_RE.test(lower);
    const hasPreferred = PREFERRED_SIGNAL_RE.test(lower);
    if (!hasMandatory && !hasPreferred) continue;

    if (EXPLICIT_NO_EDUCATION_REQUIRED_RE.test(lower)) continue;

    let kind: ExtractedRequirement['kind'] | null = null;
    let ambiguous = false;
    if (hasMandatory && hasPreferred) {
      // Mixed signals: do not treat as a clean mandatory.
      ambiguous = true;
      kind = 'preferred';
    } else if (hasMandatory) {
      kind = 'mandatory';
    } else {
      kind = 'preferred';
    }

    // Negated requirement ("No prior X required", "not a requirement"): the
    // qualification is explicitly NOT mandatory — do not treat as mandatory.
    const negated =
      /(?<![\p{L}\p{N}])(?:no|not|without|never|inte|ej|inget|ingen|inga)(?![\p{L}\p{N}])/iu.test(lower) &&
      /(?<![\p{L}\p{N}])(?:required|require|requirement|must|mandatory|need|krav|krävs|kräver|obligatorisk|obligatoriskt|måste)(?![\p{L}\p{N}])/iu.test(lower);
    if (negated && kind === 'mandatory') {
      kind = 'preferred';
      ambiguous = true;
    }

    const text = isolateQualification(sentence);
    if (!text) continue;

    // Flag ambiguous when verb-like markers remain, indicating the
    // qualification was not cleanly isolated.
    const leftover = canonicalSet(text);
    if ([...leftover].some((t) => LEFTOVER_VERB_MARKERS.has(t))) {
      ambiguous = true;
    }

    out.push({
      kind,
      category: requirementCategory(text),
      text,
      quote: sentence.replace(/\s+/g, ' ').trim(),
      context: extractRequirementContext(sentence),
      ambiguous,
    });
  }

  out.push(...extractHeadingSectionRequirements(description, out));
  return out;
}

/** Deterministic description-signal assessment (length/boilerplate heuristic). */
export function assessDescriptionSignal(description: string): 'ok' | 'insufficient' | 'low_signal' {
  const stripped = description.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  if (stripped.length < 40) return 'insufficient';
  const words = stripped.split(/\s+/).filter(Boolean);
  if (words.length < 8) return 'insufficient';
  const unique = new Set(words.map((w) => w.toLowerCase()));
  if (unique.size < words.length * 0.5) return 'low_signal';
  if (/^(lorem ipsum|apply now)/i.test(stripped)) return 'low_signal';
  return 'ok';
}

/** Apply the evidence-sufficiency guard to a raw AI analysis. Re-assesses every
 *  strength and requirement deterministically against the candidate evidence. */
export function applyEvidenceSufficiencyGuard(input: {
  description: string;
  analysis: MatchAnalysis;
  candidateEvidence: CandidateEvidence;
}): {
  score: number;
  strengths: string[];
  gaps: string[];
  eligibility_concerns: string[];
  opportunities: string[];
  explanation: string;
  evidence: ReturnType<typeof matchEvidenceSchema.parse>;
} {
  const { description, analysis, candidateEvidence } = input;
  const requirements = extractRequirements(description);

  const keptStrengths: string[] = [];
  const contradictedClaims: string[] = [];
  const unverifiedClaims: string[] = [];
  const unsupportedClaims: string[] = [];

  for (const strength of analysis.strengths ?? []) {
    const result = assessClaim(strength, candidateEvidence);
    if (result.assessment === 'supported' || result.assessment === 'equivalent') {
      keptStrengths.push(strength);
    } else if (result.assessment === 'contradicted') {
      contradictedClaims.push(strength);
    } else {
      unsupportedClaims.push(strength);
      unverifiedClaims.push(strength);
    }
  }

  const unverifiedMandatory: string[] = [];
  const unverifiedPreferred: string[] = [];
  const contradictedMandatory: string[] = [];
  const ambiguousMandatory: string[] = [];

  for (const req of requirements) {
    const result = assessRequirement(req, candidateEvidence);
    if (req.kind === 'mandatory') {
      if (req.ambiguous) ambiguousMandatory.push(req.text);
      if (result.assessment === 'contradicted') contradictedMandatory.push(req.text);
      else if (result.assessment === 'unverified') unverifiedMandatory.push(req.text);
    } else if (req.kind === 'preferred') {
      if (result.assessment === 'unverified') unverifiedPreferred.push(req.text);
    }
  }

  const signal = assessDescriptionSignal(description);
  // A description whose extracted mandatory requirements contain no
  // qualification content (skills, certifications, experience, education)
  // is low-signal boilerplate even if it has enough unique words. "staff"
  // or "people" are not qualifications; they don't justify a high score.
  const hasQualContent = requirements.some((r) => {
    const toks = canonicalSet(r.text);
    return [...toks].some(
      (t) => QUALIFICATION_CATEGORY_TOKENS.has(t) || SKILL_TERMS.has(t),
    );
  });
  const lowSignal = signal === 'low_signal' || (requirements.length > 0 && !hasQualContent);
  const { cap, reasons } = computeScoreCap({
    contradictedMandatory,
    unverifiedMandatory,
    contradictedClaims,
    unsupportedClaims,
    ambiguousMandatory,
    insufficient: signal === 'insufficient',
    lowSignal,
  });

  const score = Math.max(0, Math.min(analysis.score ?? 0, cap));

  const evidence = matchEvidenceSchema.parse({
    requirements: requirements.map((r) => ({
      kind: r.kind,
      category: r.category,
      text: r.text,
      quote: r.quote,
      context: r.context,
      ambiguous: r.ambiguous,
    })),
    scoreCap: cap,
    reasons,
    unverifiedMandatory,
    unverifiedPreferred,
    contradictedMandatory,
    contradictedClaims,
    unverifiedClaims,
    unsupportedClaims,
  });

  const gaps = [
    ...(analysis.gaps ?? []),
    ...(unverifiedMandatory.length
      ? [`The following mandatory requirements could not be confirmed against your profile: ${unverifiedMandatory.join('; ')}.`]
      : []),
    ...contradictedClaims.map((c) => `Contradicted by your profile: ${c}`),
    ...unsupportedClaims.map((c) => `Not established by your profile: ${c}`),
  ];

  return {
    score,
    strengths: keptStrengths,
    gaps,
    eligibility_concerns: analysis.eligibility_concerns ?? [],
    opportunities: analysis.opportunities ?? [],
    explanation: analysis.explanation ?? '',
    evidence,
  };
}
