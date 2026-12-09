#!/usr/bin/env python3
"""Independent golden fixture for Mission012 Round-6 scenario-composition validation.

ORIGIN AND INDEPENDENCE
-----------------------
This fixture is the **independently maintained reference** for the 49 inventoried
source IDs and the expected Scenario 1 / 2 / 3 source compositions.

It is NOT derived from `SOURCE-ACQUISITION-INVENTORY.csv` at validation time.
The 49 IDs were established during the original Mission012 research (Round 1) and
re-verified through Rounds 2-5. They are maintained here as an explicit,
hand-maintained constant so that the validator can compare the CSV under test
(and the documented scenario compositions) against a reference that exists
outside the file being validated.

Because the expected set is a separate constant, a mutation of the CSV (remove /
add / duplicate an ID) or a mutation of the documented composition will cause a
mismatch and fail validation, rather than comparing a set against itself.
"""

# All 49 inventoried source IDs (independent golden reference).
ALL_SOURCE_IDS = frozenset({
    "adzuna", "jooble", "indeed", "linkedin", "ziprecruiter",
    "careerjet", "talentcom", "reed", "arbeitnow", "remoteok",
    "remotive", "jsearch", "usajobs", "themuse", "greenhouse",
    "lever", "ashby", "smartrecruiters", "workday", "icims",
    "workable", "personio", "recruitee", "teamtailor", "jobvite",
    "oracle_recruiting", "successfactors", "stepstone", "infojobs", "sepe",
    "naukri", "mycareersfuture", "seek_apac", "sarawamin", "jobkorea",
    "mynavi", "bayt_gulftalent", "computrabajo", "sweden_jobtech",
    "norway_nav", "finland_jmf", "jobindex", "weworkremotely", "jobicy",
    "loopcv", "jobspipe", "cleanjobdata", "apify", "workingnomads",
})

# Scenario 1 — Rights-cleared republication (Category A only): the three
# legally cleared sources. Independent expected composition.
SCENARIO_1_IDS = frozenset({"usajobs", "sweden_jobtech", "norway_nav"})

# Scenario 2 — Conditional / licensed: Scenario 1 plus the six documented
# licensed Category B sources. Independent expected composition (9 sources).
SCENARIO_2_IDS = frozenset({
    "usajobs", "sweden_jobtech", "norway_nav",
    "adzuna", "jooble", "careerjet", "jobkorea", "finland_jmf", "cleanjobdata",
})

# Scenario 3 — Technical potential: all 49 sources. Independent expected
# composition is the full golden set.
SCENARIO_3_IDS = ALL_SOURCE_IDS

assert len(ALL_SOURCE_IDS) == 49, f"golden fixture must have 49 IDs, got {len(ALL_SOURCE_IDS)}"
assert SCENARIO_1_IDS.issubset(ALL_SOURCE_IDS)
assert SCENARIO_2_IDS.issubset(ALL_SOURCE_IDS)
assert SCENARIO_3_IDS == ALL_SOURCE_IDS
