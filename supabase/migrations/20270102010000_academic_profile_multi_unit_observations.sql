create table if not exists public.academic_profile_observations (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text not null,
  contributor_role text not null check (contributor_role in ('student','worker')),
  university_id uuid not null references public.universities(id) on delete cascade,
  faculty_id uuid references public.university_faculties(id) on delete set null,
  course_id uuid not null references public.academic_courses(id) on delete cascade,
  year_of_study integer not null check (year_of_study between 1 and 12),
  semester integer not null check (semester between 1 and 4),
  created_at timestamptz not null default now()
);
create index if not exists academic_profile_observations_course_idx on public.academic_profile_observations(course_id, year_of_study, semester);
create index if not exists academic_profile_observations_uid_idx on public.academic_profile_observations(firebase_uid, created_at desc);

create table if not exists public.academic_unit_observations (
  id uuid primary key default gen_random_uuid(),
  observation_id uuid not null references public.academic_profile_observations(id) on delete cascade,
  unit_code text not null,
  unit_name text not null,
  matched_unit_id uuid references public.academic_units(id) on delete set null,
  match_status text not null default 'needs_review' check (match_status in ('matched','needs_review')),
  created_at timestamptz not null default now()
);
create index if not exists academic_unit_observations_observation_idx on public.academic_unit_observations(observation_id);
create index if not exists academic_unit_observations_code_idx on public.academic_unit_observations(unit_code);

alter table public.academic_profile_observations enable row level security;
alter table public.academic_unit_observations enable row level security;
revoke all on public.academic_profile_observations from anon, authenticated;
revoke all on public.academic_unit_observations from anon, authenticated;
grant all on public.academic_profile_observations to service_role;
grant all on public.academic_unit_observations to service_role;
