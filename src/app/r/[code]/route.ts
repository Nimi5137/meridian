import {NextResponse} from 'next/server';
import {recordReferralClick} from '@/lib/affiliates/attribution';
export async function GET(_request:Request,{params}:{params:Promise<{code:string}>}){const {code}=await params;try{const token=await recordReferralClick(code,'/',null);const response=NextResponse.redirect(new URL('/',_request.url));if(token)response.cookies.set('meridian_referral',token,{httpOnly:true,secure:true,sameSite:'lax',path:'/',maxAge:90*86400});return response;}catch{return NextResponse.redirect(new URL('/',process.env.NEXT_PUBLIC_APP_URL||'https://meridian.example'));}}
