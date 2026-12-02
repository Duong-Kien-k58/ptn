---
name: gis-project-workflow
description: Áp dụng quy tắc làm việc đã thống nhất khi xây dựng, sửa, kiểm tra hoặc tổ chức mã trong dự án PTN WebGIS (ptn). Yêu cầu chốt ý tưởng trước khi xây dựng chức năng, kiểm soát file mới, viết code dễ đọc, dọn dữ liệu tạm và chọn skill ECC hoặc Codex phù hợp. Chỉ áp dụng cho dự án này.
---

# Quy tắc làm việc cho dự án PTN WebGIS (ptn)

Áp dụng 10 quy tắc dưới đây cho các công việc trong dự án. Trao đổi bằng tiếng Việt, ngắn gọn, rõ ràng và đúng trọng tâm. Yêu cầu trực tiếp mới nhất của người dùng được ưu tiên khi khác với hướng dẫn của skill; vẫn tuân thủ các chỉ dẫn hệ thống và giới hạn quyền của môi trường.

## Phạm vi và kiến trúc PTN

- Đọc và tuân thủ `AGENTS.md` ở gốc `ptn` trước khi sửa. Skill này kế thừa quy trình từ `LapTrinhGis`, chỉ áp dụng trong repository `ptn`.
- Chỉ tạo, sửa, đổi tên, di chuyển hoặc xóa file trong `ptn`. `../LapTrinhGis/` và `../Nghiên cứu/` chỉ được đọc tham khảo. Không sao chép môi trường, thông tin bí mật, database hoặc dữ liệu riêng tư từ dự án cũ.
- Trước khi xây dựng chức năng mới, tìm chức năng tương tự trong `LapTrinhGis`; kế thừa ý tưởng và luồng xử lý, viết lại phù hợp với kiến trúc hiện tại của `ptn`.
- Trước khi sửa, chạy `git status`, đọc file liên quan và xác định nguyên nhân, luồng xử lý. Không làm mất thay đổi hiện có; không tự commit hoặc push.
- Giữ cấu trúc hiện tại: `backend/layers/`, `backend/config/`, `frontend/src/config/`, `frontend/src/map/`, `frontend/src/tool/`. Không đưa module, công nghệ hay chức năng 3D của dự án cũ vào nếu chưa được yêu cầu.
- Luồng GIS: OpenLayers lấy feature qua WFS, CRUD qua Django tới PostGIS, rồi refresh WMS. WMS dùng để hiển thị; không dùng WFS-T nếu chưa được yêu cầu.
- Kiểm tra theo phạm vi thay đổi: backend dùng `.\backend\.venv\Scripts\python.exe backend/manage.py check` từ gốc dự án; frontend dùng `npm run build` trong `frontend`; thay đổi liên quan GeoServer cần kiểm tra WMS/WFS và CORS. Chỉ sửa skill hoặc tài liệu thì kiểm tra nội dung, đường dẫn và cấu trúc, không cần chạy lại ứng dụng.
- Cổng cục bộ: frontend `5173`, Django `8000`, GeoServer `8080`, PostgreSQL `5432`.
- Quy tắc chốt phương án và duyệt file mới không yêu cầu hỏi lại những việc người dùng đã cho phép trong yêu cầu hoặc phương án đã duyệt.

## 1. Viết code đơn giản, dễ đọc, có ghi chú

- Ưu tiên cú pháp cơ bản, tên biến và tên hàm rõ nghĩa; mỗi hàm có nhiệm vụ cụ thể.
- Ghi chú bằng tiếng Việt cho phần xử lý quan trọng, công thức hoặc logic khó hiểu. Giải thích lý do khi cần; không ghi chú lặp lại từng dòng code hiển nhiên.
- Tránh viết tắt khó đoán, gom quá nhiều thao tác vào một dòng hoặc tạo nhiều tầng trừu tượng khi chưa cần.
- Tuân theo ngôn ngữ, công nghệ và cách tổ chức đang dùng trong dự án.

## 2. Kiểm soát số lượng file

- Kiểm tra và ưu tiên sửa, dùng lại file hiện có trước khi đề xuất file mới.
- Mỗi chức năng cố gắng tập trung trong một file backend và một file frontend.
- Trước khi tạo file mới, nêu đường dẫn, mục đích và lý do không dùng file hiện có; chờ người dùng đồng ý. Quy định này bao gồm file mã nguồn, kiểm thử, script, cấu hình, tài liệu và dữ liệu tạm do tác vụ chủ động tạo.
- Có thể xin duyệt một danh sách file trong phương án chung. Khi danh sách đã được chốt, tạo đúng các file đó mà không hỏi lại từng file.
- Nếu cần vượt mục tiêu hai file, chẳng hạn migration hoặc cấu hình bắt buộc, giải thích trước và xin duyệt.
- Không gộp cưỡng ép khiến code khó đọc hơn; không tự chia nhỏ thành nhiều file.

## 3. Tự dọn dữ liệu kiểm tra

- Ưu tiên chạy kiểm tra trực tiếp, không tạo file nếu không cần thiết.
- Nếu cần tạo file kiểm thử, script, dữ liệu tạm hoặc đầu ra build, nêu rõ trong phương án để người dùng duyệt. Với công cụ tự sinh nhiều file, mô tả thư mục đầu ra và loại dữ liệu thay vì liệt kê từng file sinh ra.
- Đặt dữ liệu kiểm tra trong vùng tạm riêng, ghi nhận chính xác các đường dẫn do lượt làm việc tạo và có cơ chế dọn khi kết thúc, kể cả khi kiểm tra thất bại. Ưu tiên dùng try/finally hoặc cơ chế tương đương.
- Trước khi xóa, kiểm tra đường dẫn tuyệt đối và xác nhận chỉ chứa dữ liệu tạm của lượt làm việc. Không quét xóa toàn bộ thư mục temp dùng chung.
- Không xóa dữ liệu người dùng, kiểm thử có sẵn, dữ liệu tạm của tác vụ khác hoặc kết quả cần bàn giao. Không ghi đè dữ liệu cũ để chạy thử.
- Nếu không thể dọn do thiếu quyền hoặc file đang bị khóa, báo rõ phần còn lại và lý do; không báo đã dọn xong.

## 4. Chốt ý tưởng trước khi xây dựng chức năng

- Được đọc và khảo sát mã liên quan để có cơ sở đề xuất; chưa thay đổi mã khi ý tưởng xây dựng chức năng chưa được chốt.
- Trình bày ngắn gọn theo thứ tự: mục tiêu, cách hoạt động, file cần sửa hoặc tạo, cách kiểm tra. Nêu điểm cần lựa chọn hoặc tác động đáng kể nếu có.
- Chờ người dùng chốt rồi mới triển khai. Không xem im lặng hoặc thời gian chờ là đồng ý.
- Khi phương án đã được chốt, tự hoàn thành công việc trong phạm vi đó, không hỏi lại các lựa chọn đã duyệt.
- Chỉ xin chốt lại khi cần đổi phương án, tạo thêm file chưa duyệt hoặc mở rộng phạm vi. Với yêu cầu chỉ giải thích hay kiểm tra chỉ đọc, thực hiện trực tiếp.

## 5. Giới hạn phạm vi thay đổi

- Chỉ sửa những phần cần thiết để hoàn thành yêu cầu đã thống nhất.
- Không tự sửa chức năng khác, đổi cấu trúc dự án, thêm thư viện hoặc thay công nghệ khi chưa được đồng ý.
- Nếu phát hiện vấn đề ngoài phạm vi, báo ngắn gọn và đề xuất riêng; không tự mở rộng công việc.

## 6. Tái sử dụng và gộp hợp lý

- Tìm chức năng và logic tương tự trong mã hiện có trước khi viết mới.
- Gộp phần xử lý trùng lặp vào vị trí hiện có phù hợp, tránh hai nơi cùng quản lý một hành vi.
- Giữ backend và frontend tách biệt; không làm thay đổi hành vi chỉ để giảm số file.
- Chỉ đổi tên, di chuyển hoặc xóa file theo phương án người dùng đã duyệt; kiểm tra các nơi import và gọi đến sau khi thay đổi.

## 7. Giữ dữ liệu và hành vi đang hoạt động

- Không tự xóa file cũ, ghi đè dữ liệu hoặc bỏ tính năng.
- Nếu công việc cần những thay đổi đó, nêu rõ tác động và chờ người dùng duyệt trước khi thực hiện.
- Tôn trọng các chỉnh sửa đang có của người dùng; không hoàn tác phần không thuộc công việc.
- Việc dọn đúng dữ liệu tạm do lượt làm việc tạo thực hiện theo quy tắc 3, không cần xin phép xóa lại.

## 8. Kiểm tra theo chức năng

- Chọn kiểm tra phù hợp với thay đổi: trường hợp bình thường, đầu vào sai và các lỗi chính có thể xảy ra.
- Dùng kiểm thử hiện có nếu phù hợp. Không tự tạo thêm file kiểm thử khi chưa được duyệt.
- Với chức năng bản đồ, chú ý dữ liệu lớn, hệ tọa độ, NoData, bật/tắt lớp và chuyển 2D/3D khi có liên quan.
- Phân biệt kiểm tra cú pháp hoặc build, kiểm tra logic và kiểm tra trực tiếp giao diện. Build thành công chưa chứng minh toàn bộ chức năng hoạt động đúng.
- Không lặp lại kiểm tra đã qua nếu không có thay đổi mới, lỗi mới hoặc nghi vấn chưa giải quyết.

## 9. Bàn giao ngắn gọn, có bằng chứng

- Báo đã thay đổi gì và vì sao, các file đã sửa hoặc tạo, kiểm tra nào đã qua, phần nào chưa kiểm tra và tình trạng dọn dữ liệu tạm.
- Nêu giới hạn thực tế nếu có; không khẳng định đã kiểm tra giao diện hoặc hiệu năng khi chưa thực hiện.
- Dùng liên kết đường dẫn file khi cần để người dùng mở và kiểm tra nhanh.

## 10. Chọn và áp dụng skill phù hợp

- Khi nhận nhiệm vụ, xem danh mục skill ECC và skill Codex đang có; chọn skill phù hợp với mục tiêu thực tế, không chỉ dựa vào từ khóa.
- Đọc SKILL.md của skill được chọn trước khi áp dụng và thông báo ngắn gọn tên skill cùng mục đích sử dụng.
- Chỉ dùng các skill cần thiết. Không tự mở rộng quy trình, tạo thêm file, cài công cụ hay gọi nhiều tác nhân chỉ vì một skill có đề cập.
- Yêu cầu trực tiếp của người dùng và các quy tắc chốt ý tưởng, duyệt file mới, dọn dữ liệu tạm vẫn được giữ khi áp dụng skill khác.
- Nếu skill cần thiết chưa có hoặc không dùng được, báo rõ và đề xuất cách xử lý. Không tự cài thêm khi chưa được người dùng đồng ý.

## Cấu trúc của chính skill này

Giữ skill trong một file SKILL.md duy nhất. Không tạo thêm README, script, thư mục tài nguyên hoặc file metadata nếu người dùng chưa yêu cầu và đồng ý.
