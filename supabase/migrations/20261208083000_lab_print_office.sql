-- Allow PDF, Word and PowerPoint sources; the print host converts Office to PDF.
alter table private.lab_print_jobs
  add column source_format text not null default 'pdf';

alter table private.lab_print_jobs
  drop constraint if exists lab_print_jobs_qiniu_shape;

alter table private.lab_print_jobs
  add constraint lab_print_jobs_qiniu_shape check(
    storage_backend <> 'qiniu' or (
      object_key ~ '^lab-print/[0-9a-f-]{36}/[0-9a-f-]{36}\.(pdf|docx?|pptx?)$'
    )
  ),
  add constraint lab_print_jobs_source_format_check check(
    source_format in ('pdf','doc','docx','ppt','pptx')
  );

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
  source_format text;
begin
  if u is null or not private.lab_print_authorized() then
    raise exception '没有打印权限' using errcode='42501';
  end if;
  if p_id is null or p_name is null or length(p_name) not between 1 and 180
     or p_name !~* '\.(pdf|docx?|pptx?)$'
     or p_name ~ '[[:cntrl:]/\\]'
     or p_size is null or p_size not between 5 and 5242880
     or p_copies is null or p_copies not between 1 and 5
     or p_duplex is null or p_color is null
     or p_code is null or p_code !~ '^[0-9a-f]{12}$' then
    raise exception '仅支持 5 MiB 以内的 PDF、Word 或 PowerPoint 文件';
  end if;
  source_format:=lower((regexp_match(p_name,'\.([^.]+)$'))[1]);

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
    return jsonb_build_object(
      'ok',true,'id',j.id,'key',j.object_key,'status',j.status,
      'source_format',j.source_format
    );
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
  key:=format('lab-print/%s/%s.%s',u,p_id,source_format);
  insert into private.lab_print_jobs(
    id,user_id,user_name,file_name,file_bytes,copies,duplex,color_print,
    storage_backend,object_key,source_format,status,detail,upload_expires_at
  ) values(
    p_id,u,nm,p_name,p_size,p_copies,p_duplex,p_color,
    'qiniu',key,source_format,'uploading','等待七牛云上传',now()+interval '10 minutes'
  );
  return jsonb_build_object(
    'ok',true,'id',p_id,'key',key,'status','uploading','source_format',source_format
  );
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
begin
  if u is null or not private.lab_print_authorized() then
    raise exception '没有打印权限' using errcode='42501';
  end if;
  if p_id is null or p_key is null or p_size is null
     or p_size not between 5 and 5242880 then
    raise exception '七牛云文件参数无效';
  end if;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if not found or j.user_id<>u or j.storage_backend<>'qiniu'
     or j.object_key<>p_key then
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
    'source_format',j.source_format,'file_name',j.file_name,
    'copies',j.copies,'duplex',j.duplex,'color',j.color_print
  ));
end $$;

revoke all on function public.lab_print_claim_qiniu(text) from public,anon,authenticated;
grant execute on function public.lab_print_claim_qiniu(text) to anon,authenticated,service_role;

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
      storage_backend,source_format,detail,notification_state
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
