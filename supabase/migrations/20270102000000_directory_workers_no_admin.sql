-- Institution-level academic directory workforce.
-- Five paid, independent workers can bootstrap and maintain each institution's
-- campus, faculty, department and course catalogue. Course workers verify units.
create table if not exists public.university_directory_worker_slots (
 id uuid primary key default gen_random_uuid(),
 university_id uuid not null references public.universities(id) on delete cascade,
 worker_id uuid not null references public.worker_profiles(id) on delete cascade,
 slot_number integer,
 status text not null default 'waitlisted' check (status in ('active','waitlisted','inactive')),
 applied_at timestamptz not null default now(),
 assigned_at timestamptz,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint university_directory_worker_slots_slot_check check (slot_number is null or slot_number between 1 and 5),
 constraint university_directory_worker_slots_worker_unique unique (university_id,worker_id)
);
create unique index if not exists university_directory_worker_slots_active_slot_unique
 on public.university_directory_worker_slots(university_id,slot_number)
 where status='active' and slot_number is not null;
create index if not exists university_directory_worker_slots_worker_idx
 on public.university_directory_worker_slots(worker_id,status);
alter table public.university_directory_worker_slots enable row level security;
revoke all on public.university_directory_worker_slots from anon,authenticated;
grant all on public.university_directory_worker_slots to service_role;

-- Remove the obsolete institution approval stage. Publication is peer-verified.
alter table public.academic_directory_submissions drop constraint if exists academic_directory_submissions_status_check;
alter table public.academic_directory_submissions add constraint academic_directory_submissions_status_check
 check (status in ('pending_peer_review','revision_requested','rejected','approved'));
alter table public.academic_directory_submissions drop column if exists institution_approved_by;
alter table public.academic_directory_submissions drop column if exists institution_approved_at;
alter table public.academic_directory_submissions drop column if exists institution_feedback;
drop table if exists public.university_directory_approvers;
