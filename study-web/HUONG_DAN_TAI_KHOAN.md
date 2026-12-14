# Tài khoản tên đăng nhập + mật khẩu (không cần email, không cần SMTP)

Người dùng chỉ nhập **tên đăng nhập + mật khẩu**. Bên trong, Supabase lưu tên đó dưới dạng
"email ảo" `giabao@studyflow.app` – hệ thống **không gửi bất kỳ email nào**.

## 1. Cấu hình Supabase (5 phút)
1. **Authentication → Sign In / Providers → Email**
   - Bật *Enable Email provider* (để dùng mật khẩu)
   - **TẮT "Confirm email"**  ← bắt buộc, nếu không sẽ không đăng nhập được
   - Bấm Save
2. **Authentication → Emails → SMTP Settings**: TẮT "Enable custom SMTP" (không cần nữa).
3. **SQL Editor → New query** → dán toàn bộ `supabase.sql` → Run.
4. (Tùy chọn) Muốn chỉ admin tạo tài khoản: Sign In / Providers → tắt *Allow new users to sign up*,
   đặt `ALLOW_SIGNUP: false` trong config.js, rồi tạo người dùng ở **Authentication → Users → Add user → Create new user**
   với Email = `tendangnhap@studyflow.app`, nhập mật khẩu, tích *Auto Confirm User*.

## 2. Điền config.js
Project Settings → API: copy *Project URL* và khóa *anon / publishable* vào `config.js`.

## 3. Thêm 3 dòng vào index.html
Ngay TRƯỚC `<script src="./data/data.js"></script>`:
```html
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
<script src="./config.js"></script>
<script src="./sync.js"></script>
```
Chép `config.js`, `sync.js` cạnh index.html → deploy lại lên Cloudflare Pages.

## Người dùng sẽ thấy
- Mở web → màn hình **Đăng nhập / Đăng ký** (khi REQUIRE_LOGIN: true).
- Đăng ký: tên đăng nhập + tên hiển thị + mật khẩu → vào học ngay.
- Tiến độ, câu trả lời, từ đã thuộc, ghi chú… tự lưu lên máy chủ; đăng nhập máy khác là có lại.
- Nút 👤 góc phải dưới: đồng bộ ngay, đổi mật khẩu, đăng xuất.

## Quên mật khẩu
Không có email nên không tự khôi phục được → admin đặt lại bằng lệnh trong cuối file `supabase.sql`.

## Lưu ý
- Không đổi `USERNAME_DOMAIN` sau khi đã có người dùng (sẽ không đăng nhập được tài khoản cũ).
- Gói Free: project bị tạm dừng nếu 7 ngày không ai dùng → vào Dashboard bấm Resume, dữ liệu vẫn còn.
