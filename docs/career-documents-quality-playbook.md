# Meridian document quality playbook

**Purpose:** produce role-specific CVs/resumes and cover letters that are readable by mainstream resume parsers and persuasive to human reviewers, without fabricating evidence or promising that any tool can guarantee an interview.

**Research snapshot:** 24 December 2026. Guidance differs by country, occupation, seniority and employer. This playbook is a default international approach, not a claim that one format is ideal everywhere.

## What screening systems actually do

1. **Parsing is not the same as ranking.** Greenhouse describes parsing as extracting data from a resume into candidate fields. Its current troubleshooting guidance lists common failure modes: images, word art, scanned/image files, complex tables, headers/footers, text boxes, multi-column layouts, and inconsistent section formats. Use real text in a DOCX or text-based PDF, one reading order, conventional section headings, and contact details in the document body. Avoid visual tricks and keyword dumping.  
   Source: Greenhouse, *Unsuccessful resume parse*, updated 30 November 2026: https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse

2. **Different platforms expose different fields and rules.** Workday says parsing populates candidate fields, parsing results can vary with format and word order, and image-based styling should be avoided. Its administrator documentation also notes that some application configurations hide fields from auto-fill, including skills and languages. A candidate document cannot control an employer's configuration.  
   Source: Workday, *Concept: Resume Parsing*: https://doc.workday.com/admin-guide/en-us/human-capital-management/recruiting/candidates/set-up-prospects-and-candidates/hdc1552497830785.html

3. **Some systems now compare individual qualifications.** Workday HiredScore Fit & Gap describes evaluating basic and preferred qualifications one by one against a parsed candidate profile and explaining which resume facts support each conclusion. This makes precise titles, explicit skills, qualifications, dates and contextual examples more defensible than a vague “excellent fit” summary. It is an opt-in product feature, not a universal model used by every employer.  
   Source: Workday, *Concept: Fit & Gap*: https://doc.workday.com/hiredscore/en-us/workday-hiredscore/recruiter-productivity-/concept--fit---gap.html

4. **No universal “hiring AI” or secret keyword formula exists.** Employers configure systems differently. A candidate should make relevant, truthful evidence easy to parse and verify, not try to exploit a presumed scoring model with hidden text, repeated keywords or invented credentials.

## CV/resume content principles

- Lead with the candidate's name, role-relevant headline, and simple contact details in the document body.
- Place the strongest, most relevant evidence near the top. Use conventional headings such as Professional Summary, Skills, Experience, Education, Certifications, Projects and Languages.
- Keep a clear, single-column reading order. Use consistent dates and role/employer labels. Avoid photos, icons, graphics, tables, text boxes, multi-column layouts and header/footer-only contact details in the ATS-friendly version.
- Tailor the order and detail to the vacancy. A candidate applying to a technical role may need skills and selected projects earlier; a candidate with substantial relevant employment normally benefits from a strong Experience section near the top.
- Write accomplishment bullets as **action + scope/method + outcome** when the source facts support all three. Prefer specific verbs and concrete nouns. Quantify only numbers the candidate can substantiate. Never turn a responsibility into an invented result.
- Do not turn a skill inferred by AI into a confirmed fact. Preserve the difference between candidate-confirmed and independently verified information.
- Do not pad a short career history just to reach a target page count. Length depends on seniority, local norms and relevance. A concise one-page early-career resume can be stronger than a padded two-page one; a more experienced candidate may need more space.
- Keep an archival “master” career record, then choose the relevant parts for each application. Tailoring means selecting and reordering evidence, not silently rewriting the candidate's history.

Harvard's career guidance recommends specific, active, fact-based language, tailored content, clear organization and quantification where possible. Its guidance also warns that generative AI can produce generic documents and recommends treating AI output as a suggestion to review and make authentic.  
Sources:
- Harvard FAS, *Create a Strong Resume*: https://careerservices.fas.harvard.edu/resources/create-a-strong-resume/
- Harvard FAS, *AI for Resumes and Cover Letters*: https://careerservices.fas.harvard.edu/ai-resumes-and-cover-letters/
- Harvard FAS, *GSAS CV & Cover Letter Guide*: https://careerservices.fas.harvard.edu/resources/gsas-cv-cover-letter-guide-2/

## Cover letter principles

- Treat the letter as a short argument for why this role and why this candidate; do not restate the CV.
- Use three or four short paragraphs on one page as a strong default, then obey the employer's instructions and local convention.
- Open with the actual role and employer and a specific reason tied to the vacancy. Do not invent personal contact, company values, products, strategy or recent news.
- Use one or two precise examples. Explain what the candidate did, how they did it, and what resulted. Cite projects, volunteering, study or transferable work when the candidate is early in their career.
- Connect the candidate's evidence to the job's stated needs. If a gap is real or not documented, do not pretend it is met. Where appropriate, show an adjacent, supported capability without claiming equivalence.
- Close directly and professionally. Keep the candidate's own voice; remove generic AI phrasing, inflated adjectives, empty enthusiasm and boilerplate openings.

Harvard FAS's 2026 cover-letter guidance recommends a specific opening, one or two evidence-based examples, active verbs, a concise one-page letter, and a direct close. It explicitly notes that class projects, volunteering, campus leadership and freelance work may be useful for early-career candidates.  
Source: Harvard FAS, *How to Write a Cover Letter That Actually Gets You Hired in 2026*, 10 August 2026: https://careerservices.fas.harvard.edu/blog/2026/08/10/how-to-write-a-cover-letter-that-actually-gets-you-hired-in-2026/

## What the evidence says about human review

- A 2025 peer-reviewed study followed 183 students applying to full-time jobs through a cooperative-education programme. Resumes and cover letters rated higher for detail, clarity and structure were associated with substantially more interviews per application and faster job attainment. The authors also warn that selection based on polished materials can be a weak signal of actual job performance. This is a useful quality signal, not proof that formatting alone causes hiring success or that the sample generalizes to every occupation and country.  
  Source: Wingate et al., *The Signals That Matter: Resumes, Cover Letters, and Success on the Job Search*, International Journal of Selection and Assessment, first published 15 August 2025: https://doi.org/10.1111/ijsa.70022

- A 2025 survey published by Novorésumé reports quick initial scanning by many HR respondents and frequent ATS-first review. This is vendor-published survey research with a limited sample, not a universal benchmark; use it as a reminder to make the first page scannable, not as a promise that every recruiter spends a fixed number of seconds.  
  Source: Novorésumé, *The Hiring Landscape*, updated 10 December 2026: https://novoresume.com/career-blog/hr-survey

- Cover-letter surveys disagree. Some employer surveys say letters are influential, while a 2025 HR survey found many HR professionals do not read them or treat them as supplementary. Therefore Meridian should create a strong letter when requested or strategically useful, but it should not tell users a cover letter is always mandatory or decisive.

## Product rules for Meridian

1. Use structured, versioned document content and render the same information as an actual A4 preview, DOCX and PDF. Never show a raw prompt response as the finished document.
2. Build the document from candidate-confirmed profile facts and accepted career entries. Preserve source references internally; show the user which role requirements are represented and which are not demonstrated in the available profile.
3. For each skill, career bullet and cover-letter example, require a source reference and a short exact evidence excerpt. Reject unknown references, unsupported numeric claims, malformed outputs, generic refusals and thin cover letters. Never auto-save a low-quality fallback as a finished document.
4. Use role-relevant vocabulary only where the candidate's evidence supports it. A requirement absent from the profile should appear in a private review note, not as a fabricated qualification or hidden keyword.
5. Produce a standard single-column, text-first default. Do not include photos, age, date of birth, gender, nationality or other sensitive/personal details unless a particular employer/local convention explicitly and lawfully requires a field and the candidate chooses to supply it.
6. Ask for human review and explicit approval before a document is used externally. Candidate confirmation is not independent verification.
7. Do not promise “ATS-proof,” a guaranteed score, or a guaranteed interview. We can maximize clarity and reduce common parser failures, not control an employer's software, settings or decisions.

## Next validation work

- Round-trip DOCX and PDF exports through text extraction to confirm section order and every visible field survive export.
- Test long and accented names, Latin/Greek/Cyrillic text, blank optional fields, single-entry and early-career profiles, gaps, non-English job descriptions and right-to-left scripts.
- Measure whether each generated bullet is traceable to a confirmed source, whether key job requirements are explicitly represented, and whether the visual preview matches downloaded files.
- Gather candidate and recruiter feedback using consented, redacted samples and evaluate interview outcomes without treating a single employer's ATS score as a ground-truth hiring metric.
