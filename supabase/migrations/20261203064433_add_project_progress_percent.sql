begin;

alter table public.projects
  add column progress_percent smallint
  constraint projects_progress_percent_range check (progress_percent between 0 and 100);

create function public.get_project_directory_v3()
returns setof jsonb
language sql
stable
security invoker
set search_path = ''
as $function$
  select (to_jsonb(directory) - 'ordinality')
         || jsonb_build_object('progress_percent', project.progress_percent)
  from public.get_project_directory_v2() with ordinality as directory
  join public.projects as project on project.id = directory.id
  order by directory.ordinality;
$function$;

create function public.save_project_v3(
  p_id uuid,
  p_name text,
  p_project_type text,
  p_project_mode text,
  p_description text,
  p_stage text,
  p_status text,
  p_member_ids uuid[],
  p_pending_member_names text[],
  p_progress_percent integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  project_id uuid;
begin
  if (select auth.uid()) is null then
    raise exception '请先登录';
  end if;
  if p_progress_percent < 0 or p_progress_percent > 100 then
    raise exception '项目完成度须为 0 到 100 之间的整数';
  end if;

  -- The existing write function validates the project and checks edit permissions.
  project_id := public.save_project_v2(
    p_id, p_name, p_project_type, p_project_mode, p_description,
    p_stage, p_status, p_member_ids, p_pending_member_names
  );

  update public.projects
    set progress_percent = case when p_status = 'completed' then 100 else p_progress_percent end
    where id = project_id;

  return project_id;
end;
$function$;

revoke execute on function public.get_project_directory_v3() from public, anon;
grant execute on function public.get_project_directory_v3() to authenticated;
revoke execute on function public.save_project_v3(uuid, text, text, text, text, text, text, uuid[], text[], integer)
  from public, anon;
grant execute on function public.save_project_v3(uuid, text, text, text, text, text, text, uuid[], text[], integer)
  to authenticated;

commit;
