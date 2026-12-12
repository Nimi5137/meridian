import { createClient } from '@supabase/supabase-js';

const SOURCE_ID_RE = /^[a-z][a-z0-9_]{0,63}$/;
const BOARD_RE = /^[a-zA-Z0-9_-]{1,100}$/;

async function main() {
  const [source, board, ...parts] = process.argv.slice(2);
  const company = parts.join(' ').trim();

  if (!SOURCE_ID_RE.test(source ?? '') || !BOARD_RE.test(board ?? '') || !company || company.length > 200) {
    throw new Error(
      'Usage: npm run add-board -- <registered-source-id> <board-slug> <display-company-or-provider>',
    );
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Missing server-side Supabase configuration');

  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await db.from('job_boards').upsert(
    { source, board, company },
    { onConflict: 'source,board' },
  );

  if (error) throw new Error('Could not save board');
  console.log(`Board registered: ${source}/${board}. Ensure the source adapter and server-side registry entry exist.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Failed');
  process.exitCode = 1;
});
