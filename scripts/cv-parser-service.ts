/** Run only as a private Railway service; never expose a public domain or pass application credentials. */
import {createServer} from 'node:net';
import {timingSafeEqual} from 'node:crypto';
import {extractCvText} from '../src/lib/cv/extract-text';

const host=process.env.CV_PARSER_HOST??'0.0.0.0';
const port=Number(process.env.CV_PARSER_PORT??'8081');
const token=process.env.CV_PARSER_TOKEN??'';
const tokenBytes=Buffer.from(token,'utf8');
if(!Number.isInteger(port)||port<1||port>65535)throw new Error('CV_PARSER_PORT must be a valid TCP port');
if(tokenBytes.length<32||tokenBytes.length>256)throw new Error('CV_PARSER_TOKEN must contain 32–256 UTF-8 bytes');

let activeRequests=0;
const MAX_BYTES=4*1024*1024;
const MAX_TOKEN_BYTES=256;
const server=createServer(socket=>{
 let data=Buffer.alloc(0),started=false,settled=false,active=false;
 const release=()=>{if(active){active=false;activeRequests=Math.max(0,activeRequests-1);}};
 let deadline:ReturnType<typeof setTimeout>|undefined;
 const send=(response:string)=>{if(settled)return;settled=true;if(deadline)clearTimeout(deadline);socket.end(response);};
 deadline=setTimeout(()=>send('{"error":"timeout"}\n'),45000);
 socket.setTimeout(15000,()=>send('{"error":"timeout"}\n'));
 socket.on('error',()=>{clearTimeout(deadline);if(!started){settled=true;release();}});
 socket.once('close',()=>{clearTimeout(deadline);if(!started){settled=true;release();}});
 socket.on('data',chunk=>{
  if(started||settled)return;
  data=Buffer.concat([data,chunk]);
  if(data.length>MAX_BYTES+2+MAX_TOKEN_BYTES+5){send('{"error":"invalid"}\n');return;}
  if(data.length<2)return;
  const tokenLength=data.readUInt16BE(0);
  if(tokenLength<32||tokenLength>MAX_TOKEN_BYTES){send('{"error":"unauthorized"}\n');return;}
  const headerStart=2+tokenLength;
  if(data.length<headerStart+5)return;
  const suppliedToken=data.subarray(2,headerStart);
  if(suppliedToken.length!==tokenBytes.length||!timingSafeEqual(suppliedToken,tokenBytes)){send('{"error":"unauthorized"}\n');return;}
  const type=data[headerStart],length=data.readUInt32BE(headerStart+1);
  if((type!==1&&type!==2)||length===0||length>MAX_BYTES){send('{"error":"invalid"}\n');return;}
  const expectedLength=headerStart+5+length;
  if(data.length>expectedLength){send('{"error":"invalid"}\n');return;}
  if(data.length<expectedLength)return;
  if(activeRequests>=1){send('{"error":"busy"}\n');return;}
  started=true;active=true;activeRequests++;
  socket.setTimeout(0);
  const input=data.subarray(headerStart+5);
  data=Buffer.alloc(0);
  void extractCvText(input,type===1?'pdf':'docx')
    .then(text=>send(JSON.stringify({text})+'\n'))
    .catch(()=>send('{"error":"invalid"}\n'))
    .finally(release);
 });
});
server.maxConnections=10;
server.listen(port,host,()=>process.stdout.write(`CV parser private TCP service ready on ${host}:${port}\n`));
