import {describe,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';

const migration=readFileSync(
  'supabase/migrations/20261223182320_application_messaging_and_email_outbox.sql',
  'utf8',
);
const emailActions=readFileSync('src/app/applications/[id]/email-actions.ts','utf8');
const refreshAction=emailActions.slice(emailActions.indexOf('export async function refreshApplicationEmailThread'));

describe('application messaging database security',()=>{
  it('keeps the SECURITY DEFINER implementation in the private schema',()=>{
    expect(migration).toMatch(/create schema if not exists private/);
    expect(migration).toMatch(/create or replace function private\.notify_user_with_email_outbox_impl\(/);
    expect(migration).toMatch(/language plpgsql\s+security definer\s+set search_path = ''/);
    expect(migration).toContain("auth.jwt()->>'role'");
    expect(migration).toContain('u.email_confirmed_at is not null');
    expect(migration).toContain('lower(u.email) = lower(trim(p_email))');
    expect(migration).not.toContain("auth.jwt()->>'email_verified'");
    expect(migration).not.toContain('auth.role()');
  });

  it('exposes only an invoker wrapper with narrow execution grants',()=>{
    expect(migration).toMatch(/create or replace function public\.notify_user_with_email_outbox\([\s\S]*?language sql\s+security invoker\s+set search_path = ''/);
    expect(migration).toMatch(/revoke all on schema private from public,anon,authenticated/);
    expect(migration).toMatch(/grant usage on schema private to authenticated,service_role/);
    expect(migration).toMatch(/revoke all on function private\.notify_user_with_email_outbox_impl\(uuid,text,text,text,text,text,boolean\) from public,anon,authenticated/);
    expect(migration).toMatch(/grant execute on function private\.notify_user_with_email_outbox_impl\(uuid,text,text,text,text,text,boolean\) to authenticated,service_role/);
  });
});

describe('application conversation refresh safety',()=>{
  it('imports only exact employer replies as inbound messages',()=>{
    expect(refreshAction).toContain("if(from!==thread.employer_email.toLowerCase()||!message.text.trim())continue;");
    expect(refreshAction).toContain("direction:'inbound'");
    expect(refreshAction).toContain("status:'received'");
    expect(refreshAction).toContain("received_at:date");
    expect(refreshAction).not.toContain("status:direction==='inbound'?'received':'sent'");
  });
});
