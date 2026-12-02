-- Audit vocabulary for the knockout bracket. Kept in its own migration so the
-- new enum values are committed before later migrations use them.

alter type public.audit_entity add value if not exists 'knockout_bracket';
alter type public.audit_entity add value if not exists 'knockout_slot';
alter type public.audit_action add value if not exists 'slot_changed';
alter type public.audit_action add value if not exists 'bracket_locked';
