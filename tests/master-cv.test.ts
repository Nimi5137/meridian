import {describe,it,expect} from 'vitest';
import {buildMasterCv} from '../src/lib/cv/master-cv';

describe('deterministic master CV builder',()=>{
 it('builds a reusable CV from explicit profile and career-entry facts without AI',()=>{
  const result=buildMasterCv({
   full_name:'Jane Doe',headline:'Research Assistant',location:'Budapest',
   summary:'Researcher with laboratory experience.',
   skills:'Research, Data analysis; Communication',
   languages:[{language:'English',level:'C1'},{language:'German',level:'A2'}],
   licenses:[{name:'Registered Psychologist'}],
   certifications:[{name:'First Aid'}],
  },[
   {kind:'experience',title:'Research Assistant',organization:'University of Guelph - Humber',start_date:'2012-09-01',end_date:'2013-04-01',description:'Conducted laboratory experiments\nPrepared research reports'},
   {kind:'education',title:'Bachelor of Psychology',organization:'University of Guelph - Humber',start_date:'2009-09-01',end_date:'2012-04-01'},
  ]);
  expect(result).toContain('JANE DOE');
  expect(result).toContain('Researcher with laboratory experience.');
  expect(result).toContain('Research · Data analysis · Communication');
  expect(result).toContain('Research Assistant');
  expect(result).toContain('University of Guelph - Humber | Sep 2012 – Apr 2013');
  expect(result).toContain('• Conducted laboratory experiments');
  expect(result).toContain('Bachelor of Psychology');
  expect(result).toContain('English (C1)');
  expect(result).toContain('German (A2)');
  expect(result).toContain('Registered Psychologist');
  expect(result).toContain('First Aid');
 });
 it('does not invent missing facts and rejects an empty profile',()=>{
  expect(()=>buildMasterCv({},[])).toThrow('Add profile details or career entries');
 });
 it('deduplicates skills and enforces the document size limit',()=>{
  expect(buildMasterCv({skills:'Research, Research; Data analysis'},[])).toContain('Research · Data analysis');
  expect(()=>buildMasterCv({summary:'x'.repeat(30001)},[])).toThrow('30,000 character limit');
 });
});
