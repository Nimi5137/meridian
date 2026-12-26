'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { PDFDocument } from 'pdf-lib';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';
import { scanCv } from '@/lib/cv/malware-scan';
import { MAX_PROFILE_PHOTO_UPLOAD_BYTES, sanitizeProfilePhoto } from '@/lib/documents/profile-photo';

export async function uploadProfilePhoto(form: FormData) {
  const { db, user } = await requireUser();
  const file = form.get('photo');
  if (!(file instanceof File) || file.size < 1) {
    redirect('/profile?error=Choose%20a%20supported%20photo%20format');
  }
  if (file.size > MAX_PROFILE_PHOTO_UPLOAD_BYTES) {
    redirect('/profile?error=Photo%20is%20too%20large.%20Choose%20an%20image%20under%204%20MiB');
  }

  const inputBytes = new Uint8Array(await file.arrayBuffer());
  const scan = await scanCv(inputBytes);
  if (scan === 'infected') {
    redirect('/profile?error=The%20photo%20was%20rejected%20by%20the%20malware%20scanner');
  }
  if (scan !== 'clean') {
    redirect('/profile?error=Photo%20scanning%20is%20unavailable.%20Upload%20is%20disabled');
  }

  const photo = await sanitizeProfilePhoto(inputBytes);
  if (!photo) {
    redirect('/profile?error=Choose%20a%20valid%20JPEG,%20PNG,%20HEIC/HEIF,%20WebP,%20AVIF,%20GIF%20or%20TIFF%20photo');
  }

  // The original file is scanned before Sharp or libheif decodes untrusted image data.
  // Re-encoding below strips metadata and emits a canonical JPEG for private storage.
  // Decode before accepting it, so a valid-looking header with corrupt image data is rejected.
  try {
    const validator = await PDFDocument.create();
    await validator.embedJpg(photo.bytes);
  } catch {
    redirect('/profile?error=The%20image%20could%20not%20be%20decoded.%20Please%20choose%20another%20photo');
  }

  const path = user.id + '/profile-photos/' + crypto.randomUUID() + '.' + photo.extension;
  // Authenticated Storage writes are deliberately disabled for this bucket.
  // Upload only after the malware scan, through the server-only service client.
  const storage = adminClient().storage.from('career-documents');
  const { error: uploadError } = await storage.upload(path, photo.bytes, {
    contentType: photo.mimeType,
    upsert: false,
  });
  if (uploadError) redirect('/profile?error=Could%20not%20upload%20your%20photo');

  const { error: saveError } = await db.from('profiles').upsert({
    user_id: user.id,
    profile_photo_path: path,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id' });

  if (saveError) {
    await storage.remove([path]);
    redirect('/profile?error=Could%20not%20save%20your%20profile%20photo');
  }

  revalidatePath('/profile');
  revalidatePath('/applications');
  redirect('/profile?photo=uploaded');
}

export async function removeProfilePhoto() {
  const { db, user } = await requireUser();
  const { error } = await db.from('profiles').update({
    profile_photo_path: null,
    updated_at: new Date().toISOString(),
  }).eq('user_id', user.id);

  if (error) redirect('/profile?error=Could%20not%20remove%20your%20profile%20photo');
  revalidatePath('/profile');
  revalidatePath('/applications');
  redirect('/profile?photo=removed');
}
