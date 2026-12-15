-- =====================================================================
-- StudyFlow – QUẢN TRỊ (admin): theo dõi người dùng, khóa / mở khóa, đặt lại mật khẩu
-- Chạy SAU supabase.sql. Supabase → SQL Editor → New query → dán toàn bộ → Run.
-- Chạy lại nhiều lần không mất dữ liệu.
-- =====================================================================

-- 1) Danh sách admin -------------------------------------------------------
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on table public.admins from anon, authenticated;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- 2) Trạng thái online + nhật ký hoạt động ---------------------------------
create table if not exists public.user_presence (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  first_seen timestamptz not null default now(),
  last_seen  timestamptz not null default now(),
  device     text,
  cur_view   text,
  cur_course text,
  sessions   int not null default 0
);
create table if not exists public.activity_log (
  id         bigint generated always as identity primary key,
  user_id    uuid references auth.users(id) on delete cascade,
  event      text not null,
  detail     text,
  device     text,
  created_at timestamptz not null default now()
);
create index if not exists activity_log_time_idx on public.activity_log (created_at desc);
create index if not exists activity_log_user_idx on public.activity_log (user_id, created_at desc);
alter table public.user_presence enable row level security;
alter table public.activity_log  enable row level security;
revoke all on table public.user_presence, public.activity_log from anon, authenticated;

-- App gọi hàm này: mở app ('open'), mở bài ('lesson'), nhịp tim mỗi phút ('heartbeat').
-- Trả về 'banned' nếu tài khoản đang bị khóa → app tự đăng xuất.
create or replace function public.touch_presence(p_event text default 'heartbeat', p_view text default null,
                                                 p_course text default null, p_device text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_detail text;
begin
  if v_uid is null then return 'anon'; end if;
  if exists (select 1 from auth.users u where u.id = v_uid and u.banned_until > now()) then return 'banned'; end if;

  insert into public.user_presence as p (user_id, last_seen, device, cur_view, cur_course, sessions)
  values (v_uid, now(), left(p_device, 120), left(p_view, 80), left(p_course, 20), case when p_event = 'open' then 1 else 0 end)
  on conflict (user_id) do update
     set last_seen  = now(),
         device     = coalesce(excluded.device, p.device),
         cur_view   = coalesce(excluded.cur_view, p.cur_view),
         cur_course = coalesce(excluded.cur_course, p.cur_course),
         sessions   = p.sessions + excluded.sessions;

  if p_event in ('open', 'lesson', 'login') then
    v_detail := left(concat_ws(' · ', nullif(p_course, ''), nullif(p_view, '')), 120);
    -- chống ghi trùng: cùng sự kiện + nội dung trong 2 phút thì bỏ qua
    if not exists (select 1 from public.activity_log a where a.user_id = v_uid and a.event = p_event
                   and a.detail is not distinct from v_detail and a.created_at > now() - interval '2 minutes') then
      insert into public.activity_log (user_id, event, detail, device) values (v_uid, p_event, v_detail, left(p_device, 120));
    end if;
  end if;
  if random() < 0.01 then delete from public.activity_log where created_at < now() - interval '90 days'; end if;
  return 'ok';
end $$;

-- 3) Hàm dành cho admin -----------------------------------------------------
create or replace function public.admin_stats()
returns json language plpgsql stable security definer set search_path = '' as $$
declare v_today timestamptz := (date_trunc('day', now() at time zone 'Asia/Ho_Chi_Minh')) at time zone 'Asia/Ho_Chi_Minh';
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  return json_build_object(
    'users',    (select count(*) from auth.users),
    'online',   (select count(*) from public.user_presence where last_seen > now() - interval '2 minutes'),
    'today',    (select count(*) from public.user_presence where last_seen >= v_today),
    'week',     (select count(*) from public.user_presence where last_seen > now() - interval '7 days'),
    'new_week', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'banned',   (select count(*) from auth.users where banned_until > now()),
    'opens_today', (select count(*) from public.activity_log where event = 'open' and created_at >= v_today));
end $$;

create or replace function public.admin_list_users()
returns table (id uuid, username text, display_name text, avatar_url text, created_at timestamptz, last_sign_in_at timestamptz,
               last_seen timestamptz, online boolean, device text, cur_view text, cur_course text, sessions int,
               banned_until timestamptz, admin boolean, lessons_done bigint, data_rows bigint)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  return query
  select u.id,
         coalesce(u.raw_user_meta_data->>'username', split_part(u.email, '@', 1))::text,
         (u.raw_user_meta_data->>'display_name')::text,
         (u.raw_user_meta_data->>'avatar_url')::text,
         u.created_at, u.last_sign_in_at, p.last_seen,
         coalesce(p.last_seen > now() - interval '2 minutes', false),
         p.device, p.cur_view, p.cur_course, coalesce(p.sessions, 0),
         u.banned_until,
         exists (select 1 from public.admins a where a.user_id = u.id),
         (select count(*) from public.user_data d, jsonb_each_text(case when jsonb_typeof(d.value::jsonb) = 'object' then d.value::jsonb else '{}'::jsonb end) e
           where d.user_id = u.id and d.key like 'studyflow:done:%' and e.value = 'true'),
         (select count(*) from public.user_data d where d.user_id = u.id)
  from auth.users u
  left join public.user_presence p on p.user_id = u.id
  order by coalesce(p.last_seen, u.last_sign_in_at, u.created_at) desc nulls last;
end $$;

create or replace function public.admin_user_detail(p_uid uuid)
returns json language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  return json_build_object(
    'data', (select coalesce(json_agg(json_build_object(
               'key', d.key, 'size', length(d.value), 'updated_at', d.updated_at,
               'count', case when jsonb_typeof(d.value::jsonb) = 'object' then (select count(*) from jsonb_object_keys(d.value::jsonb)) end,
               'done',  case when d.key like 'studyflow:done:%' and jsonb_typeof(d.value::jsonb) = 'object'
                             then (select count(*) from jsonb_each_text(d.value::jsonb) e where e.value = 'true') end)
             order by d.key), '[]'::json)
             from public.user_data d where d.user_id = p_uid),
    'log',  (select coalesce(json_agg(x), '[]'::json) from (
               select a.event, a.detail, a.device, a.created_at from public.activity_log a
               where a.user_id = p_uid order by a.created_at desc limit 60) x));
end $$;

create or replace function public.admin_activity(p_limit int default 100)
returns table (created_at timestamptz, user_id uuid, username text, display_name text, event text, detail text, device text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  return query
  select a.created_at, a.user_id,
         coalesce(u.raw_user_meta_data->>'username', split_part(u.email, '@', 1))::text,
         (u.raw_user_meta_data->>'display_name')::text, a.event, a.detail, a.device
  from public.activity_log a join auth.users u on u.id = a.user_id
  order by a.created_at desc limit least(greatest(p_limit, 1), 500);
end $$;

-- Khóa (p_hours > 0) / mở khóa (p_hours = 0). Khóa sẽ đăng xuất mọi thiết bị.
create or replace function public.admin_set_ban(p_uid uuid, p_hours int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  if p_uid = auth.uid() then raise exception 'Không thể tự khóa chính mình'; end if;
  update auth.users set banned_until = case when p_hours > 0 then now() + make_interval(hours => p_hours) else null end
   where id = p_uid;
  if p_hours > 0 then delete from auth.sessions where user_id = p_uid; end if;
  insert into public.activity_log (user_id, event, detail)
  values (p_uid, case when p_hours > 0 then 'banned' else 'unbanned' end,
          case when p_hours > 0 then 'Bị khóa ' || p_hours || ' giờ bởi admin' else 'Được mở khóa bởi admin' end);
end $$;

create or replace function public.admin_reset_password(p_uid uuid, p_password text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Mật khẩu tối thiểu 6 ký tự'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')), updated_at = now() where id = p_uid;
  delete from auth.sessions where user_id = p_uid;
  insert into public.activity_log (user_id, event, detail) values (p_uid, 'password_reset', 'Admin đặt lại mật khẩu');
end $$;

create or replace function public.admin_set_admin(p_uid uuid, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  if p_uid = auth.uid() and not p_on then raise exception 'Không thể tự gỡ quyền admin của chính mình'; end if;
  if p_on then insert into public.admins (user_id) values (p_uid) on conflict do nothing;
  else delete from public.admins where user_id = p_uid; end if;
end $$;

create or replace function public.admin_delete_user(p_uid uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not admin'; end if;
  if p_uid = auth.uid() then raise exception 'Không thể tự xóa chính mình'; end if;
  delete from auth.users where id = p_uid;   -- user_data, presence, log, mã khôi phục tự xóa theo (cascade)
end $$;

-- 4) Quyền gọi hàm ----------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array['is_admin()', 'touch_presence(text,text,text,text)', 'admin_stats()', 'admin_list_users()',
                           'admin_user_detail(uuid)', 'admin_activity(int)', 'admin_set_ban(uuid,int)',
                           'admin_reset_password(uuid,text)', 'admin_set_admin(uuid,boolean)', 'admin_delete_user(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

-- 5) CHỈ ĐỊNH ADMIN ĐẦU TIÊN – sửa tên đăng nhập (và đuôi domain cho khớp config.js) rồi chạy
insert into public.admins (user_id)
select id from auth.users where email = 'bao@studyflow.app'
on conflict do nothing;

-- Kiểm tra: select u.email from public.admins a join auth.users u on u.id = a.user_id;
