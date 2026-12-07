-- Allow authenticated, authorized members to submit Qiniu print jobs remotely.
-- Keep the legacy p_code RPC argument and worker ping contract for deployed clients;
-- it is ignored for Qiniu requests. Do not reset host credentials or permissions.
create or replace function private.lab_print_can_accept(h private.lab_print_host_state) returns boolean language sql stable set search_path='' as $$
 select coalesce(h.token_hash is not null and h.enabled and h.worker_ready and h.queue_available and h.last_seen_at>=now()-interval '90 seconds',false)
$$;
revoke all on function private.lab_print_can_accept(private.lab_print_host_state) from public,anon,authenticated;

create or replace function public.lab_print_enable(p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare h private.lab_print_host_state%rowtype;
begin
 if not private.lab_print_is_supervisor() then raise exception '仅主管理员可启停服务' using errcode='42501';end if;
 if p_enabled is null then raise exception '参数无效';end if;
 select * into h from private.lab_print_host_state where singleton for update;
 if p_enabled and not coalesce(h.token_hash is not null and h.worker_ready and h.queue_available and h.last_seen_at>=now()-interval '90 seconds',false) then raise exception '主机未通过联机和清理配置检查';end if;
 update private.lab_print_host_state set enabled=p_enabled where singleton;
 return jsonb_build_object('ok',true,'enabled',p_enabled);
end $$;
revoke all on function public.lab_print_enable(boolean) from public,anon;
grant execute on function public.lab_print_enable(boolean) to authenticated;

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
     or p_duplex is null or p_color is null then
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
    end if;
    return jsonb_build_object('ok',true,'id',j.id,'key',j.object_key,'status',j.status);
  end if;

  if not private.lab_print_can_accept(h) then
    raise exception '打印主机离线或服务未启用';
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


