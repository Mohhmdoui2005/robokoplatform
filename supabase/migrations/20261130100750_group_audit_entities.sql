-- Audit vocabulary for group phase operations.

alter type public.audit_entity add value if not exists 'group';
alter type public.audit_entity add value if not exists 'group_member';
alter type public.audit_entity add value if not exists 'group_draw';
alter type public.audit_action add value if not exists 'group_draw_locked';
alter type public.audit_action add value if not exists 'group_draw_cleared';
