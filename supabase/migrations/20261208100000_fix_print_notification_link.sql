-- Keep print notifications on the active GitHub Pages origin. The previous
-- custom domain no longer resolves and is rejected by the QQ notifier.
create or replace function private.lab_print_notify(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare
  j private.lab_print_jobs%rowtype;
  title text;
  message text;
  r record;
  has_user boolean:=false;
begin
  select * into j from private.lab_print_jobs where id=p_id and finished_at is not null;
  if not found then return; end if;
  title:=case j.status
    when 'completed' then '打印队列报告完成'
    when 'failed' then '打印任务失败'
    when 'unknown' then '打印结果待人工核对'
    when 'expired' then '打印任务超时'
    else '打印任务已取消'
  end;
  message:=title||'。文件：'||j.file_name||'；份数：'||j.copies||'。'
    ||coalesce(j.detail,'')||'。'
    ||case
        when coalesce(j.cloud_cleanup,false) then '云端临时文件已删除。'
        when j.storage_backend='qiniu' then '七牛云临时文件等待自动清理。'
        else ''
      end
    ||case
        when j.local_cleanup is true then '主机已报告本地清理。'
        when j.local_cleanup is false then '主机文件清理待核对。'
        else ''
      end;
  for r in
    select b.member_id
    from public.qq_member_bindings b
    join public.profiles p on p.id=b.member_id
    where b.consent_private and b.verified_at is not null
      and (b.member_id=j.user_id or (j.status in ('failed','unknown') and p.role='super_admin'))
  loop
    insert into public.qq_notification_outbox(
      event_key,target,recipient_id,title,body,link
    ) values(
      'lab-print:'||j.id||':'||r.member_id,
      'qq_private',
      r.member_id,
      title,
      case when r.member_id=j.user_id then message
           else title||'；请在打印中心核查任务 '||j.id||'。' end,
      'https://1763107202-afk.github.io/modelhub/print-center.html'
    ) on conflict(event_key) do nothing;
    if r.member_id=j.user_id then has_user:=true; end if;
  end loop;
  update private.lab_print_jobs
  set notification_state=case when has_user then 'queued' else 'no_binding' end
  where id=j.id;
exception when others then
  update private.lab_print_jobs set notification_state='retry' where id=p_id;
end $$;

revoke all on function private.lab_print_notify(uuid)
  from public,anon,authenticated;
