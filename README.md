# PTN WebGIS

Ứng dụng thực hành WebGIS chạy trên máy Windows:

`OpenLayers (Vite) → WMS/WFS (GeoServer) → Django API → PostGIS`

WMS hiển thị bản đồ; WFS đọc đối tượng; thêm/sửa/xóa vector đi qua Django.
Dự án không dùng Docker hoặc WFS-T.

## 1. Chuẩn bị máy mới

Cài các thành phần sau:

| Thành phần | Phiên bản/cấu hình |
| --- | --- |
| Git | Dùng để clone và cập nhật mã nguồn |
| Python | 3.12, 3.13 hoặc 3.14; máy phát triển dùng 3.14 |
| Node.js | Có thể dùng 24.x như máy phát triển; Vite yêu cầu 20.19+ hoặc 22.12+ |
| PostgreSQL | 17.x, kèm pgAdmin và PostGIS tương thích |
| GeoServer | Cài Java đúng yêu cầu của phiên bản GeoServer đã chọn; cổng 8080 |
| Trình duyệt | Edge hoặc Chrome |

Django dùng nhánh 6.0 theo `backend/requirements.txt`.
Máy phát triển hiện dùng GeoServer 2.21.0; các phiên bản GeoServer khác cần
kiểm tra lại WMS/WFS và SLD sau triển khai. Đối chiếu yêu cầu Java tại
[tài liệu GeoServer](https://docs.geoserver.org/latest/en/user/installation/).
Yêu cầu Python: [Django 6.0](https://docs.djangoproject.com/en/6.0/releases/6.0/#python-compatibility).
Yêu cầu Node.js: [Vite](https://vite.dev/guide/).

Hướng dẫn này dành cho chạy thực hành cục bộ trên máy mới.

## 2. Lấy mã nguồn và chép dữ liệu

Ví dụ dùng `C:\PTN` làm thư mục gốc trên máy mới:

```powershell
New-Item -ItemType Directory -Path C:\PTN -Force
Set-Location C:\PTN
git clone https://github.com/Duong-Kien-k58/ptn.git
Set-Location C:\PTN\ptn
```

Chép nguyên bộ dữ liệu đã chốt sang `C:\PTN\dulieumau`, giữ cấu trúc:

```text
C:\PTN\
  ptn\                  # Mã nguồn clone từ GitHub
  dulieumau\
    HDSD.txt
    ptn.backup
    Vector\             # 12 lớp Shapefile, 88.103 đối tượng
    styles\             # 12 SLD vector
    Raster\
      BanDo\            # 2 TIFF
      HangKhong\        # 2 TIFF
      VeTinh\           # 16 TIFF
      DEM\
        DEMVN\          # 1 SRTM 30 m và các file phụ trợ
        DEM_10M\        # 8 DEM tỉnh
```

GitHub chứa mã nguồn, không chứa bộ `dulieumau`, database backup, TIFF,
`.env`, môi trường Python hoặc `node_modules`. Đọc thêm `dulieumau/HDSD.txt`.
Các đường dẫn bên dưới là ví dụ cho máy mới, không yêu cầu máy cũ đổi thư mục.

## 3. Khôi phục database

Trong pgAdmin:

1. Kết nối PostgreSQL trên `localhost:5432`.
2. Tạo database mới tên `ptn`; dùng tài khoản có quyền khôi phục database
   và cài extension PostGIS. Nếu cần, chạy `CREATE EXTENSION IF NOT EXISTS postgis;`
   trong database mới.
3. Chuột phải database `ptn` → Restore → chọn `C:\PTN\dulieumau\ptn.backup`.
4. Khôi phục đủ **Pre-data, Data, Post-data**. Khi khác tài khoản máy cũ,
   có thể bỏ khôi phục owner và privileges; dùng tài khoản đích làm chủ sở hữu.
5. Kiểm tra log hoàn thành và xác nhận extension PostGIS hoạt động:

```sql
SELECT PostGIS_Full_Version();
SELECT count(*) FROM public.song1net; -- 38773
SELECT count(*) FROM public.song2net; -- 39902
SELECT count(*) FROM public.vn_tinh;  -- 34
SELECT count(*) FROM public.vn_xa;    -- 3321
```

Backup được tạo từ PostgreSQL 17.4, định dạng Custom. Không nhập lại
Shapefile vào các bảng đã restore. Migration Django chỉ quản lý tài khoản
và metadata; không tạo thay các bảng GIS từ Shapefile.

Backup không chứa TIFF hoặc cấu hình/style GeoServer. Bảng `fast_alpha`
trong backup còn 2.177 tham chiếu cũ, trong khi bộ chốt chỉ giữ 16 TIFF.
Không dùng nguyên bảng đó làm chỉ mục cho bộ ảnh mới; xem bước 6.

## 4. Cấu hình và cài backend

Tại `C:\PTN\ptn`:

```powershell
python -m venv backend/.venv
.\backend\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
Copy-Item .env.example .env
```

Mở `.env`, đặt cấu hình của máy mới. Ví dụ:

```dotenv
DJANGO_SECRET_KEY=thay-bang-khoa-ngau-nhien-rieng-cua-may-moi
DJANGO_DEBUG=True
DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:5173,http://127.0.0.1:5173
POSTGRES_DB=ptn
POSTGRES_USER=postgres
POSTGRES_PASSWORD=mat-khau-postgresql-tren-may-moi
POSTGRES_HOST=localhost
POSTGRES_PORT=5432
GEOSERVER_ADMIN_USER=tai-khoan-quan-tri-geoserver
GEOSERVER_ADMIN_PASSWORD=mat-khau-geoserver-tren-may-moi
GEOSERVER_WORKSPACE=ptn
GEOSERVER_REST_URL=http://localhost:8080/geoserver/rest
GEOSERVER_PROXY_BASE_URL=http://localhost:8080/geoserver
```

Thay các giá trị ví dụ bằng thông tin thực tế. Có thể tạo khóa Django bằng:

```powershell
.\backend\.venv\Scripts\python.exe -c "from django.core.management.utils import get_random_secret_key; print(get_random_secret_key())"
```

Sau khi cấu hình đúng database đã restore:

```powershell
.\backend\.venv\Scripts\python.exe backend/manage.py migrate
.\backend\.venv\Scripts\python.exe backend/manage.py check
.\backend\.venv\Scripts\python.exe backend/manage.py createsuperuser
```

Tạo superuser riêng để đăng nhập và thực hiện CRUD. Nếu tên đã có trong
backup thì chọn tên mới. Không cần biết mật khẩu tài khoản máy cũ.
Chạy migration bình thường, không dùng `--fake` hoặc xóa lịch sử migration.

## 5. Xuất bản vector trên GeoServer

1. Khởi động GeoServer, mở `http://localhost:8080/geoserver` và đăng nhập.
2. Tạo workspace `ptn`, namespace URI ví dụ `http://ptn.local`.
3. Tạo PostGIS Store tên `ptn`: host `localhost`, port `5432`, database `ptn`,
   schema `public`; nhập tài khoản PostgreSQL có quyền đọc dữ liệu.
4. Publish đúng 12 bảng, giữ nguyên tên layer:
   `nenbien`, `nuocngoai`, `vn_tinh`, `vn_xa`, `dao`, `tthc`, `qlo`,
   `tinhlo`, `duongsat`, `song1net`, `song2net`, `duongbobien`.
5. Đặt SRS `EPSG:4326`, tính native bounds và lat/lon bounds cho từng lớp.
6. Trong Styles, tạo 12 style tại workspace `ptn`, tên `bdcd_<tên_lớp>`;
   nạp SLD tương ứng từ `dulieumau/styles/`, Validate rồi Save.
7. Gán từng style làm Default Style của lớp tương ứng.
8. Bật dịch vụ WMS/WFS và cho phép đọc các lớp để frontend lấy bản đồ,
   metadata và feature. Không cần bật giao dịch WFS-T.

Ví dụ: `ptn:song1net` dùng style `ptn:bdcd_song1net`.
Không publish bảng chỉ mục `fast_alpha` như một lớp vector nghiệp vụ.
Hai lớp sông dùng các trường OSM mới; cấu hình backend/frontend đã đồng bộ.

## 6. Xuất bản raster từ bộ chốt

### Ảnh vệ tinh: tạo lại mosaic cho 16 TIFF

1. Tạo **ImageMosaic Store** trong workspace `ptn`, tên `anh25k`.
2. Trỏ đến thư mục `C:/PTN/dulieumau/Raster/VeTinh` và để GeoServer
   tạo chỉ mục mới từ 16 TIFF. Tài khoản chạy GeoServer cần đọc TIFF và
   có quyền ghi thư mục để tạo chỉ mục. Không nạp bảng 2.177 mảnh trong backup.
3. Đặt tên coverage/layer là `fast_alpha`, SRS `EPSG:4326`;
   tính lại bounding box rồi publish.
4. Gán style raster RGB phù hợp; kiểm tra Layer Preview có ảnh và nền
   ngoài vùng dữ liệu trong suốt.

Nếu GeoServer tự tạo coverage mang tên khác theo tên thư mục, đổi tên
khi publish để WMS nhận `ptn:fast_alpha`; kiểm tra cả native coverage name
và tên layer khi đồng bộ metadata.

### DEM Việt Nam

1. Tạo GeoTIFF Store `demvn` trong workspace `ptn`.
2. Chọn `C:/PTN/dulieumau/Raster/DEM/DEMVN/SRTM_30_VN_UTM.tif`.
3. Publish layer `SRTM_30_VN_UTM`, SRS `EPSG:32648`, tính bounds.
4. Chọn style raster/DEM phù hợp. Bộ mẫu chưa đóng gói style raster;
   có thể dùng style raster mặc định để kiểm tra rồi thiết lập thang màu DEM.
   Không bắt buộc cài GeoServer CSS nếu dùng SLD.

### Ảnh hàng không, bản đồ và 8 DEM tỉnh

Publish từng TIFF bằng GeoTIFF Store, giữ CRS gốc theo `HDSD.txt`.
Không gán EPSG:4326 cho mọi TIFF. Đặt tên store/layer rõ ràng, không dấu,
không khoảng trắng. Ví dụ file `aerial .tif` vẫn được giữ nguyên nhưng
có thể xuất bản thành layer `aerial`.

Hai lớp `fast_alpha` và `SRTM_30_VN_UTM` đã có metadata ban đầu.
Sau khi backend/frontend chạy, bật lớp, đăng nhập admin, vào công cụ
**Sửa raster** và bấm cập nhật metadata khi chưa chọn tệp preview để
đọc lại từ GeoServer. Thực hiện lại với mosaic để bỏ phạm vi/kích thước cũ.

Với lớp publish thủ công chưa có trong danh sách, đăng ký metadata trước.
Ví dụ cho layer/store `aerial`, mở Django shell tại gốc repository:

```powershell
.\backend\.venv\Scripts\python.exe backend/manage.py shell
```

Nhập Python:

```python
from layers.models import RasterMetadata
RasterMetadata.objects.update_or_create(
    name="aerial",
    defaults={
        "title": "Ảnh hàng không",
        "presentation_type": "aerial",
        "technical_metadata": {"coverage_store": "aerial"},
    },
)
exit()
```

Tải lại PTN, bật lớp vừa đăng ký, vào **Sửa raster** và cập nhật metadata
từ GeoServer như trên. Với lớp khác, thay tên layer, store và nhóm phù hợp:
`satellite`, `aerial`, `dem`, `thematic`. Không ghi đè metadata lớp đã có
bằng ví dụ này; chỉ dùng để đăng ký lớp mới đã publish thành công.

SRTM gần 3 GB vượt giới hạn upload 1 GiB của ứng dụng: publish trực tiếp
GeoServer, sau đó đồng bộ metadata; không tải lại qua biểu mẫu upload.
Giữ các TIFF tại đường dẫn đã publish. Chỉ chép file vào `dulieumau`
không tự đăng ký layer trên GeoServer hay trong ứng dụng.

## 7. Cài frontend và chạy chương trình

Tại `C:\PTN\ptn\frontend`:

```powershell
npm ci
npm run build
npm run dev
```

Mở terminal thứ hai tại `C:\PTN\ptn`:

```powershell
.\backend\.venv\Scripts\python.exe backend/manage.py runserver
```

Giữ PostgreSQL, GeoServer và cả hai terminal hoạt động. Mở
`http://localhost:5173`, đăng nhập bằng superuser đã tạo.

| Dịch vụ | Cổng |
| --- | --- |
| Vite/frontend | 5173 |
| Django/backend | 8000 |
| GeoServer | 8080 |
| PostgreSQL | 5432 |

Vite chuyển tiếp `/api` tới Django, `/geoserver` tới GeoServer.
Nếu cần truy cập GeoServer trực tiếp từ trình duyệt, cấu hình CORS cho
`http://localhost:5173` và `http://127.0.0.1:5173` theo phiên bản GeoServer.
Hai origin này cũng phải có trong `.env` của Django.

Không mở thêm phiên cùng cổng hoặc dừng tiến trình khác để giải phóng cổng
khi chưa xác định nó thuộc ứng dụng nào. Đóng terminal hoặc Ctrl+C sẽ dừng
server tương ứng. `CI=true` của Vite tránh thoát do stdin đóng và tắt phím tắt
terminal; không bảo vệ được tiến trình khi bị dừng từ bên ngoài.

## 8. Kiểm tra sau cài đặt

- `http://localhost:8000/api/health/`: trả JSON trạng thái `ok`.
- `http://localhost:5173`: hiện giao diện PTN.
- Layer Preview GeoServer: thử 12 vector, mosaic 16 ảnh và DEM.
- WFS: thử URL bên dưới; phải trả GeoJSON có trường `name`, `osm_id`,
  `code`, `fclass`, `width`, không phải các trường `ten`, `chdai`, `tyle` cũ.

```text
http://localhost:8080/geoserver/ptn/ows?service=WFS&version=2.0.0&request=GetFeature&typeNames=ptn:song1net&count=1&outputFormat=application/json
```

Trên PTN, bật đúng nhóm/lớp rồi thử tra cứu, bảng thuộc tính, tìm kiếm,
trình bày, cấu hình khoảng zoom, đo đạc và xem giá trị raster.
Chỉ thử thêm/sửa/xóa trên đối tượng thử do bạn tạo và dọn sau khi kiểm tra.
Nếu không thấy lớp trong công cụ, kiểm tra layer đã bật và metadata đúng nhóm.

Lỗi thường gặp:

- Mất toàn bộ trang: kiểm tra Vite 5173 còn chạy không.
- API không kết nối: kiểm tra Django 8000, `.env`, database và đăng nhập.
- WMS trả lỗi style: kiểm tra đủ `ptn:bdcd_<tên_lớp>` và Default Style.
- Có metadata nhưng không có ảnh: kiểm tra GeoServer, đường dẫn TIFF,
  quyền đọc file, bounding box và chỉ mục 16 ảnh.
- Raster lệch vị trí: kiểm tra CRS gốc và phép chuyển hệ; không đổi nhãn CRS tùy ý.
- DEM có vùng trống: kiểm tra NoData; bộ mẫu không cam kết mọi vùng đều có cao độ.

Đây là hướng dẫn triển khai; chưa được thử trọn quy trình trên một máy sạch.

## 9. Bảo trì mã nguồn

- `backend/layers/vector.py`: danh sách bảng/cột CRUD được phép.
- `backend/layers/raster.py`: quản lý raster, GeoServer và metadata.
- `frontend/src/map/map.js`: cấu hình layer, WMS/WFS và khởi tạo bản đồ.
- `frontend/src/main.js`: nối menu với công cụ.
- `frontend/src/tool/dataManagement/`: tìm kiếm, bảng dữ liệu, CRUD vector/raster.
- `frontend/src/tool/mapConfiguration/`: cấu hình và quản lý người dùng.
- `frontend/src/tool/otherTools/`: panel, tra cứu, đo đạc, tài khoản và hỗ trợ.
- `frontend/src/tool/vectorDisplay/`, `rasterDisplay/`: các nhóm hiển thị.

Kiểm tra khi sửa code:

```powershell
.\backend\.venv\Scripts\python.exe backend/manage.py check
.\backend\.venv\Scripts\python.exe backend/manage.py test layers.tests.VectorValidationTests
Set-Location frontend
npm run build
```

Cấu hình trình bày/khung nhìn lưu trong trình duyệt, không tự ghi lên GeoServer.
“Quên mật khẩu” hiện có hướng dẫn, chưa gửi email đặt lại mật khẩu.
Không commit `.env`, database backup hoặc dữ liệu riêng tư.
