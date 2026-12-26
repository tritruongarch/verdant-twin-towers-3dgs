# Neon Prompt — Verdant Twin Towers 3DGS

## Prompt chuẩn

Phát triển và tối ưu `neon.html` thành trải nghiệm 3D Gaussian Splatting thời gian thực cho hai tháp Verdant phủ cây xanh, ánh sáng neon cyan–magenta–amber, mặt nước phản chiếu, giao thông chuyển động và hậu kỳ điện ảnh (bloom, ACES, vignette, grain). Giữ kiến trúc một tệp, Three.js qua CDN, không thêm dependency nặng và không phá vỡ các preset camera, chế độ ngày/hoàng hôn/đêm, điều khiển chất lượng, chụp ảnh và xuất PLY hiện có.

## Ngân sách hiệu năng

- Mục tiêu 60 FPS trên desktop, tối thiểu 30 FPS trên mobile tầm trung.
- DPR tối đa 1.6 desktop / 1.35 mobile; tự giảm dần khi FPS dưới 42 và khôi phục khi FPS trên 58, có cooldown để tránh dao động.
- Không bật canvas MSAA khi đã render qua PostFX render target.
- Shadow map tối đa 1536; anisotropy tối đa 4; giảm segment của sky/environment sphere.
- Sắp xếp splat theo chiều sâu không thường xuyên hơn 110 ms và chỉ khi camera dịch chuyển đủ ngưỡng.
- Debounce resize/orientationchange; preconnect CDN; chỉ tải font weight thực sự dùng; giảm backdrop blur của glass UI.

## Khung hình và trải nghiệm

- Hero/aerial preset phải thấy trọn ngọn tháp, chân tháp và mặt nước; không cắt chủ thể ở desktop 16:9.
- Tôn trọng `prefers-reduced-motion`: tắt auto-orbit mặc định.
- Viewport cho phép zoom; canvas có `role=img` và aria-label; trạng thái loading dùng `aria-live=polite`.
- Có meta description, theme-color và viewport-fit=cover.

## Kiểm chứng trước khi bàn giao

1. Kiểm tra cú pháp toàn tệp, đặc biệt các khai báo FPS/quality và chuỗi thay thế tự động.
2. Commit trực tiếp lên `main` khi được xác nhận, ghi rõ thay đổi hiệu năng trong commit message.
3. Chờ GitHub Pages deploy, tải lại URL production với cache-busting.
4. Xác minh loading kết thúc, trạng thái Ready, FPS/splat hiển thị, hai tháp trọn khung và không có overlay lỗi.
5. Báo cáo commit hash, URL production và kết quả đo thực tế; không tuyên bố FPS nếu chưa quan sát.
