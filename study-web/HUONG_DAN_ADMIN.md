# Tài khoản quản trị StudyFlow

## 1. Cài trên Supabase
SQL Editor → New query → dán TOÀN BỘ admin.sql.
Ở cuối file, sửa 'giabao@studyflow.app' thành <tên đăng nhập của bạn>@<USERNAME_DOMAIN> → Run.
Kiểm tra: select u.email from public.admins a join auth.users u on u.id = a.user_id;

## 2. Thêm file vào web (cạnh index.html)
admin.html · activity.js
Trong index.html, thêm SAU dòng sync.js:
  <script src="./activity.js"></script>
Deploy lại lên Cloudflare.

## 3. Dùng
- Vào https://<tên>.pages.dev/admin.html (hoặc bấm nút 🛡 Quản trị trên header khi đăng nhập bằng tài khoản admin).
- Người không phải admin đăng nhập vào trang này sẽ bị từ chối; mọi hàm quản trị đều kiểm tra quyền trên máy chủ.
