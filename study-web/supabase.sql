-- =====================================================================
-- StudyFlow – Supabase setup (chạy được nhiều lần, không mất dữ liệu)
-- Supabase → SQL Editor → New query → dán TOÀN BỘ file → Run
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Bảng dữ liệu học của người dùng (bản chính, mọi thiết bị đọc từ đây)
-- ---------------------------------------------------------------------
create table if not exists public.user_data (
  user_id    uuid        not null references auth.users(id) on delete cascade,
  key        text        not null,          -- vd: studyflow:done:N5, studyflow:in:TOEIC
  value      text,                           -- JSON dạng chuỗi
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.user_data enable row level security;

-- Quyền bảng (bắt buộc với project Supabase mới) + RLS: mỗi người chỉ thấy dữ liệu của mình
grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on table public.user_data to authenticated;
revoke all on table public.user_data from anon;

drop policy if exists "own_select" on public.user_data;
drop policy if exists "own_insert" on public.user_data;
drop policy if exists "own_update" on public.user_data;
drop policy if exists "own_delete" on public.user_data;
create policy "own_select" on public.user_data for select to authenticated using ((select auth.uid()) = user_id);
create policy "own_insert" on public.user_data for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "own_update" on public.user_data for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "own_delete" on public.user_data for delete to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------
-- 2) Mã khôi phục (quên mật khẩu không cần email)
--    Chỉ lưu bản băm bcrypt của mã; không ai đọc trực tiếp được bảng này.
-- ---------------------------------------------------------------------
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.account_recovery (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  code_hash    text not null,
  failed       int  not null default 0,
  locked_until timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.account_recovery enable row level security;   -- không có policy → không truy cập trực tiếp
revoke all on table public.account_recovery from anon, authenticated;

-- 2a) Người đang đăng nhập tạo / thay mã khôi phục của chính mình
create or replace function public.set_recovery_code(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if length(v_code) < 12 then raise exception 'recovery code too short'; end if;
  insert into public.account_recovery (user_id, code_hash)
  values (auth.uid(), extensions.crypt(v_code, extensions.gen_salt('bf')))
  on conflict (user_id) do update
    set code_hash = excluded.code_hash, failed = 0, locked_until = null, updated_at = now();
end $$;

-- 2b) Kiểm tra tài khoản hiện tại đã có mã chưa
create or replace function public.has_recovery_code()
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from public.account_recovery where user_id = auth.uid());
$$;

-- 2c) Đặt lại mật khẩu bằng mã khôi phục (gọi khi CHƯA đăng nhập)
--     Sai 5 lần → khóa 15 phút. Dùng xong mã bị hủy (web tự cấp mã mới).
create or replace function public.reset_password_with_code(p_email text, p_code text, p_new_password text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid  uuid;
  v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
  r      public.account_recovery%rowtype;
begin
  if length(coalesce(p_new_password, '')) < 6 then return 'weak_password'; end if;
  select id into v_uid from auth.users where email = lower(trim(p_email));
  if v_uid is null then perform pg_sleep(0.3); return 'invalid'; end if;
  select * into r from public.account_recovery where user_id = v_uid;
  if not found then perform pg_sleep(0.3); return 'invalid'; end if;
  if r.locked_until is not null and r.locked_until > now() then return 'locked'; end if;
  if r.code_hash <> extensions.crypt(v_code, r.code_hash) then
    update public.account_recovery
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '15 minutes' else null end
     where user_id = v_uid;
    return 'invalid';
  end if;
  update auth.users
     set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = v_uid;
  delete from public.account_recovery where user_id = v_uid;     -- mã dùng một lần
  return 'ok';
end $$;

revoke all on function public.set_recovery_code(text) from public, anon;
revoke all on function public.has_recovery_code() from public, anon;
revoke all on function public.reset_password_with_code(text, text, text) from public;
grant execute on function public.set_recovery_code(text) to authenticated;
grant execute on function public.has_recovery_code() to authenticated;
grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;


-- ---------------------------------------------------------------------
-- 3) Ảnh đại diện & ảnh bìa – Supabase Storage, bucket "profiles"
--    Ảnh xem công khai qua URL; mỗi người chỉ tải lên / xóa trong thư mục <user_id>/ của mình.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profiles', 'profiles', true, 5242880, array['image/webp','image/jpeg','image/png'])
on conflict (id) do update
  set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/webp','image/jpeg','image/png'];

drop policy if exists "profiles_read"   on storage.objects;
drop policy if exists "profiles_insert" on storage.objects;
drop policy if exists "profiles_update" on storage.objects;
drop policy if exists "profiles_delete" on storage.objects;
create policy "profiles_read" on storage.objects for select to authenticated
  using (bucket_id = 'profiles' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "profiles_insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'profiles' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "profiles_update" on storage.objects for update to authenticated
  using (bucket_id = 'profiles' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "profiles_delete" on storage.objects for delete to authenticated
  using (bucket_id = 'profiles' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------
-- 4) (Admin) Báo cáo tiến độ – chỉ xem trong SQL Editor
-- ---------------------------------------------------------------------
create or replace view public.v_progress with (security_invoker = true) as
select coalesce(u.raw_user_meta_data->>'username', u.email)           as username,
       u.raw_user_meta_data->>'display_name'                           as display_name,
       split_part(d.key, ':', 3)                                       as course,
       (select count(*) from jsonb_each(d.value::jsonb) e where e.value = 'true') as lessons_done,
       d.updated_at
from public.user_data d join auth.users u on u.id = d.user_id
where d.key like 'studyflow:done:%';
revoke all on public.v_progress from anon, authenticated;

-- =====================================================================
-- LỆNH ADMIN (bỏ "--" đầu dòng rồi chạy)
-- =====================================================================
-- Tiến độ:             select * from public.v_progress order by username, course;
-- Dữ liệu 1 người:     select key, length(value) as size, updated_at from public.user_data d join auth.users u on u.id=d.user_id where u.email='giabao@studyflow.app';
-- Danh sách tài khoản: select raw_user_meta_data->>'username' username, raw_user_meta_data->>'display_name' name, created_at, last_sign_in_at from auth.users order by created_at desc;
-- Đặt lại mật khẩu:    update auth.users set encrypted_password = extensions.crypt('MatKhauMoi123', extensions.gen_salt('bf')) where email = 'giabao@studyflow.app';
-- Mở khóa mã khôi phục: update public.account_recovery set failed=0, locked_until=null where user_id=(select id from auth.users where email='giabao@studyflow.app');
-- Xóa tài khoản:       delete from auth.users where email = 'giabao@studyflow.app';
