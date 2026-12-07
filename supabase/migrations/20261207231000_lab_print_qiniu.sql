-- Keep PDF bytes on Qiniu. Supabase stores only queue metadata and leases.
alter table private.lab_print_jobs
  add column storage_backend text not null default 'supabase',
  add column object_key text,
  add column upload_expires_at timestamptz,
  add column cloud_cleanup boolean,
  add column cleanup_lease_until timestamptz;

alter table private.lab_print_jobs
  drop constraint if exists lab_print_jobs_status_check,
  drop constraint if exists lab_print_jobs_check,
  drop constraint if exists lab_print_jobs_check1;

alter table private.lab_print_jobs
  add constraint lab_print_jobs_status_check check(
    status in ('uploading','queued','claimed','completed','failed','unknown','expired','cancelled')
  ),
  add constraint lab_print_jobs_active_shape check(
    (status in ('uploading','queued','claimed')) = (finished_at is null)
  ),
  add constraint lab_print_jobs_cleanup_shape check(
    finished_at is not null or deleted_at is null
  ),
  add constraint lab_print_jobs_storage_backend_check check(
    storage_backend in ('supabase','qiniu')
  ),
  add constraint lab_print_jobs_qiniu_shape check(
    storage_backend <> 'qiniu' or (
      object_key ~ '^lab-print/[0-9a-f-]{36}/[0-9a-f-]{36}'
      and right(object_key,4)='.pdf'
    )
  );

update private.lab_print_jobs
set cloud_cleanup=true
where finished_at is not null and storage_backend='supabase';

comment on column private.lab_print_jobs.storage_backend is
  'supabase: legacy base64 payload; qiniu: PDF body stays in Qiniu.';
comment on column private.lab_print_jobs.object_key is
  'Private Qiniu object key. Never expose a permanent public URL.';

create or replace function public.lab_print_prepare_qiniu(
  p_id uuid,
  p_name text,
  p_size integer,
  p_copies integer,
  p_duplex boolean,
  p_color boolean,
  p_code text
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  h private.lab_print_host_state%rowtype;
  j private.lab_print_jobs%rowtype;
  nm text;
  key text;
begin
  if u is null or not private.lab_print_authorized() then
    raise exception '没有打印权限' using errcode='42501';
  end if;
  if p_id is null or p_name is null or length(p_name) not between 1 and 180
     or p_name !~* '\.pdf$' or p_name ~ '[[:cntrl:]/\\]'
     or p_size is null or p_size not between 5 and 5242880
     or p_copies is null or p_copies not between 1 and 5
     or p_duplex is null or p_color is null
     or p_code is null or p_code !~ '^[0-9a-f]{12}$' then
    raise exception '文件或打印参数不符合要求';
  end if;

  select * into h from private.lab_print_host_state where singleton for update;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if found then
    if j.user_id<>u or j.file_name<>p_name or j.file_bytes<>p_size
       or j.copies<>p_copies or j.duplex<>p_duplex or j.color_print<>p_color
       or j.storage_backend<>'qiniu' then
      raise exception '任务编号冲突';
    end if;
    if j.status not in ('uploading','queued','claimed') then
      raise exception '该任务已经结束，请重新选择文件';
    end if;
    if j.status='uploading' then
      if not private.lab_print_can_accept(h) then
        raise exception '打印主机离线或服务未启用';
      end if;
      if h.onsite_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_code,'UTF8')) then
        raise exception '现场打印码无效或已过期' using errcode='42501';
      end if;
    end if;
    return jsonb_build_object('ok',true,'id',j.id,'key',j.object_key,'status',j.status);
  end if;

  if not private.lab_print_can_accept(h) then
    raise exception '打印主机离线或服务未启用';
  end if;
  if h.onsite_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_code,'UTF8')) then
    raise exception '现场打印码无效或已过期' using errcode='42501';
  end if;
  if (p_duplex and not h.duplex) or (p_color and not h.color_supported) then
    raise exception '打印机不支持此设置';
  end if;
  if (select count(*) from private.lab_print_jobs
      where status in ('uploading','queued','claimed'))>=10
     or (select count(*) from private.lab_print_jobs
         where user_id=u and status in ('uploading','queued','claimed'))>=2 then
    raise exception '打印队列已满，请稍后再提交';
  end if;
  if (select count(*) from private.lab_print_jobs
      where user_id=u and created_at>=now()-interval '1 day')>=20 then
    raise exception '达到每日任务上限';
  end if;

  select coalesce(nullif(btrim(full_name),''),'实验室成员')
  into nm from public.profiles where id=u;
  key:=format('lab-print/%s/%s.pdf',u,p_id);
  insert into private.lab_print_jobs(
    id,user_id,user_name,file_name,file_bytes,copies,duplex,color_print,
    storage_backend,object_key,status,detail,upload_expires_at
  ) values(
    p_id,u,nm,p_name,p_size,p_copies,p_duplex,p_color,
    'qiniu',key,'uploading','等待七牛云上传',now()+interval '10 minutes'
  );
  return jsonb_build_object('ok',true,'id',p_id,'key',key,'status','uploading');
end $$;

revoke all on function public.lab_print_prepare_qiniu(uuid,text,integer,integer,boolean,boolean,text)
  from public,anon;
grant execute on function public.lab_print_prepare_qiniu(uuid,text,integer,integer,boolean,boolean,text)
  to authenticated;

create or replace function public.lab_print_commit_qiniu(
  p_id uuid,
  p_key text,
  p_size integer
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  j private.lab_print_jobs%rowtype;
  expected text;
begin
  if u is null or not private.lab_print_authorized() then
    raise exception '没有打印权限' using errcode='42501';
  end if;
  expected:=format('lab-print/%s/%s.pdf',u,p_id);
  if p_id is null or p_key is distinct from expected
     or p_size is null or p_size not between 5 and 5242880 then
    raise exception '七牛云文件参数无效';
  end if;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if not found or j.user_id<>u or j.storage_backend<>'qiniu' or j.object_key<>p_key then
    raise exception '打印任务不存在';
  end if;
  if j.status in ('queued','claimed') then
    return jsonb_build_object('ok',true,'id',j.id,'status',j.status);
  end if;
  if j.status<>'uploading' then
    raise exception '任务已经结束或正在处理中';
  end if;
  if p_size<>j.file_bytes then
    raise exception '七牛云文件大小与提交参数不一致';
  end if;
  update private.lab_print_jobs
  set status='queued',upload_expires_at=null,detail=null
  where id=j.id;
  return jsonb_build_object('ok',true,'id',j.id,'status','queued');
end $$;

revoke all on function public.lab_print_commit_qiniu(uuid,text,integer)
  from public,anon;
grant execute on function public.lab_print_commit_qiniu(uuid,text,integer)
  to authenticated;

create or replace function public.lab_print_cancel_qiniu(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  j private.lab_print_jobs%rowtype;
begin
  if u is null then raise exception '请登录' using errcode='42501'; end if;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if not found or (j.user_id<>u and not private.lab_print_is_supervisor()) then
    raise exception '没有取消权限' using errcode='42501';
  end if;
  if j.storage_backend<>'qiniu' then raise exception '不是七牛云打印任务'; end if;
  if j.status in ('uploading','queued') then
    update private.lab_print_jobs
    set status='cancelled',detail='已取消打印任务',finished_at=now(),
        deleted_at=null,cloud_cleanup=false,cleanup_lease_until=null
    where id=j.id;
    perform private.lab_print_notify(j.id);
    return jsonb_build_object('ok',true,'id',j.id,'key',j.object_key,'status','cancelled');
  end if;
  if j.finished_at is not null and coalesce(j.cloud_cleanup,false)=false then
    return jsonb_build_object('ok',true,'id',j.id,'key',j.object_key,'status',j.status);
  end if;
  raise exception '当前任务不能取消';
end $$;

revoke all on function public.lab_print_cancel_qiniu(uuid) from public,anon;
grant execute on function public.lab_print_cancel_qiniu(uuid) to authenticated;

create or replace function public.lab_print_qiniu_mark_cleaned(
  p_id uuid,
  p_cleaned boolean
) returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  u uuid:=auth.uid();
  j private.lab_print_jobs%rowtype;
begin
  if u is null then raise exception '请登录' using errcode='42501'; end if;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if not found or (j.user_id<>u and not private.lab_print_is_supervisor()) then
    raise exception '没有清理权限' using errcode='42501';
  end if;
  if j.storage_backend<>'qiniu' or j.finished_at is null then
    raise exception '任务尚未结束';
  end if;
  update private.lab_print_jobs
  set cloud_cleanup=p_cleaned,
      deleted_at=case when p_cleaned then now() else deleted_at end,
      cleanup_lease_until=null
  where id=j.id;
  return jsonb_build_object('ok',true,'id',j.id,'cleaned',p_cleaned);
end $$;

revoke all on function public.lab_print_qiniu_mark_cleaned(uuid,boolean) from public,anon;
grant execute on function public.lab_print_qiniu_mark_cleaned(uuid,boolean) to authenticated;

create or replace function public.lab_print_claim_qiniu(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  h private.lab_print_host_state%rowtype;
  j private.lab_print_jobs%rowtype;
begin
  select * into h from private.lab_print_host_state where singleton for update;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$'
     or h.token_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')) then
    raise exception '连接凭据无效' using errcode='42501';
  end if;
  if not private.lab_print_can_accept(h)
     or exists(select 1 from private.lab_print_jobs where status='claimed') then
    return jsonb_build_object('job',null);
  end if;
  select * into j
  from private.lab_print_jobs
  where status='queued' and storage_backend='qiniu' and object_key is not null
    and created_at>now()-interval '15 minutes'
  order by created_at,id
  limit 1
  for update skip locked;
  if not found then return jsonb_build_object('job',null); end if;
  update private.lab_print_jobs
  set status='claimed',claimed_at=now(),lease_id=gen_random_uuid(),
      lease_until=now()+interval '30 minutes'
  where id=j.id
  returning * into j;
  return jsonb_build_object('job',jsonb_build_object(
    'id',j.id,'lease',j.lease_id,'object_key',j.object_key,
    'copies',j.copies,'duplex',j.duplex,'color',j.color_print
  ));
end $$;

revoke all on function public.lab_print_claim_qiniu(text) from public,anon,authenticated;
grant execute on function public.lab_print_claim_qiniu(text) to anon,authenticated;

create or replace function public.lab_print_claim(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  h private.lab_print_host_state%rowtype;
  j private.lab_print_jobs%rowtype;
  b bytea;
begin
  select * into h from private.lab_print_host_state where singleton for update;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$'
     or h.token_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')) then
    raise exception '连接凭据无效' using errcode='42501';
  end if;
  if not private.lab_print_can_accept(h)
     or exists(select 1 from private.lab_print_jobs where status='claimed') then
    return jsonb_build_object('job',null);
  end if;
  select * into j
  from private.lab_print_jobs
  where status='queued' and storage_backend='supabase'
    and created_at>now()-interval '15 minutes'
  order by created_at,id
  limit 1
  for update skip locked;
  if not found then return jsonb_build_object('job',null); end if;
  select data into b from private.lab_print_payloads where job_id=j.id;
  if not found then raise exception '任务文件不存在'; end if;
  update private.lab_print_jobs
  set status='claimed',claimed_at=now(),lease_id=gen_random_uuid(),
      lease_until=now()+interval '30 minutes'
  where id=j.id
  returning * into j;
  return jsonb_build_object('job',jsonb_build_object(
    'id',j.id,'lease',j.lease_id,'file',pg_catalog.encode(b,'base64'),
    'copies',j.copies,'duplex',j.duplex,'color',j.color_print
  ));
end $$;

revoke all on function public.lab_print_claim(text) from public,anon,authenticated;
grant execute on function public.lab_print_claim(text) to anon,authenticated;

create or replace function public.lab_print_qiniu_cleanup_claim(p_token text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  j private.lab_print_jobs%rowtype;
  items jsonb:='[]'::jsonb;
begin
  if not private.lab_print_check_token(p_token) then
    raise exception '连接凭据无效' using errcode='42501';
  end if;
  for j in
    select * from private.lab_print_jobs
    where storage_backend='qiniu' and finished_at is not null
      and coalesce(cloud_cleanup,false)=false and object_key is not null
      and (cleanup_lease_until is null or cleanup_lease_until<=now())
    order by finished_at
    limit 10
    for update skip locked
  loop
    update private.lab_print_jobs
    set cleanup_lease_until=now()+interval '5 minutes'
    where id=j.id;
    items:=items||jsonb_build_array(jsonb_build_object('id',j.id,'object_key',j.object_key));
  end loop;
  return items;
end $$;

revoke all on function public.lab_print_qiniu_cleanup_claim(text)
  from public,anon,authenticated;
grant execute on function public.lab_print_qiniu_cleanup_claim(text)
  to anon,authenticated;

create or replace function public.lab_print_qiniu_cleanup_done(
  p_token text,
  p_id uuid,
  p_cleaned boolean
) returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if not private.lab_print_check_token(p_token) then
    raise exception '连接凭据无效' using errcode='42501';
  end if;
  if p_id is null or p_cleaned is null then raise exception '清理参数无效'; end if;
  update private.lab_print_jobs
  set cloud_cleanup=p_cleaned,
      deleted_at=case when p_cleaned then now() else deleted_at end,
      cleanup_lease_until=case when p_cleaned then null else now()+interval '5 minutes' end
  where id=p_id and storage_backend='qiniu' and finished_at is not null;
  return jsonb_build_object('ok',found);
end $$;

revoke all on function public.lab_print_qiniu_cleanup_done(text,uuid,boolean)
  from public,anon,authenticated;
grant execute on function public.lab_print_qiniu_cleanup_done(text,uuid,boolean)
  to anon,authenticated;

create or replace function public.lab_print_cancel(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  j private.lab_print_jobs%rowtype;
begin
  if auth.uid() is null then raise exception '请登录' using errcode='42501'; end if;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if not found or (j.user_id<>auth.uid() and not private.lab_print_is_supervisor()) then
    raise exception '没有取消权限' using errcode='42501';
  end if;
  if j.storage_backend='qiniu' then raise exception '请使用七牛云打印清理接口'; end if;
  if j.status<>'queued' then raise exception '只能取消未领取任务'; end if;
  perform private.lab_print_end(j.id,'cancelled','已取消未领取任务',null);
  return jsonb_build_object('ok',true);
end $$;

revoke all on function public.lab_print_cancel(uuid) from public,anon;
grant execute on function public.lab_print_cancel(uuid) to authenticated;

create or replace function private.lab_print_end(
  p_id uuid,
  p_status text,
  p_detail text,
  p_cleanup boolean
) returns void language plpgsql security definer set search_path='' as $$
declare
  backend text;
begin
  select storage_backend into backend
  from private.lab_print_jobs where id=p_id for update;
  delete from private.lab_print_payloads where job_id=p_id;
  update private.lab_print_jobs
  set status=p_status,detail=left(p_detail,300),local_cleanup=p_cleanup,
      finished_at=now(),
      cloud_cleanup=(backend='supabase'),
      deleted_at=case when backend='supabase' then now() else null end,
      cleanup_lease_until=null
  where id=p_id and status in ('uploading','queued','claimed');
  if found then perform private.lab_print_notify(p_id); end if;
end $$;

revoke all on function private.lab_print_end(uuid,text,text,boolean)
  from public,anon,authenticated;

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
      'https://jxcxsys.rqez.cn/print-center.html'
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

create or replace function public.lab_print_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
      storage_backend,detail,notification_state
    from private.lab_print_jobs
    where user_id=u or sup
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
end $$;

revoke all on function public.lab_print_status() from public,anon;
grant execute on function public.lab_print_status() to authenticated;

create or replace function private.lab_print_expire()
returns void language plpgsql security definer set search_path='' as $$
declare
  j record;
begin
  for j in
    select id,status
    from private.lab_print_jobs
    where (
        status='uploading' and upload_expires_at<=now()
      )
      or (
        status='queued' and created_at<=now()-interval '15 minutes'
      )
      or (
        status='claimed' and lease_until<=now()
      )
    for update skip locked
  loop
    perform private.lab_print_end(
      j.id,
      case when j.status in ('queued','uploading') then 'expired' else 'unknown' end,
      case
        when j.status='uploading' then '七牛云上传超时，临时文件将自动清理'
        when j.status='queued' then '等待打印超时'
        else '主机结果未回传，禁止自动重打，请人工核对'
      end,
      null
    );
  end loop;
  for j in
    select id from private.lab_print_jobs
    where finished_at is not null and notification_state='retry'
    limit 50
    for update skip locked
  loop
    perform private.lab_print_notify(j.id);
  end loop;
end $$;

revoke all on function private.lab_print_expire() from public,anon,authenticated;
