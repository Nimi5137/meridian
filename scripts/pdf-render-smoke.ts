import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {makePdf} from '../src/lib/documents/pdf';

const fixture=[
 'JANE DOE',
 'CORE SKILLS',
 'Good communicator',
 'Research Assistant to Dr. Russell Walsh',
 'University of Guelph - Humber | Sept 2012 - Apr 2013',
 'Conducted laboratory experiments under Dr. Russell Walsh guidance',
 'PROFESSIONAL EXPERIENCE',
 'Vice-President, Psychology Society',
 'University of Guelph - Humber | Apr 2012 - Apr 2013',
 'Led strategic planning sessions for Psychology Society initiatives',
].join('\n');

async function main(){
 const dir=await mkdtemp(join(tmpdir(),'meridian-pdf-render-'));
 try{
 const pdfPath=join(dir,'cv.pdf');
 await writeFile(pdfPath,await makePdf(fixture));
 const rendered=spawnSync('pdftoppm',['-f','1','-l','1','-r','180','-png',pdfPath,join(dir,'page')],{encoding:'utf8'});
 if(rendered.status!==0)throw new Error('Poppler could not render the generated PDF: '+rendered.stderr);
 const pngPath=join(dir,'page-1.png');
 const image=await readFile(pngPath);
 if(image.length<5000)throw new Error('Rendered PDF page is unexpectedly blank or too small.');
 const ocr=spawnSync('tesseract',[pngPath,'stdout','--psm','6'],{encoding:'utf8'});
 if(ocr.status!==0)throw new Error('Tesseract could not inspect the rendered PDF: '+ocr.stderr);
 const normalized=ocr.stdout.toLowerCase().replace(/[^a-z0-9]+/g,' ');
 for(const expected of ['jane doe','core skills','good communicator','research assistant','university of guelph','professional experience']){
  if(!normalized.includes(expected))throw new Error('Rendered PDF did not visibly preserve expected text: '+expected+'\nOCR output:\n'+ocr.stdout);
 }
 console.log('PDF render/OCR smoke test passed.');
 }finally{
  await rm(dir,{recursive:true,force:true});
 }
}

main().catch(error=>{console.error(error);process.exitCode=1;});
