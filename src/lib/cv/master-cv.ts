export interface MasterCvProfile {
  full_name?: string | null;
  headline?: string | null;
  location?: string | null;
  summary?: string | null;
  skills?: string | null;
  languages?: unknown;
  licenses?: unknown;
  certifications?: unknown;
}
export interface MasterCvEntry {
  kind: string;
  title: string;
  organization?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  description?: string | null;
}
const clean=(value:string|null|undefined)=>typeof value==='string'?value.trim():'';
const unique=(values:string[])=>Array.from(new Set(values.map(v=>v.trim()).filter(Boolean)));
function dateRange(start?:string|null,end?:string|null):string {
  const format=(value:string)=>{const date=new Date(value+'T00:00:00Z');return Number.isNaN(date.getTime())?value:new Intl.DateTimeFormat('en',{month:'short',year:'numeric',timeZone:'UTC'}).format(date);};
  const from=clean(start),to=clean(end);
  if(!from&&!to)return '';
  if(from&&to)return format(from)+' – '+format(to);
  return from?format(from):'Until '+format(to);
}
function structuredItems(value:unknown,labelKey:'language'|'name'):string[]{
  if(typeof value==='string')return unique(value.split(/[,;\n]/));
  if(!Array.isArray(value))return [];
  return unique(value.map(item=>{
    if(typeof item==='string')return item;
    if(!item||typeof item!=='object')return '';
    const record=item as Record<string,unknown>;
    const label=clean(typeof record[labelKey]==='string'?record[labelKey] as string:typeof record.name==='string'?record.name:typeof record.language==='string'?record.language:'');
    if(!label)return '';
    const level=clean(typeof record.level==='string'?record.level:'');
    const expires=clean(typeof record.expires_at==='string'?record.expires_at:'');
    const expiry=expires?' (expires '+dateRange(expires,null)+')':'';
    return label+(level?' ('+level+')':'')+expiry;
  }));
}
function section(lines:string[],title:string,body:string[]):void {
  const items=body.map(v=>v.trim()).filter(Boolean);
  if(!items.length)return;
  lines.push('',title.toUpperCase(),...items);
}
export function buildMasterCv(profile:MasterCvProfile,entries:MasterCvEntry[]):string {
  const lines:string[]=[];
  const name=clean(profile.full_name);
  const headline=clean(profile.headline);
  const location=clean(profile.location);
  if(name)lines.push(name.toUpperCase());
  if(headline)lines.push(headline);
  if(location)lines.push(location);
  const summary=clean(profile.summary);
  section(lines,'Profile',summary?[summary]:[]);
  const skills=unique(clean(profile.skills).split(/[,;\n]/));
  section(lines,'Core skills',skills.length?[skills.join(' · ')]:[]);
  const groups:[string,string[]][]=[
    ['Experience',['experience']],
    ['Education',['education']],
    ['Projects',['project']],
    ['Certifications',['certification']],
    ['Volunteering',['volunteering']],
    ['Awards',['award']],
    ['Publications',['publication']],
  ];
  for(const [heading,kinds] of groups){
    const body:string[]=[];
    for(const entry of entries.filter(e=>kinds.includes(e.kind))){
      const title=clean(entry.title);
      const organization=clean(entry.organization);
      const dates=dateRange(entry.start_date,entry.end_date);
      if(title)body.push(title);
      const metadata=[organization,dates].filter(Boolean).join(' | ');
      if(metadata)body.push(metadata);
      const description=clean(entry.description);
      if(description)body.push(...description.split(/\r?\n/).map(line=>line.trim()).filter(Boolean).map(line=>line.startsWith('•')?line:'• '+line));
    }
    section(lines,heading,body);
  }
  const languages=structuredItems(profile.languages,'language');
  section(lines,'Languages',languages);
  const credentials=unique([...structuredItems(profile.licenses,'name'),...structuredItems(profile.certifications,'name')]);
  section(lines,'Licenses and credentials',credentials);
  const output=lines.join('\n').replace(/\n{3,}/g,'\n\n').trim();
  if(!output)throw new Error('Add profile details or career entries before creating a master CV.');
  if(output.length>30000)throw new Error('Master CV exceeds the 30,000 character limit. Shorten your profile or entries.');
  return output;
}
