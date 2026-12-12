-- Regression checks for _sanitize_log_detail.
-- Run after migration 20261211010000_harden_log_event_sanitizer.sql.
-- These assertions are data-free and do not write to application tables.

do $$
declare
  v jsonb;
begin
  -- Sensitive keys are removed at every depth, without stopping safe keys
  -- that follow them in the same object.
  v := public._sanitize_log_detail(
    '{"email":"person@example.test","safe_before":"a","nested":{"phone":"123","safe_after":"b"},"items":[{"password":"secret","label":"kept"}]}'::jsonb,
    0
  );
  if v ? 'email' or v->>'safe_before' <> 'a' or v->'nested' ? 'phone'
     or v->'nested'->>'safe_after' <> 'b'
     or v->'items'->0 ? 'password'
     or v->'items'->0->>'label' <> 'kept' then
    raise exception 'nested PII sanitization or safe-key preservation failed: %', v;
  end if;

  -- Sensitive-key matching is case- and punctuation-insensitive.
  v := public._sanitize_log_detail(
    '{"Email_Address":"secret","access-token":"secret","safe":"ok"}'::jsonb,
    0
  );
  if v ? 'Email_Address' or v ? 'access-token' or v->>'safe' <> 'ok' then
    raise exception 'normalized sensitive-key filtering failed: %', v;
  end if;

  -- Large scalar strings are truncated to 1,000 characters.
  v := public._sanitize_log_detail(
    pg_catalog.jsonb_build_object('message', pg_catalog.repeat('x', 1001)),
    0
  );
  if pg_catalog.length(v->>'message') <> 1000 then
    raise exception 'string bound failed';
  end if;

  -- Oversized objects are redacted before recursion.
  v := public._sanitize_log_detail(
    pg_catalog.jsonb_build_object('payload', pg_catalog.repeat('x', 9000)),
    0
  );
  if v->>'_redacted' <> 'oversized' then
    raise exception 'oversized payload redaction failed: %', v;
  end if;

  -- Excessive nesting is replaced with a marker.
  v := public._sanitize_log_detail(
    '{"a":{"b":{"c":{"d":{"e":{"f":{"g":"hidden"}}}}}}}'::jsonb,
    0
  );
  if v->'a'->'b'->'c'->'d'->'e'->'f' <> to_jsonb('[depth limit]'::text) then
    raise exception 'depth bound failed: %', v;
  end if;

  -- Arrays are capped and marked when truncated.
  v := public._sanitize_log_detail(
    (select pg_catalog.jsonb_agg(to_jsonb(g)) from pg_catalog.generate_series(1, 51) g),
    0
  );
  if pg_catalog.jsonb_array_length(v) <> 51
     or v->50->>'_truncated' <> 'true' then
    raise exception 'array bound failed';
  end if;
end;
$$;
