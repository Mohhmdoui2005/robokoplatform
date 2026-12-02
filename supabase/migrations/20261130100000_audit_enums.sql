-- Audit vocabulary for team and login management. Added in its own migration so
-- later migrations can use the new values after this file commits.

alter type public.audit_entity add value if not exists 'team';
alter type public.audit_entity add value if not exists 'account';

alter type public.audit_action add value if not exists 'delete';
alter type public.audit_action add value if not exists 'withdraw';
alter type public.audit_action add value if not exists 'disqualify';
alter type public.audit_action add value if not exists 'pin_reset';
