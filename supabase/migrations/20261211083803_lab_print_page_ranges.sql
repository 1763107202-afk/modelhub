alter table private.lab_print_jobs add column if not exists page_range text not null default '';
alter table private.lab_print_jobs add constraint lab_print_page_range_format check (length(page_range)<=160 and (page_range='' or page_range ~ '^[1-9][0-9]{0,4}(-[1-9][0-9]{0,4})?(,[1-9][0-9]{0,4}(-[1-9][0-9]{0,4})?)*$'));
alter table private.lab_print_host_state add column if not exists range_worker_seen_at timestamptz;
alter table private.lab_print_host_state add column if not exists range_worker_token_hash bytea;
CREATE OR REPLACE FUNCTION public.lab_print_prepare_qiniu_v2(p_id uuid, p_name text, p_size integer, p_copies integer, p_duplex boolean, p_color boolean, p_code text, p_page_range text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
     or p_size is null or p_size not between 5 and 104857600
     or p_copies is null or p_copies not between 1 and 5
     or p_duplex is null or p_color is null then
    raise exception '仅支持 100 MiB 以内的 PDF、Word 或 PowerPoint 文件';
  end if;
  source_format:=lower((regexp_match(p_name,'\.([^.]+)$'))[1]);

  if p_page_range is null or length(p_page_range)>160 then
    raise exception '页码格式无效';
  end if;
  if p_page_range<>'' and p_page_range !~ '^[1-9][0-9]{0,4}(-[1-9][0-9]{0,4})?(,[1-9][0-9]{0,4}(-[1-9][0-9]{0,4})?)*$' then
    raise exception '页码格式无效';
  end if;
  select * into h from private.lab_print_host_state where singleton for update;
  select * into j from private.lab_print_jobs where id=p_id for update;
  if found then
    if j.user_id<>u or j.file_name<>p_name or j.file_bytes<>p_size
       or j.copies<>p_copies or j.duplex<>p_duplex or j.color_print<>p_color
       or j.storage_backend<>'qiniu' or j.page_range<>p_page_range then
      raise exception '任务编号冲突';
    end if;
    if j.status not in ('uploading','queued','claimed') then
      raise exception '该任务已经结束，请重新选择文件';
    end if;
    if j.status='uploading' and not private.lab_print_can_accept(h) then
      raise exception '打印主机离线或服务未启用';
    end if;
    return jsonb_build_object(
      'ok',true,'id',j.id,'key',j.object_key,'status',j.status,
      'source_format',j.source_format
    );
  end if;

  if not private.lab_print_can_accept(h) then
    raise exception '打印主机离线或服务未启用';
  end if;
  if p_page_range<>'' then
    if h.range_worker_seen_at is null or h.range_worker_seen_at<now()-interval '120 seconds' or h.range_worker_token_hash is distinct from h.token_hash then
      raise exception '打印主机尚未支持指定页码';
    end if;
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
    storage_backend,object_key,source_format,status,detail,upload_expires_at,page_range
  ) values(
    p_id,u,nm,p_name,p_size,p_copies,p_duplex,p_color,
    'qiniu',key,source_format,'uploading','等待七牛云上传',now()+interval '10 minutes',p_page_range
  );
  return jsonb_build_object(
    'ok',true,'id',p_id,'key',key,'status','uploading','source_format',source_format
  );
end $function$;
revoke all on function public.lab_print_prepare_qiniu_v2(uuid,text,integer,integer,boolean,boolean,text,text) from public,anon,authenticated;
grant execute on function public.lab_print_prepare_qiniu_v2(uuid,text,integer,integer,boolean,boolean,text,text) to authenticated;
CREATE OR REPLACE FUNCTION public.lab_print_claim_qiniu(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  where status='queued' and page_range='' and storage_backend='qiniu' and object_key is not null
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
end $function$;
CREATE OR REPLACE FUNCTION public.lab_print_claim_qiniu_v2(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  h private.lab_print_host_state%rowtype;
  j private.lab_print_jobs%rowtype;
begin
  select * into h from private.lab_print_host_state where singleton for update;
  if p_token is null or p_token !~ '^[0-9a-f]{64}$'
     or h.token_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')) then
    raise exception '连接凭据无效' using errcode='42501';
  end if;
  update private.lab_print_host_state set range_worker_seen_at=now(),range_worker_token_hash=h.token_hash where singleton;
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
    'copies',j.copies,'duplex',j.duplex,'color',j.color_print,'page_range',j.page_range
  ));
end $function$;
revoke all on function public.lab_print_claim_qiniu_v2(text) from public,anon,authenticated;
grant execute on function public.lab_print_claim_qiniu_v2(text) to service_role;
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
      storage_backend,source_format,detail,notification_state,page_range,
      (sup and finished_at is not null and status in ('completed','failed','unknown','expired','cancelled') and deleted_at is not null and (storage_backend<>'qiniu' or cloud_cleanup is true) and (local_cleanup is true or (claimed_at is null and local_cleanup is null))) as can_delete
    from private.lab_print_jobs
    where history_removed_at is null and (user_id=u or sup)
    order by created_at desc limit 100
  ) j;
  return jsonb_build_object(
    'supervisor',sup,
    'page_ranges_ready',online and coalesce(h.range_worker_seen_at>=now()-interval '120 seconds' and h.range_worker_token_hash=h.token_hash,false),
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
