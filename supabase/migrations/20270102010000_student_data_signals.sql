create table if not exists public.student_data_signals (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text not null,
  event_type text not null check (event_type in ('institution_selected','course_selected','unit_searched','library_search','directory_request_submitted','resource_contributed')),
  university_id uuid references public.universities(id) on delete set null,
  course_id uuid references public.academic_courses(id) on delete set null,
  unit_code text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists student_data_signals_uid_created_idx on public.student_data_signals(firebase_uid, created_at desc);
create index if not exists student_data_signals_course_idx on public.student_data_signals(course_id, created_at desc);
alter table public.student_data_signals enable row level security;
revoke all on public.student_data_signals from anon, authenticated;
grant all on public.student_data_signals to service_role;
