create schema if not exists enemind_private;
revoke all on schema enemind_private from public, anon, authenticated;

create or replace function enemind_private.promote_waitlisted_worker()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, enemind_private
as $$
declare
  v_slot integer;
  v_waiting_id uuid;
  v_worker_id uuid;
begin
  if tg_table_name = 'university_directory_worker_slots' then
    if old.status <> 'active' or new.status = 'active' then
      return new;
    end if;

    perform pg_advisory_xact_lock(hashtextextended(new.university_id::text, 0));

    select gs.slot
      into v_slot
      from generate_series(1, 5) as gs(slot)
     where not exists (
       select 1
         from public.university_directory_worker_slots active_slot
        where active_slot.university_id = new.university_id
          and active_slot.slot_number = gs.slot
          and active_slot.status = 'active'
     )
     order by gs.slot
     limit 1;

    if v_slot is null then
      return new;
    end if;

    select waiting.id
      into v_waiting_id
      from public.university_directory_worker_slots waiting
      join public.worker_profiles wp on wp.id = waiting.worker_id
      join public.library_worker_memberships membership
        on membership.worker_id = waiting.worker_id
       and membership.status = 'active'
     where waiting.university_id = new.university_id
       and waiting.status = 'waitlisted'
       and wp.account_status = 'active'
     order by waiting.applied_at, waiting.created_at
     for update of waiting skip locked
     limit 1;

    if v_waiting_id is not null then
      update public.university_directory_worker_slots
         set status = 'active',
             slot_number = v_slot,
             assigned_at = now(),
             updated_at = now()
       where id = v_waiting_id
         and status = 'waitlisted';
    end if;

    return new;
  end if;

  if tg_table_name = 'course_worker_slots' then
    if old.status <> 'active' or new.status = 'active' then
      return new;
    end if;

    perform pg_advisory_xact_lock(hashtextextended(new.course_id::text, 1));

    select gs.slot
      into v_slot
      from generate_series(1, 5) as gs(slot)
     where not exists (
       select 1
         from public.course_worker_slots active_slot
        where active_slot.course_id = new.course_id
          and active_slot.slot_number = gs.slot
          and active_slot.status = 'active'
     )
     order by gs.slot
     limit 1;

    if v_slot is null then
      return new;
    end if;

    select application.id, application.worker_id
      into v_waiting_id, v_worker_id
      from public.course_worker_applications application
      join public.worker_profiles wp on wp.id = application.worker_id
      join public.library_worker_memberships membership
        on membership.worker_id = application.worker_id
       and membership.status = 'active'
     where application.course_id = new.course_id
       and application.status = 'waitlisted'
       and wp.account_status = 'active'
     order by application.created_at
     for update of application skip locked
     limit 1;

    if v_waiting_id is not null then
      insert into public.course_worker_slots
        (course_id, worker_id, slot_number, status)
      values
        (new.course_id, v_worker_id, v_slot, 'active');

      update public.course_worker_applications
         set status = 'approved',
             reviewed_at = now()
       where id = v_waiting_id
         and status = 'waitlisted';
    end if;

    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists promote_university_directory_waitlist on public.university_directory_worker_slots;
create trigger promote_university_directory_waitlist
after update of status on public.university_directory_worker_slots
for each row
when (old.status = 'active' and new.status <> 'active')
execute function enemind_private.promote_waitlisted_worker();

drop trigger if exists promote_course_worker_waitlist on public.course_worker_slots;
create trigger promote_course_worker_waitlist
after update of status on public.course_worker_slots
for each row
when (old.status = 'active' and new.status <> 'active')
execute function enemind_private.promote_waitlisted_worker();

revoke all on function enemind_private.promote_waitlisted_worker() from public, anon, authenticated;
