-- Reference data. Six dohyos and three phases, reproducible from scratch.

insert into public.arenas (number, name) values
  (1, 'Dohyo 1'),
  (2, 'Dohyo 2'),
  (3, 'Dohyo 3'),
  (4, 'Dohyo 4'),
  (5, 'Dohyo 5'),
  (6, 'Dohyo 6');

insert into public.phases (key, name, sort_order) values
  ('phase_1', 'Phase 1', 1),
  ('group', 'Group phase', 2),
  ('knockout', 'Knockout', 3);
