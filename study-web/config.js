/* ==== Cấu hình tài khoản & đồng bộ (Supabase) ====
   Lấy ở Supabase Dashboard → Project Settings → API (Data API / API Keys):
   - SUPABASE_URL : Project URL, dạng https://xxxx.supabase.co
   - SUPABASE_KEY : khóa "anon" / "publishable"  (KHÔNG dùng service_role / secret)
   Để trống 2 giá trị → web chạy offline như cũ (chỉ lưu trên trình duyệt). */
window.STUDYFLOW_CONFIG = {
  SUPABASE_URL: 'https://nwhcdbagzvqfmlvgvsje.supabase.co',
  SUPABASE_KEY: 'sb_publishable_OrPZmIM3o8oXy2yMceyJnQ_Yy7wg3Mr',
  REQUIRE_LOGIN: true,               // true = bắt buộc đăng nhập mới vào học được
  ALLOW_SIGNUP: true,                // false = chỉ admin tạo tài khoản, người dùng không tự đăng ký
  USERNAME_DOMAIN: 'studyflow.app'   // đuôi email "ảo" ghép sau tên đăng nhập (không gửi mail nào cả)
};
