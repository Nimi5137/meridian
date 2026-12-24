import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { requireUser } from '@/lib/auth';
import { ApplicationDocumentPreview } from '@/components/ApplicationDocumentPreview';
import { PrintButton } from './PrintButton';

export default async function PrintDocument({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { db, user } = await requireUser();
  const { data, error } = await db
    .from('application_documents')
    .select('application_id,kind,content')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle();
  if (error || !data) notFound();
  const kind = data.kind === 'cv' ? 'cv' : 'cover_letter';
  return (
    <main className="print-view">
      <div className="print-controls">
        <Link href={'/applications/' + data.application_id}>← Back to application</Link>
        <p>Review the formatted document before printing or saving it as a PDF.</p>
        <PrintButton />
      </div>
      <ApplicationDocumentPreview content={data.content} kind={kind} />
    </main>
  );
}
