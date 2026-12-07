
-- Phase 1: permissions and offline page. No uploads/print queue enabled until local agent is provisioned.
create table private.lab_print_permissions (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 granted_by uuid not null, granted_at timestamptz not null default now()
);
create table private.lab_print_permission_log (
 id bigint generated always as identity primary key,
 user_id uuid not null, actor_id uuid not null, allowed boolean not null,
 changed_at timestamptz not null default now()
);
alter table private.lab_print_permissions enable row level security;
alter table private.lab_print_permission_log enable row level security;
revoke all on private.lab_print_permissions,private.lab_print_permission_log from public,anon,authenticated;
create function private.lab_print_is_supervisor() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role='super_admin')
$$;
revoke all on function private.lab_print_is_supervisor() from public,anon,authenticated;
create function public.lab_print_status() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); supervisor boolean;
begin
 if u is null or not exists(select 1 from public.profiles p where p.id=u) then raise exception '请登录实验室成员账号' using errcode='42501';end if;
 supervisor:=private.lab_print_is_supervisor();
 return jsonb_build_object('supervisor',supervisor,'authorized',supervisor or exists(select 1 from private.lab_print_permissions a where a.user_id=u),'online',false,'accepting',false,'phase','setup','history',jsonb_build_array());
end $$;
revoke all on function public.lab_print_status() from public,anon;
grant execute on function public.lab_print_status() to authenticated;
create function public.lab_print_members() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not private.lab_print_is_supervisor() then raise exception '仅主管理员可以分配打印权限' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce(nullif(btrim(p.full_name),''),'未命名成员'),'major',coalesce(p.major,''),'supervisor',p.role='super_admin','allowed',p.role='super_admin' or a.user_id is not null) order by p.role='super_admin' desc,p.full_name,p.id)
 from public.profiles p left join private.lab_print_permissions a on a.user_id=p.id),'[]'::jsonb);
end $$;
revoke all on function public.lab_print_members() from public,anon;
grant execute on function public.lab_print_members() to authenticated;
create function public.lab_print_set_permission(p_user_id uuid,p_allowed boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); changed integer;
begin
 if u is null or not private.lab_print_is_supervisor() then raise exception '仅主管理员可以分配打印权限' using errcode='42501';end if;
 if p_user_id is null or p_allowed is null or not exists(select 1 from public.profiles p where p.id=p_user_id and p.role<>'super_admin') then raise exception '成员不存在或为主管理员';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lab-print-permission:'||p_user_id::text,0));
 if p_allowed then insert into private.lab_print_permissions(user_id,granted_by) values(p_user_id,u) on conflict(user_id) do nothing;
 else delete from private.lab_print_permissions where user_id=p_user_id;end if;
 get diagnostics changed=row_count;
 if changed>0 then insert into private.lab_print_permission_log(user_id,actor_id,allowed) values(p_user_id,u,p_allowed);end if;
 return jsonb_build_object('ok',true,'allowed',p_allowed);
end $$;
revoke all on function public.lab_print_set_permission(uuid,boolean) from public,anon;
grant execute on function public.lab_print_set_permission(uuid,boolean) to authenticated;
