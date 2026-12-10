-- Enforce the CV malware-scan boundary at Storage.
-- The application upload action scans bytes before using its server-only
-- service-role client. Authenticated users must not be able to write directly
-- to the bucket and bypass that scan/parser gate.
drop policy if exists career_document_insert on storage.objects;
