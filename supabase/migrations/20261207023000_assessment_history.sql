
create table private.assessment_history (
 id bigint generated always as identity primary key, subject_key text not null,
 kind text not null check(kind in ('personal','team_member','team')),
 member_id uuid, project_id uuid, subject_name text not null, leader_id uuid,
 member_snapshot jsonb not null default '[]', reference_at timestamptz not null,
 deadline_at timestamptz not null, status text not null check(status in ('open','overdue','on_time','late','cancelled','overdue_closed')),
 submitted_at timestamptz, closed_at timestamptz, observed_at timestamptz not null default now(),
 check(deadline_at=reference_at+interval '14 days'),
 check((status in ('open','overdue'))=(closed_at is null)),
 check((status in ('on_time','late'))=(submitted_at is not null))
);
alter table private.assessment_history enable row level security;
revoke all on private.assessment_history from public,anon,authenticated;
create unique index assessment_history_one_open on private.assessment_history(subject_key) where closed_at is null;
create index assessment_history_member_date on private.assessment_history(member_id,deadline_at desc);
create index assessment_history_project_date on private.assessment_history(project_id,deadline_at desc);
create function private.assessment_subjects()
returns table(subject_key text,kind text,member_id uuid,project_id uuid,subject_name text,leader_id uuid,member_snapshot jsonb,reference_at timestamptz,last_at timestamptz)
language sql stable set search_path='' as $$
with formal as (
 select p.id,coalesce(nullif(btrim(p.full_name),''),'未命名成员') name
 from public.profiles p where p.membership_status='formal' and not coalesce(p.progress_exempt,false)
), teams as (
 select p.id,p.name,p.leader_id,p.created_at,
 (select max(t.created_at) from public.team_progress_updates t where t.project_id=p.id and t.created_at >= '2026-11-24 00:00:00+08'::timestamptz) last_at,
 coalesce((select jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'joined_at',pm.joined_at) order by f.id)
 from public.project_members pm join formal f on f.id=pm.member_id where pm.project_id=p.id),'[]'::jsonb) roster
 from public.projects p where p.project_mode='team' and p.status='active'
)
select 'personal:'||s.member_id::text,'personal',s.member_id,null::uuid,s.member_name,null::uuid,'[]'::jsonb,s.personal_reference_at,s.personal_at
from private.progress_cycle_snapshot() s
union all
select 'team-member:'||t.id::text||':'||f.id::text,'team_member',f.id,t.id,t.name,t.leader_id,
 jsonb_build_array(jsonb_build_object('id',f.id,'name',f.name,'joined_at',pm.joined_at)),
 greatest(coalesce(pm.joined_at,t.created_at),t.created_at,'2026-11-24 00:00:00+08'::timestamptz,t.last_at),t.last_at
from teams t join public.project_members pm on pm.project_id=t.id join formal f on f.id=pm.member_id
union all
select 'team:'||t.id::text,'team',null::uuid,t.id,t.name,t.leader_id,t.roster,
 greatest(t.created_at,'2026-11-24 00:00:00+08'::timestamptz,t.last_at),t.last_at from teams t
$$;
revoke all on function private.assessment_subjects() from public,anon,authenticated;
create function private.sync_assessment_history()
returns void language plpgsql security definer set search_path='' as $$
declare rec record; oldrow private.assessment_history%rowtype; v_now timestamptz;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lab-assessment-history-v1',0));
 v_now:=clock_timestamp();
 for rec in select * from private.assessment_subjects() loop
   select * into oldrow from private.assessment_history h where h.subject_key=rec.subject_key and h.closed_at is null;
   if found then
     if rec.last_at is not null and rec.last_at>oldrow.reference_at and rec.last_at<=v_now and rec.reference_at>oldrow.reference_at then
       update private.assessment_history set status=case when rec.last_at>oldrow.deadline_at then 'late' else 'on_time' end,
         submitted_at=rec.last_at,closed_at=rec.last_at where id=oldrow.id;
     elsif rec.reference_at is distinct from oldrow.reference_at then
       update private.assessment_history set status=case when v_now>deadline_at then 'overdue_closed' else 'cancelled' end,closed_at=v_now where id=oldrow.id;
     else
       update private.assessment_history set
          status=case when v_now>deadline_at then 'overdue' else 'open' end,
          subject_name=case when status='open' and v_now<=deadline_at then rec.subject_name else subject_name end,
          leader_id=case when status='open' and v_now<=deadline_at then rec.leader_id else leader_id end,
          member_snapshot=case when status='open' and v_now<=deadline_at then rec.member_snapshot else member_snapshot end
       where id=oldrow.id and (status is distinct from case when v_now>deadline_at then 'overdue' else 'open' end
         or (status='open' and v_now<=deadline_at and (subject_name is distinct from rec.subject_name or leader_id is distinct from rec.leader_id or member_snapshot is distinct from rec.member_snapshot)));
       continue;
     end if;
   end if;
   insert into private.assessment_history(subject_key,kind,member_id,project_id,subject_name,leader_id,member_snapshot,reference_at,deadline_at,status)
   values(rec.subject_key,rec.kind,rec.member_id,rec.project_id,rec.subject_name,rec.leader_id,rec.member_snapshot,rec.reference_at,rec.reference_at+interval '14 days',
      case when v_now>rec.reference_at+interval '14 days' then 'overdue' else 'open' end)
   on conflict(subject_key) where closed_at is null do nothing;
 end loop;
 update private.assessment_history h set status=case when v_now>h.deadline_at then 'overdue_closed' else 'cancelled' end,closed_at=v_now
 where h.closed_at is null and not exists(select 1 from private.assessment_subjects() x where x.subject_key=h.subject_key);
end
$$;
revoke all on function private.sync_assessment_history() from public,anon,authenticated;
create function private.assessment_history_capture() returns trigger
language plpgsql security definer set search_path='' as $$
begin perform private.sync_assessment_history(); return null; end $$;
revoke all on function private.assessment_history_capture() from public,anon,authenticated;
create constraint trigger assessment_capture_personal after insert or update of created_at or delete on public.progress_updates deferrable initially deferred for each row execute function private.assessment_history_capture();
create constraint trigger assessment_capture_team after insert or update of created_at or delete on public.team_progress_updates deferrable initially deferred for each row execute function private.assessment_history_capture();
create constraint trigger assessment_capture_member after insert or delete or update of membership_status,formal_since,progress_exempt on public.profiles deferrable initially deferred for each row execute function private.assessment_history_capture();
create constraint trigger assessment_capture_roster after insert or delete or update of joined_at,member_id,project_id on public.project_members deferrable initially deferred for each row execute function private.assessment_history_capture();
create constraint trigger assessment_capture_project after insert or delete or update of status,project_mode,leader_id,name on public.projects deferrable initially deferred for each row execute function private.assessment_history_capture();
create function public.get_assessment_history(p_kind text default null,p_from timestamptz default null,p_to timestamptz default null,p_limit integer default 200,p_before_id bigint default null,p_member uuid default null)
returns table(id bigint,kind text,member_id uuid,project_id uuid,subject_name text,leader_id uuid,member_snapshot jsonb,reference_at timestamptz,deadline_at timestamptz,status text,submitted_at timestamptz,closed_at timestamptz,observed_at timestamptz)
language sql stable security definer set search_path='' as $$
 select h.id,h.kind,h.member_id,h.project_id,h.subject_name,h.leader_id,h.member_snapshot,h.reference_at,h.deadline_at,
 case when h.status='open' and now()>h.deadline_at then 'overdue' else h.status end,
 h.submitted_at,h.closed_at,h.observed_at
 from private.assessment_history h where auth.uid() is not null and
 (private.is_admin() or h.member_id=auth.uid())
 and (p_member is null or h.member_id=p_member) and (p_kind is null or h.kind=p_kind) and (p_from is null or h.deadline_at>=p_from)
 and (p_to is null or h.deadline_at<p_to) and (p_before_id is null or h.id<p_before_id)
 order by h.id desc limit greatest(1,least(coalesce(p_limit,200),500))
$$;
revoke all on function public.get_assessment_history(text,timestamptz,timestamptz,integer,bigint,uuid) from public,anon;
grant execute on function public.get_assessment_history(text,timestamptz,timestamptz,integer,bigint,uuid) to authenticated;
select private.sync_assessment_history();
select cron.schedule('lab-assessment-history-v1','*/5 * * * *','select private.sync_assessment_history();');
