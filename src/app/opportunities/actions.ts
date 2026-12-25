'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';

export async function openApplicationStudioFromOpportunity(form: FormData) {
  const { db, user } = await requireUser();
  const jobId = z.string().uuid().safeParse(String(form.get('job_id') ?? ''));
  if (!jobId.success) redirect('/opportunities?error=Invalid%20opportunity');

  const existing = await db.from('applications')
    .select('id')
    .eq('user_id', user.id)
    .eq('job_id', jobId.data)
    .maybeSingle();
  if (existing.error) redirect('/opportunities?error=Could%20not%20open%20the%20application%20studio');
  if (existing.data?.id) redirect('/applications/' + existing.data.id);

  const job = await db.from('jobs')
    .select('id')
    .eq('id', jobId.data)
    .eq('active', true)
    .maybeSingle();
  if (job.error || !job.data) redirect('/opportunities?error=This%20opportunity%20is%20no%20longer%20available');

  const inserted = await db.from('applications')
    .insert({ user_id: user.id, job_id: jobId.data })
    .select('id')
    .single();

  if (inserted.error?.code === '23505') {
    const raced = await db.from('applications')
      .select('id')
      .eq('user_id', user.id)
      .eq('job_id', jobId.data)
      .maybeSingle();
    if (!raced.error && raced.data?.id) redirect('/applications/' + raced.data.id);
  }

  if (inserted.error || !inserted.data?.id) {
    redirect('/opportunities?error=Could%20not%20create%20the%20application%20studio');
  }

  revalidatePath('/applications');
  redirect('/applications/' + inserted.data.id);
}
