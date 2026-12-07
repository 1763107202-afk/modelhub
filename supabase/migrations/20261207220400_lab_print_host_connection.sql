
-- Connection state only. File submission deliberately stays closed until a verified queue/worker is deployed.
create table private.lab_print_host_state(
 singleton boolean primary key default true check(singleton),
 device_confirmed_at timestamptz,
 token_hash bytea,
 paired_by uuid,
 paired_at timestamptz,
 last_seen_at timestamptz,
 host_label text,
 printer_label text,
 queue_available boolean not null default false,
 check(token_hash is null or octet_length(token_hash)=32)
);
alter table private.lab_print_host_state enable row level security;
revoke all on private.lab_print_host_state from public,anon,authenticated;
insert into private.lab_print_host_state(singleton,device_confirmed_at) values(true,now());
create function public.lab_print_pair_host()
returns jsonb language plpgsql security definer set search_path='' as $$
declare token text;
begin
 if auth.uid() is null or not private.lab_print_is_supervisor() then raise exception '仅主管理员可连接打印主机' using errcode='42501';end if;
 token:=pg_catalog.encode(extensions.gen_random_bytes(32),'hex');
 update private.lab_print_host_state set token_hash=pg_catalog.sha256(pg_catalog.convert_to(token,'UTF8')),paired_by=auth.uid(),paired_at=now(),
 last_seen_at=null,host_label=null,printer_label=null,queue_available=false where singleton;
 return jsonb_build_object('token',token,'paired_at',now());
end $$;
revoke all on function public.lab_print_pair_host() from public,anon;
grant execute on function public.lab_print_pair_host() to authenticated;
create function public.lab_print_host_heartbeat(p_token text,p_host text,p_printer text,p_queue_available boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if p_token is null or length(p_token)<>64 or p_token !~ '^[0-9a-f]{64}$' then raise exception '连接凭据无效' using errcode='42501';end if;
 if p_host is null or length(btrim(p_host)) not between 1 and 80 or p_printer is null or length(btrim(p_printer)) not between 1 and 120 or p_queue_available is null then raise exception '主机信息无效' using errcode='22023';end if;
 update private.lab_print_host_state set last_seen_at=now(),host_label=btrim(p_host),printer_label=btrim(p_printer),queue_available=p_queue_available
 where singleton and token_hash=pg_catalog.sha256(pg_catalog.convert_to(p_token,'UTF8'));
 if not found then raise exception '连接凭据无效' using errcode='42501';end if;
 return jsonb_build_object('ok',true,'accepting',false);
end $$;
revoke all on function public.lab_print_host_heartbeat(text,text,text,boolean) from public,anon,authenticated;
grant execute on function public.lab_print_host_heartbeat(text,text,text,boolean) to anon,authenticated;
create or replace function public.lab_print_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); supervisor boolean; h private.lab_print_host_state%rowtype; online boolean;
begin
 if u is null or not exists(select 1 from public.profiles p where p.id=u) then raise exception '请登录实验室成员账号' using errcode='42501';end if;
 supervisor:=private.lab_print_is_supervisor();
 select * into h from private.lab_print_host_state where singleton;
 online:=coalesce(h.last_seen_at>=now()-interval '90 seconds',false);
 return jsonb_build_object('supervisor',supervisor,'authorized',supervisor or exists(select 1 from private.lab_print_permissions a where a.user_id=u),
 'online',online,'accepting',false,'phase','host_connection','device_confirmed',h.device_confirmed_at is not null,'paired',h.token_hash is not null,
 'queue_available',online and coalesce(h.queue_available,false),'printer_label',case when online then h.printer_label else null end,
 'host_label',case when supervisor then h.host_label else null end,'last_seen_at',h.last_seen_at,'history',jsonb_build_array());
end $$;
revoke all on function public.lab_print_status() from public,anon;
grant execute on function public.lab_print_status() to authenticated;
