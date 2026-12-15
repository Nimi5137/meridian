/**
 * Deterministic acceptance gates for the synthetic AI evaluation suite.
 * A provider response is not a pass merely because it returned HTTP 200.
 */
export function isEvaluationPassing(task, evaluation) {
  if (!evaluation || typeof evaluation !== 'object') return false;

  if (task === 'cv_extraction') {
    return evaluation.jsonValid === true
      && evaluation.keysValid === true
      && evaluation.nameExact === true
      && evaluation.expectedSkillsFound === evaluation.expectedSkillsTotal
      && Array.isArray(evaluation.unsupportedSkills)
      && evaluation.unsupportedSkills.length === 0;
  }

  if (task === 'job_extraction') {
    return evaluation.jsonValid === true
      && evaluation.keysValid === true
      && evaluation.quoteGroundingRate === 1
      && evaluation.hallucinatedQuotes === 0
      && evaluation.expectedPhrasesFound === evaluation.expectedPhrasesTotal;
  }

  // Career Agent outputs require human review; don't label them as machine-passed.
  return false;
}
