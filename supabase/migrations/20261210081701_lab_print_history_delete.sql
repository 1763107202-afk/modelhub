-- Logical history removal keeps job identity, daily quota, notification and cleanup records intact.
alter table private.lab_print_jobs add column if not exists history_removed_at timestamptz;
alter table private.lab_print_jobs add column if not exists history_removed_by uuid;

create or replace function public.lab_print_delete_history(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid := auth.uid();
  j private.lab_print_jobs%rowtype;
begin
  if u is null or not private.lab_print_is_supervisor() then
    raise exception '仅主管理员可以删除打印记录' using errcode='42501';
  end if;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if not found then raise exception '打印记录不存在'; end if;
  if j.history_removed_at is not null then return jsonb_build_object('ok',true); end if;
  if j.finished_at is null or j.status not in ('completed','failed','unknown','expired','cancelled')
     or j.deleted_at is null or (j.storage_backend='qiniu' and j.cloud_cleanup is not true)
     or not (j.local_cleanup is true or (j.claimed_at is null and j.local_cleanup is null)) then
    raise exception '任务尚未结束或文件清理未确认，不能删除记录';
  end if;
  update private.lab_print_jobs set history_removed_at=now(),history_removed_by=u where id=p_id;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.lab_print_delete_history(uuid) from public,anon,authenticated;
grant execute on function public.lab_print_delete_history(uuid) to authenticated;

CREATE OR REPLACE FUNCTION public.lab_print_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  u uuid:=auth.uid();
  sup boolean;
  h private.lab_print_host_state%rowtype;
  online boolean;
  history jsonb;
begin
  if u is null or not exists(select 1 from public.profiles p where p.id=u) then
    raise exception '请登录实验室成员账号' using errcode='42501';
  end if;
  sup:=private.lab_print_is_supervisor();
  select * into h from private.lab_print_host_state where singleton;
  online:=coalesce(h.last_seen_at>=now()-interval '90 seconds',false);
  select coalesce(jsonb_agg(to_jsonb(j) order by j.created_at desc),'[]'::jsonb)
  into history
  from (
    select id,user_name,file_name,file_bytes,copies,duplex,color_print,status,
      created_at,finished_at,deleted_at,local_cleanup,cloud_cleanup,
      storage_backend,source_format,detail,notification_state,
      (sup and finished_at is not null and status in ('completed','failed','unknown','expired','cancelled') and deleted_at is not null and (storage_backend<>'qiniu' or cloud_cleanup is true) and (local_cleanup is true or (claimed_at is null and local_cleanup is null))) as can_delete
    from private.lab_print_jobs
    where history_removed_at is null and (user_id=u or sup)
    order by created_at desc limit 100
  ) j;
  return jsonb_build_object(
    'supervisor',sup,
    'authorized',private.lab_print_authorized(),
    'online',online,
    'accepting',private.lab_print_can_accept(h),
    'enabled',h.enabled,
    'worker_ready',h.worker_ready,
    'phase','qiniu',
    'storage_mode','qiniu',
    'device_confirmed',h.device_confirmed_at is not null,
    'paired',h.token_hash is not null,
    'queue_available',online and h.queue_available,
    'duplex',h.duplex,
    'color',h.color_supported,
    'printer_label',case when online then h.printer_label end,
    'host_label',case when sup then h.host_label end,
    'last_seen_at',h.last_seen_at,
    'history',history
  );
end $function$;
