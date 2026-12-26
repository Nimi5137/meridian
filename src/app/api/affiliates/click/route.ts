import {NextResponse} from 'next/server';
import {z} from 'zod';
import {recordReferralClick} from '@/lib/affiliates/attribution';
const input=z.object({code:z.string().min(6).max(20).regex(/^[a-z0-9]+$/i),path:z.string().max(500).optional(),consent:z.literal(true)});
export async function POST(request:Request){
 const body=input.safeParse(await request.json().catch(()=>null));if(!body.success)return NextResponse.json({ok:false},{status:400});
 try{const token=await recordReferralClick(body.data.code,body.data.path||'/',request.headers.get('referer')?new URL(request.headers.get('referer')!).host:null);if(!token)return NextResponse.json({ok:false},{status:404});
 const response=NextResponse.json({ok:true});response.cookies.set('meridian_referral',token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:90*86400});return response;
 }catch{return NextResponse.json({ok:false},{status:500});}
}
