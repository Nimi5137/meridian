import {afterEach,describe,expect,it,vi} from 'vitest';
import {spawn,type ChildProcess} from 'node:child_process';
import {createServer,type AddressInfo} from 'node:net';
import {ZipFile} from 'yazl';
vi.mock('server-only',()=>({}));
import {extractIsolated} from '../src/lib/cv/isolated-parser';
let child:ChildProcess|undefined;
const HOST='127.0.0.1';
const TOKEN='test-parser-token-0123456789-abcdefghijkl';
afterEach(async()=>{if(child&&child.exitCode===null){const proc=child;await new Promise<void>(resolve=>{proc.once('exit',()=>resolve());proc.kill('SIGTERM');});}child=undefined;});
async function makeDoc(){const zip=new ZipFile();zip.addBuffer(Buffer.from('<w:doc xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:t>Synthetic resume for parser service</w:t></w:p></w:doc>'),'word/document.xml');zip.end();const chunks:Buffer[]=[];for await(const c of zip.outputStream)chunks.push(Buffer.from(c));return Buffer.concat(chunks);}
async function reservePort(){const probe=createServer();await new Promise<void>(resolve=>probe.listen(0,HOST,resolve));const port=(probe.address() as AddressInfo).port;await new Promise<void>(resolve=>probe.close(()=>resolve()));return port;}
async function launch(){const port=await reservePort();const proc=spawn(process.execPath,['--import','tsx','scripts/cv-parser-service.ts'],{cwd:process.cwd(),env:{NODE_ENV:'test',PATH:process.env.PATH,CV_PARSER_HOST:HOST,CV_PARSER_PORT:String(port),CV_PARSER_TOKEN:TOKEN},stdio:['ignore','pipe','pipe']});child=proc;await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('parser did not start')),10000);proc.stdout!.once('data',()=>{clearTimeout(timer);resolve();});proc.once('exit',()=>{clearTimeout(timer);reject(new Error('parser exited'));});});return {host:HOST,port,token:TOKEN};}
describe('isolated parser private TCP protocol',()=>{
 it('extracts a synthetic DOCX through the authenticated separate parser process',async()=>{const endpoint=await launch();expect(await extractIsolated(await makeDoc(),'docx',endpoint.host,endpoint.port,endpoint.token)).toBe('Synthetic resume for parser service');});
 it('fails closed for invalid documents, bad tokens, unsupported types and unavailable service',async()=>{const endpoint=await launch();await expect(extractIsolated(Buffer.from('not pdf'),'pdf',endpoint.host,endpoint.port,endpoint.token)).rejects.toThrow();await expect(extractIsolated(Buffer.from('test'),'pdf',endpoint.host,endpoint.port,'x'.repeat(43))).rejects.toThrow();await expect(extractIsolated(Buffer.from('test'),'exe',endpoint.host,endpoint.port,endpoint.token)).rejects.toThrow();await expect(extractIsolated(Buffer.from('test'),'pdf',endpoint.host,1,endpoint.token)).rejects.toThrow();});
 it('rejects missing or undersized service credentials before connecting',async()=>{await expect(extractIsolated(Buffer.from('test'),'pdf',HOST,8081,'')).rejects.toThrow();await expect(extractIsolated(Buffer.from('test'),'pdf',HOST,70000,TOKEN)).rejects.toThrow();});
  it('rejects public DNS names and public IPs before connecting', async () => {
    await expect(extractIsolated(Buffer.from('test'), 'pdf', 'parser.example.com', 8081, TOKEN)).rejects.toThrow();
    await expect(extractIsolated(Buffer.from('test'), 'pdf', '8.8.8.8', 8081, TOKEN)).rejects.toThrow();
  });

});
