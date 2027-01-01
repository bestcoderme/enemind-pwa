create index if not exists academic_directory_reviews_reviewer_idx
  on public.academic_directory_reviews (reviewer_id);
create index if not exists academic_directory_submissions_campus_idx
  on public.academic_directory_submissions (campus_id);
create index if not exists academic_directory_submissions_course_idx
  on public.academic_directory_submissions (course_id);
create index if not exists academic_directory_submissions_peer_reviewed_by_idx
  on public.academic_directory_submissions (peer_reviewed_by);

revoke all on function public.assign_enemind_work_id() from public, anon, authenticated, service_role;
revoke all on function public.rls_auto_enable() from public, anon, authenticated, service_role;
