alter table public.academic_unit_observations
  add column if not exists match_confidence numeric(4,3),
  add column if not exists match_reason text;
