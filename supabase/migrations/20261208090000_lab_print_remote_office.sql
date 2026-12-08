-- Final print submission policy: remote-authorized members may print PDF,
-- Word and PowerPoint files without an onsite code.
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
     or p_duplex is null or p_color is null then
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
