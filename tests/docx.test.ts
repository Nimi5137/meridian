import {describe,it,expect} from 'vitest';
import {makeDocx} from '../src/lib/documents/docx';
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
    organization:'Budapest University',start_date:'2018',end_date:'2022',
    bullets:[
      {text:'Completed BSc Business Information Systems',evidence:[]},
      {text:'Graduated with distinction after a final-year research project.',evidence:[]},
    ],
  },{
    source_ref:'education-2',title:'General Arts and Science Diploma, with an area of emphasis in Human Services',
    organization:'Humber Institute',start_date:'2013',end_date:'2014',
    bullets:[
      {text:'Earned General Arts and Science Diploma with emphasis in Human Services',evidence:[]},
    ],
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

describe('DOCX output',()=>{
 it('preserves Unicode and escapes markup in generated documents',async()=>{
  const content='Jane Doe & partners <Research>\nBudapest 日本語 العربية';
  const file=await makeDocx(content);
  const parsed=await extractCvText(file,'docx');
  expect(parsed).toContain('Jane Doe & partners <Research>');
  expect(parsed).toContain('Budapest 日本語 العربية');
 });
 it('renders structured CV headings, experience hierarchy and editable bullet content',async()=>{
  const file=await makeDocx(structuredCv);
  const parsed=await extractCvText(file,'docx');
  for(const section of ['Jane Doe','Data Analyst | Operations','PROFESSIONAL SUMMARY','CORE SKILLS','PROFESSIONAL EXPERIENCE','North Star Ltd','EDUCATION','Reporting Automation','LANGUAGES']) {
   expect(parsed).toContain(section);
  }
  expect(parsed).toContain('Built operational dashboards');
  expect(parsed).toContain('Graduated with distinction');
  expect(parsed).not.toContain('Completed BSc Business Information Systems');
  expect(parsed).toContain('General Arts and Science Diploma, with an area of emphasis in Human Services');
  expect(parsed).not.toContain('Earned General Arts and Science Diploma with emphasis in Human Services');
  expect(parsed).toMatch(/Data Analyst[\s\S]{0,100}North Star Ltd/);
 });
 it('rejects XML-invalid input without silently dropping it',async()=>{
  await expect(makeDocx('test\u0000content')).rejects.toThrow();
 });
});
