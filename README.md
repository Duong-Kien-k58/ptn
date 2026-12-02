# PTN WebGIS

PTN WebGIS chạy trực tiếp trên máy, theo mô hình quen thuộc của `LapTrinhGis`:

`OpenLayers (Vite) → WFS/WMS (GeoServer) → Django API → PostGIS`

Docker không còn là một phần của dự án. Hệ thống chạy trực tiếp bằng Vite, Django, GeoServer và PostgreSQL/PostGIS trên máy cục bộ.

## Chuẩn bị dữ liệu

1. Tạo một database PostgreSQL/PostGIS mới trên máy.
2. Khôi phục bản sao lưu của database `webgis` vào database mới đó.
3. Tạo workspace và các layer tương ứng trên GeoServer cục bộ, trỏ đến database vừa khôi phục.
4. Sao chép `.env.example` thành `.env`, rồi điền tên database, tài khoản PostgreSQL và tài khoản GeoServer của máy.

Các tên layer trong `frontend/src/map/map.js` và `backend/layers/vector.py` phải khớp workspace/layer đã xuất bản trong GeoServer.

## Chạy backend

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python manage.py migrate
python manage.py check
python manage.py runserver
```

Backend mặc định chạy tại `http://localhost:8000`.

## Chạy frontend

```powershell
cd frontend
npm install
npm run dev
```

Frontend chạy tại `http://localhost:5173`. Vite chuyển tiếp `/api` tới Django và `/geoserver` tới GeoServer cục bộ (`http://localhost:8080`).

## Giữ frontend và backend hoạt động khi phát triển

Chạy backend và frontend trong **hai terminal riêng**. Không đóng terminal tương ứng khi vẫn muốn dịch vụ tiếp tục hoạt động.

```powershell
# Terminal Backend
cd backend
.\.venv\Scripts\python.exe manage.py runserver
```

```powershell
# Terminal Frontend
cd frontend
npm run dev
```

- Lệnh backend ở trên dùng trực tiếp Python trong `.venv`, không cần kích hoạt môi trường hoặc đổi ExecutionPolicy. Nếu dùng `python manage.py runserver`, cần kích hoạt `.venv` trước.
- Django và Vite được thiết kế tiếp tục chạy cho đến khi người dùng nhấn `Ctrl+C`, đóng terminal, tắt máy hoặc có lỗi khởi động.
- Cấu hình Vite bật `CI=true` riêng khi chạy dev/preview để không tự thoát nếu đầu vào terminal (`stdin`) bị đóng. Các phím tắt terminal `h/r/q` không bật; dùng `Ctrl+C` để dừng. Tự cập nhật giao diện khi sửa code vẫn hoạt động. Vite giữ log trên terminal bằng `clearScreen: false`.
- Nếu thấy lỗi cổng đã được sử dụng, kiểm tra xem một phiên backend (`8000`) hoặc frontend (`5173`) khác có đang chạy hay không trước khi mở thêm phiên mới.
- Khi dịch vụ tự dừng, giữ lại những dòng cuối trong terminal để xác định nguyên nhân. Thông báo `ERR_CONNECTION_REFUSED` trong trình duyệt chỉ cho biết không kết nối được dịch vụ, không cho biết vì sao tiến trình đã dừng.
- Địa chỉ kiểm tra nhanh: `http://localhost:8000/api/health/` cho backend và `http://localhost:5173` cho frontend.

## Lưu ý

- Hệ thống có đăng ký, đăng nhập, hồ sơ cá nhân, đổi mật khẩu và phân quyền `student`/`admin`. Các API thêm, sửa, xóa dữ liệu vector và raster yêu cầu quyền quản trị viên.
- Migration chỉ quản lý tài khoản và metadata của ứng dụng. Không dùng migration để tạo lại các bảng dữ liệu GIS; dự án sử dụng các bảng PostGIS đã được khôi phục.

## Tìm và sửa chức năng frontend

Các chức năng được nối với mã menu trong `frontend/src/main.js`. Những menu chỉ khác loại dữ liệu hoặc tham số dùng chung một bộ xử lý; không cần một file chuyển tiếp cho mỗi nút.

| File/thư mục trong `frontend/src/tool/` | Trách nhiệm |
| --- | --- |
| `crudManager.js` | Chọn/vẽ đối tượng, biểu mẫu thuộc tính, API thêm/sửa/xóa vector và làm mới WMS |
| `rasterManager.js` | Biểu mẫu, preview GeoTIFF, API thêm/sửa/xóa và đồng bộ danh sách raster |
| `dataManagement/searchData.js` | Tìm thuộc tính và định vị đối tượng qua WFS |
| `dataManagement/viewData.js` | Bảng dữ liệu vector và thông tin/pixel raster |
| `layerStyleTool.js` | Cấu hình tám menu trình bày, dựng SLD, kiểm tra WMS và lưu style trong trình duyệt |
| `layerOverviewTool.js` | Bản đồ tổng quan vector/raster |
| `mapConfiguration/systemSettings.js` | Cấu hình hệ thống và sáu cấu hình hiển thị theo loại lớp |
| `mapConfiguration/userManagement.js` | Quản lý tài khoản và phân quyền |
| `otherTools/layerCatalog.js` | Mục lục lớp và cấu hình tám menu bật/tắt theo loại dữ liệu |
| `otherTools/identify.js` | Tra cứu vector/pixel raster và tô sáng đối tượng |
| `otherTools/account.js` | Đăng nhập, đăng ký, hồ sơ, đổi mật khẩu, đăng xuất |
| `otherTools/measurement.js` | Đo khoảng cách, diện tích và nét vẽ tạm |
| `otherTools/mapControls.js` | Phóng to, thu nhỏ, về Việt Nam và toàn màn hình |
| `otherTools/mapInfo.js` | Tọa độ WGS84/VN2000, tỷ lệ và thống kê lớp |
| `otherTools/ui.js` | Toolbar, tìm công cụ, menu accordion và thông báo |
| `otherTools/locationSearch.js` | Tìm vị trí theo địa danh hoặc tọa độ |
| `otherTools/support.js` | Hướng dẫn và kiểm tra dịch vụ |
| `apiClient.js`, `panelUtils.js` | Gửi API/CSRF và quản lý panel |

Cấu hình lớp, URL WMS/WFS và khởi tạo OpenLayers nằm trong `frontend/src/map/map.js`. Khi nhấp bản đồ, WMS GetFeatureInfo xác định mã đối tượng; vector được đọc lại qua WFS với `EPSG:4326` trước khi tra cứu hoặc sửa/xóa. Raster đọc giá trị pixel qua WMS. CRUD gửi tới Django, ghi PostGIS rồi làm mới WMS; không dùng WFS-T.

Quy ước đọc và sửa code:

- Bắt đầu từ mã `data-section` hoặc `data-crud-action` trong `frontend/index.html`, theo `createFeatureRegistry()` trong `main.js` tới bộ xử lý tương ứng.
- Tên file và hàm dùng tiếng Anh; ghi chú tiếng Việt giải thích quy tắc, công thức, đơn vị hoặc lý do xử lý, tránh nhắc lại lệnh hiển nhiên.
- `open()` mở chức năng; `close()` đóng và dọn tương tác. Chọn/vẽ hoặc preview chưa ghi database.
- `ptn-tool-activate` đóng công cụ xung đột; `ptn-data-changed` thông báo dữ liệu đã lưu. Giữ mã menu và khóa lưu style để nhận diện cấu hình cũ.
- Dùng lại file hiện có; giữ bộ xử lý lớn riêng theo trách nhiệm, tránh gộp cưỡng ép. Sau khi sửa, chạy build và kiểm tra chức năng liên quan.

“Quên mật khẩu” hiện có hướng dẫn, chưa có luồng gửi email đặt lại mật khẩu. Cấu hình trình bày và khung nhìn lưu trong trình duyệt bằng `localStorage`; không tự ghi cấu hình máy chủ hoặc style lên GeoServer.

## Database PTN sau khi chuyển dữ liệu

- Django và PostGIS Store trong workspace GeoServer `ptn` cùng trỏ tới database `ptn`, schema `public`.
- Lớp điểm hành chính dùng `tthc` (34 điểm), với các trường `tentinh`, `tinhly`, `nguontd`, `loaidiem`.
- PTN sử dụng 9 lớp vector cùng WGS84 (`EPSG:4326`): `khung25k`, `nenbien`, `nuocngoai`, `qlo`, `ranhgioi`, `tinhlo`, `tthc`, `vn_tinh`, `vn_xa`. Lớp ranh giới tỉnh chính thức là `vn_tinh`; `ranhgioi` là lớp ranh giới tổng hợp chỉ đọc, mặc định tắt. Giữ riêng bảng chỉ mục ảnh `fast_alpha`; bảng này không thuộc bộ mẫu vector.
- Bộ mẫu chỉ giữ `.shp`, `.shx`, `.dbf`, `.prj`, `.cpg` cho mỗi lớp. Phép chuyển của `nenbien` dùng VN-2000/UTM 48N (`EPSG:3405`); `tinhlo` dùng WGS84/UTM 48N (`EPSG:32648`). Không gán VN-2000 cho dữ liệu tỉnh lộ vì sẽ làm lệch vị trí. Bản ghi tỉnh lộ không có hình học được giữ nguyên, không tự xóa thuộc tính.
- `user_profiles` do migration của app `accounts` quản lý. Migration tạo hồ sơ cho tài khoản đã có; tài khoản superuser giữ quyền quản trị. Đăng nhập lần đầu cũng bổ sung hồ sơ nếu tài khoản được tạo từ terminal.
- `raster_metadata` là nguồn danh sách raster cho giao diện. Có 36 raster sau chuyển đổi: ảnh VN25K, DEM Việt Nam và 34 DEM tỉnh. Migration `layers.0001_squashed_0004` gộp bước tạo bảng, bổ sung trường và chuẩn hóa metadata kế thừa.
- Tên raster và CoverageStore có thể khác nhau: `fast_alpha` dùng `anh25k`, `SRTM_30_VN_UTM` dùng `demvn`; các DEM tỉnh dùng store cùng tên. Liên kết này được lưu trong `technical_metadata.coverage_store`.
- Style mặc định của bộ DEM là `ptn:dem`, định dạng GeoServer CSS, cùng thang màu 186 mốc với `LapTrinhGis`. Style này được lưu trên GeoServer; thay đổi style cần thực hiện trên GeoServer, không tự đồng bộ khi chạy Vite.
- Các lớp raster tham chiếu file nguồn hiện có trên máy; backup PostgreSQL không chứa GeoTIFF/DEM hoặc cấu hình GeoServer. Không đổi vị trí/xóa các file nguồn khi vẫn sử dụng chúng.
- Web thay tệp cho store GeoTIFF đơn, không thay ImageMosaic bằng một tệp TIFF. Xóa raster gỡ cấu hình GeoServer và metadata; giữ file nguồn trên đĩa.
- Sau khi cập nhật code, chạy `migrate` bình thường, không dùng `--fake`. App `layers` chỉ giữ `0001_squashed_0004.py`; thuộc tính `replaces` nhận diện đủ bốn migration cũ đã áp dụng để không tạo lại bảng hoặc chạy lại bước chuyển dữ liệu. Giữ các bản ghi lịch sử cũ trong `django_migrations` để tương thích bản sao lưu. Database mới chạy migration gộp để tạo bảng và khai báo hai raster ban đầu. Nếu database khác mới áp dụng một phần chuỗi cũ, cần dùng phiên bản code cũ chạy hết `layers.0004` trước khi chuyển sang bản gộp.
- Đã bỏ các bảng dựng/lưu trữ cũ đã duyệt, `mygis_project` trống và `django_admin_log`; giữ lịch sử migration. Việc dọn bản database này không tự chạy lại khi khởi động ứng dụng.

Cấu hình GeoServer, danh sách lớp, hàm tạo lớp và khởi tạo bản đồ được đặt chung trong `frontend/src/map/map.js`, chia thành hai phần có ghi chú.
