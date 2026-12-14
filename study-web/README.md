# StudyFlow – Ứng dụng tự học JLPT N5→N2 & TOEIC 785→850 từ giáo trình Excel

Web tĩnh (HTML/CSS/JS thuần) – không cần npm, database hay API key.

## Chức năng
| Trang | Nội dung |
|---|---|
| Tổng quan | Tiến độ, độ chính xác bài tập, số từ đã thuộc, chuỗi ngày học, nút "Học tiếp" |
| Bài học | Toàn bộ nội dung từng buổi. **Ô dropdown trong Excel → ô chọn trên web**, câu trắc nghiệm A/B/C/D → thẻ bấm chọn, ô gõ đáp án → ô nhập; chấm điểm ngay, hiện đáp án/giải thích sau khi trả lời; "Đã thuộc?" → nút bật/tắt; ghi chú riêng từng bài; tự đánh dấu hoàn thành khi đúng ≥ 80% |
| Từ vựng | Danh sách từ / Kanji: tìm kiếm, lọc theo bài, lọc đã thuộc / chưa thuộc |
| Flashcards | Lật thẻ 3D, vuốt, trộn thẻ, học theo bài hoặc chỉ từ chưa thuộc, đánh dấu đã thuộc |
| Luyện tập | (1) Bài tập theo bài kèm điểm; (2) Trắc nghiệm từ vựng: Từ→Nghĩa, Nghĩa→Từ, tự luận; lịch sử điểm |
| Theo dõi | Sheet Theo dõi / Error Log thành bảng nhập liệu (thêm/xóa dòng); bảng kết quả từng bài tự động |
| Lộ trình | Các sheet Hướng dẫn / Lộ trình / Lịch học, có nút mở bài |
| Ghi chú | Ghi chú chung + tất cả ghi chú theo bài; sao lưu / khôi phục toàn bộ dữ liệu (.json) |

## Bước 1 – Tạo dữ liệu từ Excel
1. Chép 5 file Excel vào `excel/`.
2. Nhấp đúp `build.bat` (hoặc `python tools/build_data.py`). Cần Python 3.8+, không cần cài thư viện.
3. Màn hình in số bài, số ô tương tác, số câu tự chấm của từng khóa. Kết quả: `data/data.js`.

### Web nhận bài tập từ Excel như thế nào
- Ô có **Data Validation dạng List** (dropdown) → ô chọn.
- Đáp án lấy từ **công thức chấm điểm**: `IF(H40="B",…)`, `IF(UPPER(TRIM(H40))="B",…)`, `IF(H40=N40,…)` (N40 có thể ở cột ẩn), `SUMPRODUCT((H40:H43=N40:N43)*1)`.
- Bảng có cột tiêu đề `A`, `B`, `C`, `D` + ô chọn A–D → hiển thị dạng thẻ trắc nghiệm.
- Cột tiêu đề chứa "Đáp án" / "Giải thích" chỉ hiện sau khi trả lời. Cột/dòng ẩn trong Excel không hiển thị.
- Ô công thức (Quiz: 0/4, kết quả ✓/✗…) không hiển thị nguyên văn – web tự tính.

## Bước 2 – Chạy: mở `index.html`, hoặc `python -m http.server 8000`.

## Bước 3 – Deploy: Cloudflare Pages / Vercel / Netlify (Framework: Other, Build command trống) hoặc IIS. Nhớ kèm `data/data.js`.

## Dữ liệu người học
Lưu trong localStorage (mỗi trình duyệt một bản). Dùng Sao lưu / Khôi phục ở trang Ghi chú để chuyển máy.
