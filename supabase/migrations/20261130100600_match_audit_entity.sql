-- Match pairing changes get their own audit entity. Kept in a separate
-- migration so the new enum value is committed before the trigger uses it.

alter type public.audit_entity add value if not exists 'match';
