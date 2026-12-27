# Kế hoạch menu Tạo Video

**Đã duyệt và làm xong đợt 1 ngày 25/12/2026.** Đợt 2 đang làm: đã có chuyển cảnh, chuyển động ảnh và nhạc nền.

Xem giao diện: mở [xem-thu.html](xem-thu.html) bằng trình duyệt, bấm thử được. Ảnh chụp: [ngang 16:9](ngang-16-9.png), [dọc 9:16](doc-9-16.png), [dự án mới](du-an-moi.png), [xuất video](xuat-video.png), [giao diện tối](giao-dien-toi.png).

**Thay đổi ngày 27/12/2026:** bỏ các hình minh họa vẽ sẵn (hồ, mây, mưa…). Mỗi cảnh có màu nền, ảnh riêng và bố cục: 4 bố cục cho cảnh chỉ có chữ, 6 bố cục cho cảnh có ảnh. Dự án cũ mở lên tự chuyển sang màu nền. Hai mẫu khởi đầu có ảnh sẵn: bài giảng "HTML là gì?" (7 cảnh, 16:9) và video ngắn giới thiệu CIT Voice Studio (6 cảnh, 9:16). Ảnh minh họa dựng từ [anh-mau.html](anh-mau.html), ảnh giao diện là ảnh chụp thật của ứng dụng. Bản xem thử và ảnh chụp ở trên là giao diện trước thay đổi này.

## Người dùng làm được gì

Giáo viên đưa ảnh trang chiếu vào, gõ lời giảng cho từng trang, chọn giọng rồi xuất MP4. Người làm nội dung dùng đúng luồng đó với khung dọc 9:16.

1. **Dự án mới**: chọn Bài giảng, Video ngắn, Dự án trống, hoặc nhập nhiều ảnh trang chiếu cùng lúc (mỗi ảnh một cảnh, xếp theo tên tệp).
2. **Soạn từng cảnh**: tiêu đề, lời thuyết minh, giọng, tốc độ, ảnh, bố cục, màu nền. Kéo thẻ để đổi thứ tự.
3. **Tạo giọng**: thời lượng cảnh lấy theo audio thật. Chấm xanh là đã có giọng, cam là đã sửa nên cần tạo lại, xám là chưa tạo.
4. **Đổi khung 16:9 và 9:16** bất cứ lúc nào. Chữ tự xếp lại, ảnh giữ nguyên tỷ lệ.
5. **Xuất video**: app tự tạo các giọng còn thiếu, rồi ghép thành MP4. Dừng giữa chừng vẫn giữ các giọng đã tạo.

## Cách làm

| Phần | Cách làm | Lý do |
|---|---|---|
| Giọng đọc | Dùng lại phần tạo giọng và phụ đề đang có, gồm từ điển phát âm và giọng nhân bản | Giọng trong video giống hệt các menu khác |
| Vẽ khung hình | Vẽ trên canvas, dùng chung cho xem trước và xuất | Xem sao thì xuất ra vậy |
| Mã hóa MP4 | WebCodecs có sẵn trong WebView2, thêm một thư viện nhỏ để đóng gói MP4 | Không phải kèm ffmpeg vào bộ cài |
| Lưu dự án | Thư mục riêng trên đĩa cạnh lịch sử, tự lưu sau mỗi lần sửa | Bộ nhớ trình duyệt của app bị xóa mỗi lần tắt |
| Ghi MP4 | Gửi từng phần xuống đĩa | Tránh đầy RAM với video dài |
| Nhãn AI | Ghi thẻ "tạo bởi AI" vào MP4 | Giữ cách app đang làm với WAV và MP3 |

**Đã đo** trên máy phát triển (Windows 11, Edge/WebView2 159, bản WebView2 chạy trong cửa sổ ẩn):

- 10 ảnh, video 28 giây: ghép Full HD mất 5–7 giây. 30 cảnh có sẵn giọng: khoảng 10 giây.
- Kiểm tra file bằng ffmpeg ở cả hai khung: không khung hình nào sai cảnh, giọng luôn vào đúng 0,3 giây sau đầu cảnh.
- Tắt sát lúc đang sửa rồi mở lại: dự án còn nguyên.
- Bấm Dừng, ổ đĩa đầy (giả lập): báo rõ lý do, không để lại file dở dang, giọng đã tạo vẫn còn.

**Chưa kiểm chứng:** máy yếu 4–8 GB RAM, macOS và Linux. Nơi nào không mã hóa được, nút Xuất sẽ báo rõ lý do. Phương án dự phòng là PyAV, làm gói tải nặng thêm khoảng 20–30 MB và cần rà giấy phép trước.

## Chia đợt

### Đợt 1: dùng được từ đầu đến cuối

- [x] Menu Tạo Video, giao diện như bản mẫu, sáng và tối, tiếng Việt và tiếng Anh
- [x] Dự án: tạo, tự lưu, mở lại, đổi tên, xóa
- [x] Nhập ảnh PNG, JPG, WebP; ba mẫu khởi đầu
- [x] Tạo giọng từng cảnh và cả bài, phát thử có tiếng
- [x] Phụ đề gắn trên hình, xuất kèm tệp SRT
- [x] Xuất MP4 720p và 1080p, có tiến độ và nút Dừng
- [x] Video lưu mặc định vào thư mục dự án, chọn được thư mục khác; nút mở thư mục dự án
- [x] Kiểm thử tự động; thử với 30 cảnh, ổ đĩa đầy, dừng giữa chừng

**Đạt khi** nhập 10 ảnh trang chiếu, gõ lời, xuất được MP4 ở cả hai khung, hình khớp tiếng. Tắt app mở lại, dự án còn nguyên.

### Đợt 2: đỡ công cho giáo viên

- [ ] Nhập thẳng PDF, mỗi trang một cảnh (cần thêm bộ hiển thị PDF)
- [x] Nhạc nền, tự nhỏ lại khi có giọng đọc, lặp lại cho đủ video
- [x] Chuyển cảnh (5 kiểu, chọn cho từng cảnh hoặc mọi cảnh), phóng to hoặc thu nhỏ ảnh dần. Chuyển cảnh nằm trong 0,6 giây đầu của cảnh mới nên video không dài thêm
- [x] Bố cục Nguyên ảnh không để chữ đè lên ảnh, bật tắt được chữ trên từng cảnh
- [ ] Logo trường và màu chủ đạo

**Chưa làm:** đọc trực tiếp PowerPoint (xuất ra ảnh hoặc PDF trước), tạo hình bằng AI, dựng phim nhiều lớp.
