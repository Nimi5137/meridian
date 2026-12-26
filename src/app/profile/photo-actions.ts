'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { PDFDocument } from 'pdf-lib';
import { requireUser } from '@/lib/auth';
import { adminClient } from '@/lib/supabase/admin';
import { scanCv } from '@/lib/cv/malware-scan';
import { MAX_PROFILE_PHOTO_BYTES, sanitizeProfilePhoto } from '@/lib/documents/profile-photo';

export async function uploadProfilePhoto(form: FormData) {
  const { db, user } = await requireUser();
  const file = form.get('photo');
  if (!(file instanceof File) || file.size < 1) {
    redirect('/profile?error=Choose%20a%20JPG%20or%20PNG%20photo');
  }
  if (file.size > MAX_PROFILE_PHOTO_BYTES) {
    redirect('/profile?error=Photo%20is%20too%20large.%20Choose%20a%20JPG%20or%20PNG%20under%204%20MiB');
  }

  const photo = sanitizeProfilePhoto(new Uint8Array(await file.arrayBuffer()));
  if (!photo) {
    redirect('/profile?error=The%20photo%20must%20be%20a%20valid%20JPG%20or%20PNG%20image%20with%20dimensions%20under%204096%20pixels');
  }

  const scan = await scanCv(photo.bytes);
  if (scan === 'infected') {
    redirect('/profile?error=The%20photo%20was%20rejected%20by%20the%20malware%20scanner');
  }
  if (scan !== 'clean') {
    redirect('/profile?error=Photo%20scanning%20is%20unavailable.%20Upload%20is%20disabled');
  }

  // Decode before accepting it, so a valid-looking header with corrupt image data is rejected.
  try {
    const validator = await PDFDocument.create();
    if (photo.mimeType === 'image/jpeg') await validator.embedJpg(photo.bytes);
    else await validator.embedPng(photo.bytes);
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
