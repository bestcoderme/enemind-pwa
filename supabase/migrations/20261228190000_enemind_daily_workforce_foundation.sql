-- ENEMIND daily workforce foundation
-- Additive schema: preserves the existing digital-products and daily-task data.

create sequence if not exists public.enemind_work_id_seq start 100001;

create table if not exists public.worker_profiles (
  id uuid primary key default gen_random_uuid(),
  firebase_uid text not null unique,
  work_id text unique,
  full_name text not null,
  email text not null,
  phone text not null,
  country text not null,
  account_status text not null default 'active' check (account_status in ('active','suspended')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.assign_enemind_work_id()
returns trigger language plpgsql security definer set search_path = public
as $$
begin
  if new.work_id is null then
    new.work_id := 'ENM-W' || lpad(nextval('public.enemind_work_id_seq')::text, 6, '0');
  end if;
  return new;
end;
$$;

drop trigger if exists worker_profiles_assign_work_id on public.worker_profiles;
create trigger worker_profiles_assign_work_id
before insert on public.worker_profiles
for each row execute function public.assign_enemind_work_id();

create table if not exists public.worker_levels (
  level integer primary key check (level between 1 and 6),
  name text not null,
  fee_kes numeric(10,2),
  fee_usd numeric(10,2),
  is_available boolean not null default true,
  created_at timestamptz not null default now(),
  check ((fee_kes is null or fee_kes >= 0) and (fee_usd is null or fee_usd >= 0))
);

insert into public.worker_levels(level,name,fee_kes,fee_usd) values
(1,'Beginner Worker',500,5),
(2,'Digital & Spreadsheet Assistant',null,null),
(3,'Research & Data Collection Officer',null,null),
(4,'Data Management & Reporting Specialist',null,null),
(5,'Python & Automation Specialist',null,null),
(6,'Advanced Data Intelligence Specialist',null,null)
on conflict (level) do update set name=excluded.name;

create table if not exists public.worker_enrollments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.worker_profiles(id) on delete cascade,
  level integer not null references public.worker_levels(level),
  status text not null default 'pending_payment' check (status in ('pending_payment','active','training','assessment_pending','qualified','suspended')),
  payment_currency text not null check (payment_currency in ('KES','USD')),
  payment_amount numeric(10,2) not null check (payment_amount > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(worker_id,level)
);

alter table public.work_tasks
  add column if not exists required_level integer not null default 1 references public.worker_levels(level),
  add column if not exists worker_slots integer check (worker_slots is null or worker_slots > 0);

create table if not exists public.work_applications (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.work_tasks(id) on delete cascade,
  worker_id uuid not null references public.worker_profiles(id) on delete cascade,
  status text not null default 'applied' check (status in ('applied','selected','rejected','withdrawn')),
  cover_note text,
  applied_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique(task_id,worker_id)
);

create table if not exists public.work_submissions (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null unique references public.work_applications(id) on delete cascade,
  worker_id uuid not null references public.worker_profiles(id) on delete cascade,
  submission_text text,
  attachment_url text,
  status text not null default 'submitted' check (status in ('submitted','revision_requested','approved','rejected')),
  admin_feedback text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz
);

create table if not exists public.worker_payments (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid not null references public.worker_profiles(id) on delete cascade,
  enrollment_id uuid references public.worker_enrollments(id) on delete set null,
  application_id uuid references public.work_applications(id) on delete set null,
  purpose text not null check (purpose in ('level_fee','task_payout')),
  provider text not null default 'paystack',
  provider_reference text unique,
  amount numeric(12,2) not null check (amount > 0),
  currency text not null check (currency in ('KES','USD')),
  status text not null default 'pending' check (status in ('pending','successful','failed','reversed')),
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  check ((purpose='level_fee' and enrollment_id is not null) or (purpose='task_payout' and application_id is not null))
);

create index if not exists worker_profiles_work_id_idx on public.worker_profiles(work_id);
create index if not exists worker_enrollments_worker_status_idx on public.worker_enrollments(worker_id,status);
create index if not exists work_tasks_public_daily_idx on public.work_tasks(status,created_at desc);
create index if not exists work_applications_task_status_idx on public.work_applications(task_id,status);
create index if not exists work_submissions_status_idx on public.work_submissions(status,submitted_at desc);

alter table public.worker_profiles enable row level security;
alter table public.worker_levels enable row level security;
alter table public.worker_enrollments enable row level security;
alter table public.work_applications enable row level security;
alter table public.work_submissions enable row level security;
alter table public.worker_payments enable row level security;

revoke all on public.worker_profiles, public.worker_levels, public.worker_enrollments, public.work_applications, public.work_submissions, public.worker_payments from anon, authenticated;
grant select on public.worker_levels to anon, authenticated;
