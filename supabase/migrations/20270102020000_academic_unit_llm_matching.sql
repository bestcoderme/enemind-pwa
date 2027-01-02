alter table public.academic_unit_observations
  add column if not exists match_method text not null default 'unmatched'
  check (match_method in ('exact_code','exact_name','llm_semantic','pending_duplicate','new_proposal'));
