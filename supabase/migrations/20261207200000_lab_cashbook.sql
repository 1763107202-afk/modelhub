
create table private.lab_cashbook(
 id uuid primary key default gen_random_uuid(),
 direction text not null check(direction in ('income','expense')),
 amount numeric(14,2) not null check(amount>0),
 description text not null check(length(btrim(description)) between 1 and 500),
 entry_date date not null,
 created_by uuid not null, recorder_name text not null,
 created_at timestamptz not null default now(),
 voided_at timestamptz, voided_by uuid, voided_name text, void_reason text,
 check((voided_at is null and voided_by is null and voided_name is null and void_reason is null) or (voided_at is not null and voided_by is not null and voided_name is not null and length(btrim(void_reason)) between 1 and 500))
);
create table private.lab_cashbook_requests(
 request_id uuid primary key, actor_id uuid not null, action text not null,
 payload jsonb not null, result jsonb not null, created_at timestamptz not null default now()
);
alter table private.lab_cashbook enable row level security;
alter table private.lab_cashbook_requests enable row level security;
revoke all on private.lab_cashbook,private.lab_cashbook_requests from public,anon,authenticated;
create index lab_cashbook_date_idx on private.lab_cashbook(entry_date desc,created_at desc,id desc);
create function public.lab_cashbook_snapshot(p_limit integer default 100,p_offset integer default 0,p_query text default '',p_direction text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); result jsonb; v_q text:=btrim(coalesce(p_query,'')); v_dir text:=nullif(p_direction,''); 
begin
 if u is null or not exists(select 1 from public.profiles p where p.id=u) then raise exception '请登录实验室成员账号' using errcode='42501';end if;
 if length(v_q)>120 or (v_dir is not null and v_dir not in ('income','expense','voided')) then raise exception '筛选参数无效';end if;
 with filtered as (
 select e.* from private.lab_cashbook e
 where (v_dir is null or (v_dir='voided' and e.voided_at is not null) or (e.direction=v_dir and e.voided_at is null))
 and (v_q='' or strpos(lower(e.description),lower(v_q))>0 or strpos(lower(e.recorder_name),lower(v_q))>0)
 ), sums as (
 select coalesce(sum(amount) filter(where direction='income' and voided_at is null),0) income,
 coalesce(sum(amount) filter(where direction='expense' and voided_at is null),0) expense from private.lab_cashbook
 )
 select jsonb_build_object('can_write',private.is_admin(),'income',s.income,'expense',s.expense,'balance',s.income-s.expense,
 'count',(select count(*) from filtered),
 'rows',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'direction',r.direction,'amount',r.amount,'description',r.description,'entry_date',r.entry_date,'recorder_name',r.recorder_name,'created_at',r.created_at,'voided_at',r.voided_at,'voided_name',r.voided_name,'void_reason',r.void_reason) order by r.entry_date desc,r.created_at desc,r.id desc) from (select * from filtered order by entry_date desc,created_at desc,id desc limit greatest(1,least(coalesce(p_limit,100),200)) offset greatest(0,coalesce(p_offset,0))) r),'[]'::jsonb))
 into result from sums s;
 return result;
end $$;
revoke all on function public.lab_cashbook_snapshot(integer,integer,text,text) from public,anon;
grant execute on function public.lab_cashbook_snapshot(integer,integer,text,text) to authenticated;
create function public.lab_cashbook_action(p_action text,p_data jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); n text; r private.lab_cashbook_requests%rowtype; e private.lab_cashbook%rowtype; i uuid; v_amount numeric; v_desc text; v_dir text; v_date date; result jsonb;
begin
 if u is null or not private.is_admin() then raise exception '仅管理员可以登记或作废经费' using errcode='42501';end if;
 if p_action is null or p_action not in ('add','void') or p_request_id is null or p_data is null or jsonb_typeof(p_data)<>'object' or length(p_data::text)>5000 then raise exception '参数无效';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lab-cashbook:'||p_request_id::text,0));
 select * into r from private.lab_cashbook_requests where request_id=p_request_id;
 if found then
  if r.actor_id<>u or r.action<>p_action or r.payload<>p_data then raise exception '请求编号冲突';end if;
  return r.result;
 end if;
 select coalesce(nullif(btrim(full_name),''),'管理员') into n from public.profiles where id=u;
 if p_action='add' then
  v_dir:=p_data->>'direction'; v_amount:=(p_data->>'amount')::numeric;
  v_desc:=btrim(coalesce(p_data->>'description','')); v_date:=(p_data->>'date')::date;
  if v_dir is null or v_dir not in ('income','expense') or v_amount is null or v_amount<=0 or v_amount>999999999999.99 or v_amount<>round(v_amount,2) or length(v_desc) not between 1 and 500 or v_date is null or v_date>(now() at time zone 'Asia/Shanghai')::date then raise exception '请填写有效的类型、金额、日期及来源或去向';end if;
  insert into private.lab_cashbook(direction,amount,description,entry_date,created_by,recorder_name) values(v_dir,v_amount,v_desc,v_date,u,n) returning id into i;
 else
  v_desc:=btrim(coalesce(p_data->>'reason',''));
  if length(v_desc) not between 1 and 500 then raise exception '请填写作废原因';end if;
  select * into e from private.lab_cashbook where id=(p_data->>'id')::uuid for update;
  if not found or e.voided_at is not null then raise exception '记录不存在或已作废';end if;
  update private.lab_cashbook set voided_at=now(),voided_by=u,voided_name=n,void_reason=v_desc where id=e.id;i:=e.id;
 end if;
 result:=jsonb_build_object('ok',true,'id',i);
 insert into private.lab_cashbook_requests(request_id,actor_id,action,payload,result) values(p_request_id,u,p_action,p_data,result);
 return result;
end $$;
revoke all on function public.lab_cashbook_action(text,jsonb,uuid) from public,anon;
grant execute on function public.lab_cashbook_action(text,jsonb,uuid) to authenticated;
