import {NextResponse} from 'next/server';
export async function GET(request:Request,{params}:{params:Promise<{code:string}>}){const {code}=await params;return NextResponse.redirect(new URL('/affiliate-referral?code='+encodeURIComponent(code),request.url));}
