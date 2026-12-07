
-- Laboratory finance register. No payment integration, bank details or attachment storage.
create table private.lab_funds(
 id uuid primary key default gen_random_uuid(), name text not null check(length(name) between 1 and 120),
 source text not null check(length(source) between 1 and 120), project_id uuid references public.projects(id) on delete set null,
 budget numeric(14,2) check(budget>=0), created_by uuid not null, created_at timestamptz not null default now()
);
create table private.lab_finance_claims(
 id uuid primary key default gen_random_uuid(), applicant_id uuid not null, applicant_name text not null,
 project_id uuid references public.projects(id) on delete set null, fund_id uuid references private.lab_funds(id),
 amount numeric(14,2) not null check(amount>0), category text not null, purpose text not null,
 expense_date date not null, voucher text not null default '', status text not null default 'pending' check(status in ('pending','approved','rejected','paid','cancelled')),
 review_by uuid, reviewed_at timestamptz, review_note text, paid_at timestamptz, created_at timestamptz not null default now()
);
create table private.lab_finance_entries(
 id uuid primary key default gen_random_uuid(), fund_id uuid not null references private.lab_funds(id),
 direction text not null check(direction in ('income','expense')), amount numeric(14,2) not null check(amount>0),
 category text not null, purpose text not null, entry_date date not null, voucher text not null default '',
 claim_id uuid unique references private.lab_finance_claims(id), created_by uuid not null, created_at timestamptz not null default now(),
 voided_at timestamptz, voided_by uuid, void_reason text
);
create table private.lab_finance_audit(
 request_id uuid primary key, actor_id uuid not null, action text not null, payload jsonb not null, result jsonb not null, created_at timestamptz not null default now()
);
alter table private.lab_funds enable row level security;
alter table private.lab_finance_claims enable row level security;
alter table private.lab_finance_entries enable row level security;
alter table private.lab_finance_audit enable row level security;
revoke all on private.lab_funds,private.lab_finance_claims,private.lab_finance_entries,private.lab_finance_audit from public,anon,authenticated;
create index lab_finance_claims_applicant on private.lab_finance_claims(applicant_id,created_at desc);
create index lab_finance_claims_fund_status on private.lab_finance_claims(fund_id,status);
create index lab_finance_entries_fund_date on private.lab_finance_entries(fund_id,entry_date desc);
create function private.lab_finance_totals(p_fund uuid)
returns table(income numeric,expense numeric,reserved numeric) language sql stable set search_path='' as $$
 select coalesce(sum(e.amount) filter(where e.direction='income'),0),
 coalesce(sum(e.amount) filter(where e.direction='expense'),0),
 (select coalesce(sum(c.amount),0) from private.lab_finance_claims c where c.fund_id=p_fund and c.status='approved')
 from private.lab_finance_entries e where e.fund_id=p_fund and e.voided_at is null
$$;
revoke all on function private.lab_finance_totals(uuid) from public,anon,authenticated;
create function public.lab_finance_snapshot()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); admin boolean; manager boolean; result jsonb;
begin
 if u is null or not private.can_use_progress() then raise exception '没有经费系统访问权限' using errcode='42501';end if;
 admin:=private.is_admin();
 select exists(select 1 from public.profiles p where p.id=u and p.role='super_admin') into manager;
 select jsonb_build_object(
 'admin',admin,'manager',manager,
 'projects',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name) order by p.name) from public.projects p where p.status='active' and (admin or exists(select 1 from public.project_members m where m.project_id=p.id and m.member_id=u))),'[]'::jsonb),
 'funds',case when admin then coalesce((select jsonb_agg(to_jsonb(f)||to_jsonb(t)||jsonb_build_object('project_name',p.name,'balance',t.income-t.expense,'available',t.income-t.expense-t.reserved) order by f.created_at desc) from private.lab_funds f cross join lateral private.lab_finance_totals(f.id) t left join public.projects p on p.id=f.project_id),'[]'::jsonb) else '[]'::jsonb end,
 'entries',case when admin then coalesce((select jsonb_agg(to_jsonb(e) order by e.created_at desc) from (select e.*,f.name fund_name from private.lab_finance_entries e join private.lab_funds f on f.id=e.fund_id order by e.created_at desc limit 1000) e),'[]'::jsonb) else '[]'::jsonb end,
 'claims',coalesce((select jsonb_agg(to_jsonb(c) order by c.created_at desc) from (select c.*,p.name project_name,f.name fund_name from private.lab_finance_claims c left join public.projects p on p.id=c.project_id left join private.lab_funds f on f.id=c.fund_id where admin or c.applicant_id=u order by c.created_at desc limit 1000) c),'[]'::jsonb),
 'pending_count',(select count(*) from private.lab_finance_claims c where c.status='pending' and (admin or c.applicant_id=u)),
 'entry_count',case when admin then (select count(*) from private.lab_finance_entries) else 0 end,
 'claim_count',(select count(*) from private.lab_finance_claims c where admin or c.applicant_id=u)
 ) into result;
 return result;
end $$;
revoke all on function public.lab_finance_snapshot() from public,anon;
grant execute on function public.lab_finance_snapshot() to authenticated;
create function public.lab_finance_action(p_action text,p_data jsonb,p_request_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); manager boolean; f private.lab_funds%rowtype; c private.lab_finance_claims%rowtype; e private.lab_finance_entries%rowtype; oldreq private.lab_finance_audit%rowtype;
 i uuid; pid uuid; v_amount numeric; v_budget numeric; v_date date; v_category text; v_purpose text; v_voucher text; v_note text; v_name text; v_source text; v_direction text; t record; result jsonb;
begin
 if u is null or not private.can_use_progress() then raise exception '没有经费系统访问权限' using errcode='42501';end if;
 select exists(select 1 from public.profiles p where p.id=u and p.role='super_admin') into manager;
 if p_action not in ('submit','cancel','create_fund','entry','approve','reject','pay','void') or p_action is null or p_request_id is null or p_data is null or jsonb_typeof(p_data)<>'object' or length(p_data::text)>12000 then raise exception '请求参数无效'; end if;
 if p_action not in ('submit','cancel') and not manager then raise exception '仅主管理员可执行财务操作' using errcode='42501';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lab-finance:'||p_request_id::text,0));
 select * into oldreq from private.lab_finance_audit where request_id=p_request_id;
 if found then
   if oldreq.actor_id<>u or oldreq.action<>p_action or oldreq.payload<>p_data then raise exception '请求编号冲突'; end if;
   return oldreq.result;
 end if;
 v_note:=btrim(coalesce(p_data->>'note',''));
 if length(v_note)>500 then raise exception '备注不能超过500字';end if;
 if p_action in ('entry','submit') then
   v_amount:=(p_data->>'amount')::numeric;
   v_date:=(p_data->>'date')::date;
   v_category:=btrim(coalesce(p_data->>'category',''));
   v_purpose:=btrim(coalesce(p_data->>'purpose',''));
   v_voucher:=btrim(coalesce(p_data->>'voucher',''));
   if v_amount is null or v_amount<=0 or v_amount>99999999999.99 or v_amount<>round(v_amount,2) then raise exception '金额须为正数且最多两位小数';end if;
   if v_date is null or v_date>(now() at time zone 'Asia/Shanghai')::date then raise exception '请填写有效的实际发生日期';end if;
   if length(v_category) not between 1 and 60 or length(v_purpose) not between 1 and 500 or length(v_voucher)>120 then raise exception '请填写类别、用途，且注意长度限制';end if;
 end if;
 if p_action in ('create_fund','submit') then
   pid:=nullif(p_data->>'project_id','')::uuid;
   if pid is not null and not exists(select 1 from public.projects p where p.id=pid and p.status='active' and (private.is_admin() or exists(select 1 from public.project_members m where m.project_id=p.id and m.member_id=u))) then raise exception '项目不可用';end if;
 end if;
 if p_action='create_fund' then
   v_name:=btrim(coalesce(p_data->>'name',''));v_source:=btrim(coalesce(p_data->>'source',''));
   v_budget:=nullif(p_data->>'budget','')::numeric;
   if length(v_name) not between 1 and 120 or length(v_source) not between 1 and 120 or (v_budget is not null and (v_budget<0 or v_budget>99999999999.99 or v_budget<>round(v_budget,2))) then raise exception '经费名称、来源或预算无效';end if;
   insert into private.lab_funds(name,source,project_id,budget,created_by) values(v_name,v_source,pid,v_budget,u) returning id into i;
 elsif p_action='submit' then
   select coalesce(nullif(btrim(full_name),''),'未命名成员') into v_name from public.profiles where id=u;
   insert into private.lab_finance_claims(applicant_id,applicant_name,project_id,amount,category,purpose,expense_date,voucher) values(u,v_name,pid,v_amount,v_category,v_purpose,v_date,v_voucher) returning id into i;
 elsif p_action='entry' then
   select * into f from private.lab_funds where id=(p_data->>'fund_id')::uuid for update;
   if not found then raise exception '经费账户不存在';end if;
   v_direction:=p_data->>'direction'; if v_direction is null or v_direction not in ('income','expense') then raise exception '收支类型无效';end if;
   select * into t from private.lab_finance_totals(f.id);
   if v_direction='expense' and (v_amount>t.income-t.expense-t.reserved or (f.budget is not null and v_amount>f.budget-t.expense-t.reserved)) then raise exception '可用余额或预算不足';end if;
   insert into private.lab_finance_entries(fund_id,direction,amount,category,purpose,entry_date,voucher,created_by) values(f.id,v_direction,v_amount,v_category,v_purpose,v_date,v_voucher,u) returning id into i;
 elsif p_action='void' then
   select * into e from private.lab_finance_entries where id=(p_data->>'id')::uuid for update;
   if not found or e.voided_at is not null or e.claim_id is not null or length(v_note)=0 then raise exception '仅未作废的手工流水可作废，且必须填写原因';end if;
   select * into f from private.lab_funds where id=e.fund_id for update;
   select * into t from private.lab_finance_totals(f.id);
   if e.direction='income' and e.amount>t.income-t.expense-t.reserved then raise exception '作废会导致余额不足';end if;
   update private.lab_finance_entries set voided_at=now(),voided_by=u,void_reason=v_note where id=e.id; i:=e.id;
 else
   select * into c from private.lab_finance_claims where id=(p_data->>'id')::uuid for update;
   if not found then raise exception '申请不存在';end if;
   i:=c.id;
   if p_action='cancel' then
     if c.applicant_id<>u then raise exception '没有撤回权限' using errcode='42501';end if;
     if c.status<>'pending' then raise exception '只能撤回待审核申请';end if;
     update private.lab_finance_claims set status='cancelled' where id=i;
   elsif p_action='approve' then
     if c.status<>'pending' then raise exception '只能审批待审核申请';end if;
     select * into f from private.lab_funds where id=(p_data->>'fund_id')::uuid for update;
     if not found then raise exception '请选择经费账户';end if;
     if f.project_id is not null and c.project_id is distinct from f.project_id then raise exception '项目经费只能用于对应项目';end if;
     select * into t from private.lab_finance_totals(f.id);
     if c.amount>t.income-t.expense-t.reserved or (f.budget is not null and c.amount>f.budget-t.expense-t.reserved) then raise exception '可用余额或预算不足';end if;
     update private.lab_finance_claims set status='approved',fund_id=f.id,review_by=u,reviewed_at=now(),review_note=v_note where id=i;
   elsif p_action='reject' then
     if c.status not in ('pending','approved') or length(v_note)=0 then raise exception '只有待审核或待付款申请可驳回，且必须填写原因';end if;
     if c.fund_id is not null then perform 1 from private.lab_funds where id=c.fund_id for update;end if;
     update private.lab_finance_claims set status='rejected',review_by=u,reviewed_at=now(),review_note=v_note where id=i;
   elsif p_action='pay' then
     if c.status<>'approved' then raise exception '只能登记已审批申请的实际付款';end if;
     select * into f from private.lab_funds where id=c.fund_id for update;
     v_date:=(p_data->>'date')::date;
     if v_date is null or v_date<c.expense_date or v_date>(now() at time zone 'Asia/Shanghai')::date then raise exception '付款日期无效';end if;
     insert into private.lab_finance_entries(fund_id,direction,amount,category,purpose,entry_date,voucher,claim_id,created_by) values(f.id,'expense',c.amount,c.category,c.purpose,v_date,c.voucher,c.id,u);
     update private.lab_finance_claims set status='paid',paid_at=now() where id=i;
   end if;
 end if;
 result:=jsonb_build_object('id',i,'ok',true);
 insert into private.lab_finance_audit(request_id,actor_id,action,payload,result) values(p_request_id,u,p_action,p_data,result);
 return result;
end $$;
revoke all on function public.lab_finance_action(text,jsonb,uuid) from public,anon;
grant execute on function public.lab_finance_action(text,jsonb,uuid) to authenticated;
