
-- Short-lived private PDF payloads; no file access for other members.
alter table private.lab_print_host_state add column enabled boolean not null default false,
 add column worker_ready boolean not null default false, add column onsite_hash bytea, add column onsite_until timestamptz,
 add column duplex boolean not null default false, add column color_supported boolean not null default false;
create table private.lab_print_jobs(
 id uuid primary key, user_id uuid not null, user_name text not null, file_name text not null,
 file_bytes integer not null check(file_bytes between 1 and 5242880), copies integer not null check(copies between 1 and 5),
 duplex boolean not null, color_print boolean not null, status text not null default 'queued'
 check(status in ('queued','claimed','completed','failed','unknown','expired','cancelled')),
 created_at timestamptz not null default now(), claimed_at timestamptz, lease_id uuid, lease_until timestamptz,
 finished_at timestamptz, deleted_at timestamptz, local_cleanup boolean,
 detail text, notification_state text not null default 'pending' check(notification_state in ('pending','queued','no_binding','retry')),
 check((status in ('queued','claimed'))=(finished_at is null)),
 check((finished_at is null)=(deleted_at is null))
);
create table private.lab_print_payloads(
 job_id uuid primary key references private.lab_print_jobs(id) on delete cascade,
 data bytea not null check(octet_length(data) between 1 and 5242880)
);
alter table private.lab_print_jobs enable row level security;
alter table private.lab_print_payloads enable row level security;
revoke all on private.lab_print_jobs,private.lab_print_payloads from public,anon,authenticated;
create index lab_print_job_status_time on private.lab_print_jobs(status,created_at);
create index lab_print_job_user_time on private.lab_print_jobs(user_id,created_at desc);
create function private.lab_print_check_token(p_token text) returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(p_token ~ '^[0-9a-f]{64}$' and exists(select 1 from private.lab_print_host_state h where h.singleton and h.token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'))),false)
$$;
revoke all on function private.lab_print_check_token(text) from public,anon,authenticated;
create function private.lab_print_authorized() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and (p.role='super_admin' or exists(select 1 from private.lab_print_permissions a where a.user_id=p.id)))
$$;
revoke all on function private.lab_print_authorized() from public,anon,authenticated;
create function private.lab_print_can_accept(h private.lab_print_host_state) returns boolean language sql stable set search_path='' as $$
 select coalesce(h.enabled and h.worker_ready and h.queue_available and h.last_seen_at>=now()-interval '90 seconds' and h.onsite_until>now(),false)
$$;
revoke all on function private.lab_print_can_accept(private.lab_print_host_state) from public,anon,authenticated;
create or replace function public.lab_print_pair_host() returns jsonb language plpgsql security definer set search_path='' as $$
declare token text; h private.lab_print_host_state%rowtype;
begin
 if auth.uid() is null or not private.lab_print_is_supervisor() then raise exception '仅主管理员可连接打印主机' using errcode='42501';end if;
 select * into h from private.lab_print_host_state where singleton for update;
 if exists(select 1 from private.lab_print_jobs where status in ('queued','claimed')) then raise exception '仍有未结束打印任务，暂不能重置凭据';end if;
 token:=pg_catalog.encode(extensions.gen_random_bytes(32),'hex');
 update private.lab_print_host_state set token_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')),paired_by=auth.uid(),paired_at=now(),last_seen_at=null,host_label=null,printer_label=null,queue_available=false,enabled=false,worker_ready=false,onsite_hash=null,onsite_until=null,duplex=false,color_supported=false where singleton;
 return jsonb_build_object('token',token,'paired_at',now());
end $$;
-- Legacy connection probe cannot enable a working print queue.
create or replace function public.lab_print_host_heartbeat(p_token text,p_host text,p_printer text,p_queue_available boolean) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not private.lab_print_check_token(p_token) then raise exception '连接凭据无效' using errcode='42501';end if;
 if p_host is null or length(btrim(p_host)) not between 1 and 80 or p_printer is null or length(btrim(p_printer)) not between 1 and 120 or p_queue_available is null then raise exception '主机信息无效';end if;
 update private.lab_print_host_state set last_seen_at=now(),host_label=btrim(p_host),printer_label=btrim(p_printer),queue_available=p_queue_available,worker_ready=false,onsite_hash=null,onsite_until=null where singleton and token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'));
 if not found then raise exception '连接凭据无效' using errcode='42501';end if;
 return jsonb_build_object('ok',true,'accepting',false);
end $$;
create function public.lab_print_worker_ping(p_token text,p_host text,p_printer text,p_queue_available boolean,p_worker_ready boolean,p_onsite_hash text,p_duplex boolean,p_color boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare h private.lab_print_host_state%rowtype;
begin
 if not private.lab_print_check_token(p_token) then raise exception '连接凭据无效' using errcode='42501';end if;
 if p_host is null or length(btrim(p_host)) not between 1 and 80 or p_printer is null or length(btrim(p_printer)) not between 1 and 120 or p_queue_available is null or p_worker_ready is null or p_duplex is null or p_color is null or p_onsite_hash is null or p_onsite_hash !~ '^[0-9a-f]{64}$' then raise exception '主机参数无效';end if;
 update private.lab_print_host_state set last_seen_at=now(),host_label=btrim(p_host),printer_label=btrim(p_printer),queue_available=p_queue_available,
 worker_ready=p_worker_ready,onsite_hash=pg_catalog.decode(p_onsite_hash,'hex'),onsite_until=now()+interval '90 seconds',duplex=p_duplex,color_supported=p_color
 where singleton and token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')) returning * into h;
 if not found then raise exception '连接凭据无效' using errcode='42501';end if;
 return jsonb_build_object('ok',true,'accepting',private.lab_print_can_accept(h));
end $$;
revoke all on function public.lab_print_worker_ping(text,text,text,boolean,boolean,text,boolean,boolean) from public,anon,authenticated;
grant execute on function public.lab_print_worker_ping(text,text,text,boolean,boolean,text,boolean,boolean) to anon,authenticated;
create function public.lab_print_enable(p_enabled boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare h private.lab_print_host_state%rowtype;
begin
 if not private.lab_print_is_supervisor() then raise exception '仅主管理员可启停服务' using errcode='42501';end if;
 if p_enabled is null then raise exception '参数无效';end if;
 select * into h from private.lab_print_host_state where singleton for update;
 if p_enabled and not coalesce(h.worker_ready and h.queue_available and h.last_seen_at>=now()-interval '90 seconds' and h.onsite_until>now(),false) then raise exception '主机未通过联机和清理配置检查';end if;
 update private.lab_print_host_state set enabled=p_enabled where singleton;
 return jsonb_build_object('ok',true,'enabled',p_enabled);
end $$;
revoke all on function public.lab_print_enable(boolean) from public,anon;
grant execute on function public.lab_print_enable(boolean) to authenticated;
create or replace function public.lab_print_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); sup boolean; h private.lab_print_host_state%rowtype; online boolean; history jsonb;
begin
 if u is null or not exists(select 1 from public.profiles p where p.id=u) then raise exception '请登录实验室成员账号' using errcode='42501';end if;
 sup:=private.lab_print_is_supervisor();
 select * into h from private.lab_print_host_state where singleton;
 online:=coalesce(h.last_seen_at>=now()-interval '90 seconds',false);
 select coalesce(jsonb_agg(to_jsonb(j) order by j.created_at desc),'[]'::jsonb) into history from (select id,user_name,file_name,file_bytes,copies,duplex,color_print,status,created_at,finished_at,deleted_at,local_cleanup,detail,notification_state from private.lab_print_jobs where user_id=u or sup order by created_at desc limit 100) j;
 return jsonb_build_object('supervisor',sup,'authorized',private.lab_print_authorized(),'online',online,
 'accepting',private.lab_print_can_accept(h),'enabled',h.enabled,'worker_ready',h.worker_ready,'phase','full',
 'device_confirmed',h.device_confirmed_at is not null,'paired',h.token_hash is not null,'queue_available',online and h.queue_available,
 'duplex',h.duplex,'color',h.color_supported,'printer_label',case when online then h.printer_label end,
 'host_label',case when sup then h.host_label end,'last_seen_at',h.last_seen_at,'history',history);
end $$;
create function public.lab_print_submit(p_id uuid,p_name text,p_data text,p_copies integer,p_duplex boolean,p_color boolean,p_code text) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); h private.lab_print_host_state%rowtype; b bytea; existing private.lab_print_jobs%rowtype; nm text;
begin
 if u is null or not private.lab_print_authorized() then raise exception '没有打印权限' using errcode='42501';end if;
 if p_id is null or p_name is null or length(p_name) not between 1 and 180 or p_name !~* '\.pdf$' or p_name ~ '[[:cntrl:]/\\]' or p_data is null or length(p_data)>6990508 or p_copies is null or p_copies not between 1 and 5 or p_duplex is null or p_color is null or p_code is null or p_code !~ '^[0-9a-f]{12}$' then raise exception '文件或打印参数不符合要求';end if;
 select * into h from private.lab_print_host_state where singleton for update;
 select * into existing from private.lab_print_jobs where id=p_id;
 if found then
  if existing.user_id<>u or existing.file_name<>p_name or existing.copies<>p_copies or existing.duplex<>p_duplex or existing.color_print<>p_color then raise exception '任务编号冲突';end if;
  return jsonb_build_object('ok',true,'id',existing.id,'status',existing.status);
 end if;
 if not private.lab_print_can_accept(h) then raise exception '打印主机离线或服务未启用';end if;
 if h.onsite_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_code,'UTF8')) then raise exception '现场打印码无效或已过期' using errcode='42501';end if;
 if (p_duplex and not h.duplex) or (p_color and not h.color_supported) then raise exception '打印机不支持此设置';end if;
 if (select count(*) from private.lab_print_jobs where status in ('queued','claimed'))>=10 or (select count(*) from private.lab_print_jobs where user_id=u and status in ('queued','claimed'))>=2 then raise exception '打印队列已满，请稍后再提交';end if;
 if (select count(*) from private.lab_print_jobs where user_id=u and created_at>=now()-interval '1 day')>=20 then raise exception '达到每日任务上限';end if;
 b:=pg_catalog.decode(p_data,'base64');
 if octet_length(b) not between 1 and 5242880 or substring(b from 1 for 5)<>pg_catalog.convert_to('%PDF-','UTF8') then raise exception '仅支持 5 MiB 以内 PDF';end if;
 select coalesce(nullif(btrim(full_name),''),'实验室成员') into nm from public.profiles where id=u;
 insert into private.lab_print_jobs(id,user_id,user_name,file_name,file_bytes,copies,duplex,color_print) values(p_id,u,nm,p_name,octet_length(b),p_copies,p_duplex,p_color);
 insert into private.lab_print_payloads(job_id,data) values(p_id,b);
 return jsonb_build_object('ok',true,'id',p_id,'status','queued');
end $$;
revoke all on function public.lab_print_submit(uuid,text,text,integer,boolean,boolean,text) from public,anon;
grant execute on function public.lab_print_submit(uuid,text,text,integer,boolean,boolean,text) to authenticated;
create function public.lab_print_claim(p_token text) returns jsonb language plpgsql security definer set search_path='' as $$
declare h private.lab_print_host_state%rowtype; j private.lab_print_jobs%rowtype; b bytea;
begin
 select * into h from private.lab_print_host_state where singleton for update;
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' or h.token_hash is distinct from pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8')) then raise exception '连接凭据无效' using errcode='42501';end if;
 if not private.lab_print_can_accept(h) or exists(select 1 from private.lab_print_jobs where status='claimed') then return jsonb_build_object('job',null);end if;
 select * into j from private.lab_print_jobs where status='queued' and created_at>now()-interval '15 minutes' order by created_at,id limit 1 for update skip locked;
 if not found then return jsonb_build_object('job',null);end if;
 select data into b from private.lab_print_payloads where job_id=j.id;
 if not found then raise exception '任务文件不存在';end if;
 update private.lab_print_jobs set status='claimed',claimed_at=now(),lease_id=gen_random_uuid(),lease_until=now()+interval '30 minutes' where id=j.id returning * into j;
 return jsonb_build_object('job',jsonb_build_object('id',j.id,'lease',j.lease_id,'file',pg_catalog.encode(b,'base64'),'copies',j.copies,'duplex',j.duplex,'color',j.color_print));
end $$;
revoke all on function public.lab_print_claim(text) from public,anon,authenticated;
grant execute on function public.lab_print_claim(text) to anon,authenticated;
create function private.lab_print_notify(p_id uuid) returns void language plpgsql security definer set search_path='' as $$
declare j private.lab_print_jobs%rowtype; title text; message text; r record; has_user boolean:=false;
begin
 select * into j from private.lab_print_jobs where id=p_id and finished_at is not null;
 if not found then return;end if;
 title:=case j.status when 'completed' then '打印队列报告完成' when 'failed' then '打印任务失败' when 'unknown' then '打印结果待人工核对' when 'expired' then '打印任务超时' else '打印任务已取消' end;
 message:=title||'。文件：'||j.file_name||'；份数：'||j.copies||'。'||coalesce(j.detail,'')||'。云端临时文件已删除。'||case when j.local_cleanup is true then '主机已报告本地清理。' when j.local_cleanup is false then '主机文件清理待核对。' else '' end;
 for r in select b.member_id from public.qq_member_bindings b join public.profiles p on p.id=b.member_id where b.consent_private and b.verified_at is not null and (b.member_id=j.user_id or (j.status in ('failed','unknown') and p.role='super_admin')) loop
  insert into public.qq_notification_outbox(event_key,target,recipient_id,title,body,link)
  values('lab-print:'||j.id||':'||r.member_id,'qq_private',r.member_id,title,case when r.member_id=j.user_id then message else title||'；请在打印中心核查任务 '||j.id||'。' end,'https://jxcxsys.rqez.cn/print-center.html')
  on conflict(event_key) do nothing;
  if r.member_id=j.user_id then has_user:=true;end if;
 end loop;
 update private.lab_print_jobs set notification_state=case when has_user then 'queued' else 'no_binding' end where id=j.id;
exception when others then
 update private.lab_print_jobs set notification_state='retry' where id=p_id;
end $$;
revoke all on function private.lab_print_notify(uuid) from public,anon,authenticated;
create function private.lab_print_end(p_id uuid,p_status text,p_detail text,p_cleanup boolean) returns void language plpgsql security definer set search_path='' as $$
begin
 delete from private.lab_print_payloads where job_id=p_id;
 update private.lab_print_jobs set status=p_status,detail=left(p_detail,300),local_cleanup=p_cleanup,finished_at=now(),deleted_at=now() where id=p_id and status in ('queued','claimed');
 if found then perform private.lab_print_notify(p_id);end if;
end $$;
revoke all on function private.lab_print_end(uuid,text,text,boolean) from public,anon,authenticated;
create function public.lab_print_finish(p_token text,p_id uuid,p_lease uuid,p_status text,p_detail text,p_cleanup boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.lab_print_jobs%rowtype;
begin
 if not private.lab_print_check_token(p_token) then raise exception '连接凭据无效' using errcode='42501';end if;
 if p_status is null or p_status not in ('completed','failed','unknown') or p_cleanup is null or (p_status='completed' and not p_cleanup) then raise exception '结果参数无效';end if;
 select * into j from private.lab_print_jobs where id=p_id for update;
 if not found or p_lease is null or j.lease_id is distinct from p_lease then raise exception '任务租约无效' using errcode='42501';end if;
 if j.finished_at is not null then return jsonb_build_object('ok',true,'status',j.status);end if;
 if j.status<>'claimed' then raise exception '任务未领取';end if;
 perform private.lab_print_end(j.id,p_status,left(coalesce(p_detail,''),300),p_cleanup);
 return jsonb_build_object('ok',true,'status',p_status);
end $$;
revoke all on function public.lab_print_finish(text,uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.lab_print_finish(text,uuid,uuid,text,text,boolean) to anon,authenticated;
create function public.lab_print_cancel(p_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare j private.lab_print_jobs%rowtype;
begin
 if auth.uid() is null then raise exception '请登录' using errcode='42501';end if;
 select * into j from private.lab_print_jobs where id=p_id for update;
 if not found or (j.user_id<>auth.uid() and not private.lab_print_is_supervisor()) then raise exception '没有取消权限' using errcode='42501';end if;
 if j.status<>'queued' then raise exception '只能取消未领取任务';end if;
 perform private.lab_print_end(j.id,'cancelled','已取消未领取任务',null);
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.lab_print_cancel(uuid) from public,anon;
grant execute on function public.lab_print_cancel(uuid) to authenticated;
create function private.lab_print_expire() returns void language plpgsql security definer set search_path='' as $$
declare j record;
begin
 for j in select id,status from private.lab_print_jobs where (status='queued' and created_at<=now()-interval '15 minutes') or (status='claimed' and lease_until<=now()) for update skip locked loop
  perform private.lab_print_end(j.id,case when j.status='queued' then 'expired' else 'unknown' end,case when j.status='queued' then '等待打印超时' else '主机结果未回传，禁止自动重打，请人工核对' end,null);
 end loop;
 for j in select id from private.lab_print_jobs where finished_at is not null and notification_state='retry' limit 50 for update skip locked loop perform private.lab_print_notify(j.id);end loop;
end $$;
revoke all on function private.lab_print_expire() from public,anon,authenticated;
select cron.schedule('lab-print-expire-v1','* * * * *','select private.lab_print_expire();');
