import {describe,it,expect} from 'vitest';
import {PDFDocument} from 'pdf-lib';
import {makePdf,UnsupportedPdfText} from '../src/lib/documents/pdf';
import {extractCvText} from '../src/lib/cv/extract-text';

const structuredCv=JSON.stringify({
  format:'meridian-application-document-v1',
  kind:'cv',
  candidate:{
    name:'Jane Doe',email:'jane@example.org',phone:'+36 30 123 4567',
    location:'Budapest, Hungary',headline:'Data Analyst | Operations',
    website:'',linkedin:'',photo_path:null,include_photo:false,
  },
  target_role:'Data Analyst',company:'Example Company',
  section_order:['experience','education','projects','additional'],
  summary:{
    text:'Data analyst with experience turning operational data into clear reporting and practical business insights.',
    evidence:[],
  },
  skills:[{text:'SQL, Python, data visualisation and stakeholder reporting',evidence:[]}],
  experience:[{
    source_ref:'career-1',title:'Data Analyst',organization:'North Star Ltd',
    start_date:'2022',end_date:'2025',
    bullets:[{
      text:'Built operational dashboards and improved reporting quality through structured data validation.',
      evidence:[],
    }],
  }],
  education:[{
    source_ref:'education-1',title:'BSc Business Information Systems',
    organization:'Budapest University',start_date:'2018',end_date:'2022',bullets:[],
  }],
  projects:[{
    source_ref:'project-1',title:'Reporting Automation',organization:'Personal project',
    start_date:'2021',end_date:'2022',bullets:[{
      text:'Created a repeatable reporting workflow that reduced manual spreadsheet preparation.',
      evidence:[],
    }],
  }],
  additional:[],
  languages:[{name:'English',level:'C1'},{name:'German',level:'B1'}],
  licenses:[],certifications:[],
  tailoring:{
    represented_requirements:[],requirements_to_review:[],
    assessment_status:'complete',requirement_assessments:[],candidate_brief:'',
  },
});

describe('server PDF export',()=>{
 it('creates an extractable A4 PDF with Latin, accented, Greek and Cyrillic text',async()=>{
  const text='Jane Doe: researcher & designer\nBudapest, Őrmező; café\nΕλληνικά and Привет';
  const file=await makePdf(text);
  expect(Buffer.from(file).subarray(0,5).toString()).toBe('%PDF-');
  const pdf=await PDFDocument.load(file);
  expect(pdf.getPageCount()).toBe(1);
  const extracted=await extractCvText(Buffer.from(file),'pdf');
  expect(extracted).toContain('Jane Doe: researcher & designer');
  expect(extracted).toContain('Budapest, Őrmező; café');
  expect(extracted).toContain('Ελληνικά and Привет');
 });
 it('renders structured CV sections with a consistent professional hierarchy',async()=>{
  const file=await makePdf(structuredCv);
  const pdf=await PDFDocument.load(file);
  expect(pdf.getPageCount()).toBe(1);
  const text=await extractCvText(Buffer.from(file),'pdf');
  for(const section of ['Jane Doe','Data Analyst | Operations','PROFESSIONAL SUMMARY','CORE SKILLS','PROFESSIONAL EXPERIENCE','North Star Ltd','EDUCATION','Reporting Automation','LANGUAGES']) {
   expect(text).toContain(section);
  }
  expect(text).toContain('Built operational dashboards');
 });
 it('wraps long lines and creates multiple pages',async()=>{
  const file=await makePdf(Array(130).fill('A long line of words that should remain in the exported document.').join('\n'));
  const pdf=await PDFDocument.load(file);
  expect(pdf.getPageCount()).toBeGreaterThan(1);
  const text=await extractCvText(Buffer.from(file),'pdf');
  expect((text.match(/Export test content/g)||[]).length).toBe(130);
 });
 it('rejects unsupported scripts, controls, malformed Unicode and excessively long documents',async()=>{
  for(const text of ['Japanese 日本語','Arabic العربية','emoji 😀','tab\tvalue','bidi \u202etest','invalid \ud800','x'.repeat(30001)]) {
   await expect(makePdf(text)).rejects.toBeInstanceOf(UnsupportedPdfText);
  }
 });
 it('limits the page count',async()=>{
  await expect(makePdf('\n'.repeat(6000))).rejects.toBeInstanceOf(UnsupportedPdfText);
 });
});
