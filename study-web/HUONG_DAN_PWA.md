# StudyFlow – cài như ứng dụng (PWA)

## 1. Chép file vào thư mục web (cạnh index.html)
manifest.json · sw.js · pwa.js · _headers · thư mục icons/

## 2. Sửa index.html
Trong <head>, thêm (giữ các thẻ meta cũ):
  <link rel="manifest" href="./manifest.json"/>
  <link rel="apple-touch-icon" href="./icons/apple-touch-icon.png"/>
  <meta name="apple-mobile-web-app-title" content="StudyFlow"/>
Đổi <meta name="theme-color" ...> thành content="#ffffff" (nếu đang là màu tối).
Cuối <body>, thêm SAU dòng speech.js:
  <script src="./pwa.js"></script>

## 3. Deploy lại lên Cloudflare Pages (cần HTTPS – Cloudflare có sẵn)
File _headers bảo Cloudflare không giữ cache cũ cho sw.js, manifest.json, data/.

## 4. Cài trên máy
- Android / PC (Chrome, Edge): sau ~4 giây hiện thanh "Cài StudyFlow" → bấm Cài đặt (hoặc menu ⋮ → Cài đặt ứng dụng).
- iPhone / iPad (Safari): Chia sẻ ⬆︎ → Thêm vào MH chính.

## Ghi chú
- Mỗi lần deploy, app tự lấy bản mới khi có mạng; mất mạng thì mở bản đã lưu.
- Muốn xóa sạch bộ nhớ cũ của app: đổi dòng VERSION trong sw.js (studyflow-v1 → v2) rồi deploy.
- Đăng nhập / đồng bộ Supabase và đọc âm thanh vẫn hoạt động bình thường; dữ liệu học cần mạng để đồng bộ.
- Phím tắt khi nhấn giữ icon (Android): Flashcards, Luyện tập.
