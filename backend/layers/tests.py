"""Kiểm thử metadata, an toàn thao tác GeoServer, tài khoản và kiểm tra vector."""

import json
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth.models import User
from django.db import DataError
from django.test import RequestFactory, SimpleTestCase, TestCase

from accounts.models import UserProfile
from .models import RasterMetadata
from .raster import MAX_RASTER_SIZE, coverage_metadata, delete_raster, publish_raster, read_metadata, save_raster, serialize
from .vector import add_feature, edit_feature, get_config, read_properties


class RasterPresentationMetadataTests(SimpleTestCase):
    def setUp(self):
        """Chuẩn bị request giả lập và metadata DEM hợp lệ cho từng phép thử."""
        self.factory = RequestFactory()
        self.payload = {
            "name": "dem_test",
            "title": "DEM kiểm thử",
            "presentation_type": "dem",
            "crs": "EPSG:4326",
            "bbox": json.dumps([100, 10, 110, 20]),
            "width": "100",
            "height": "200",
            "technical_metadata": json.dumps({"band_count": 1, "value_min": 2, "value_max": 2993}),
        }

    def test_read_metadata_accepts_valid_presentation_type(self):
        """Xác nhận nhóm DEM hợp lệ và thống kê cao độ được giữ khi đọc biểu mẫu."""
        metadata, metadata_error = read_metadata(self.factory.post("/", self.payload))

        self.assertIsNone(metadata_error)
        self.assertEqual(metadata["presentation_type"], "dem")
        self.assertEqual(metadata["technical_metadata"]["value_min"], 2)
        self.assertEqual(metadata["technical_metadata"]["value_max"], 2993)

    def test_read_metadata_rejects_unknown_presentation_type(self):
        """Xác nhận loại trình bày ngoài danh sách bị từ chối."""
        request = self.factory.post("/", {**self.payload, "presentation_type": "unknown"})

        metadata, metadata_error = read_metadata(request)

        self.assertIsNone(metadata)
        self.assertEqual(metadata_error, "Loại trình bày raster không hợp lệ.")

    def test_serialize_exposes_presentation_type(self):
        """Xác nhận dữ liệu trả frontend có nhóm trình bày của raster."""
        timestamp = datetime.now(timezone.utc)
        raster = RasterMetadata(
            name="aerial_test",
            title="Ảnh hàng không kiểm thử",
            presentation_type=RasterMetadata.PresentationType.AERIAL,
            created_at=timestamp,
            updated_at=timestamp,
        )

        self.assertEqual(serialize(raster)["presentation_type"], "aerial")


class RasterStoreTests(SimpleTestCase):
    def test_upload_size_limit_for_add_and_replace(self):
        """Nhận tệp trên 512 MB đến đúng 1 GB; từ chối vượt giới hạn trước khi publish."""
        self.assertEqual(MAX_RASTER_SIZE, 1024 ** 3)
        for replace in (False, True):
            for size in (512 * 1024 * 1024 + 1, MAX_RASTER_SIZE, MAX_RASTER_SIZE + 1):
                with self.subTest(replace=replace, size=size):
                    metadata = {"name": "dem_test", "technical_metadata": {}}
                    upload = SimpleNamespace(name="dem_test.tif", size=size)
                    request = SimpleNamespace(method="POST", FILES={"file": upload})
                    with (
                        patch("layers.raster.read_metadata", return_value=(metadata, None)),
                        patch("layers.raster.RasterMetadata.objects") as objects,
                        patch("layers.raster.publish_raster") as publish,
                        patch("layers.raster.serialize", return_value={}),
                        patch("layers.raster.geoserver_setting", return_value="ptn"),
                    ):
                        objects.filter.return_value.first.return_value = SimpleNamespace(technical_metadata={}) if replace else None
                        objects.update_or_create.return_value = (SimpleNamespace(), False)
                        response = save_raster.__wrapped__(request, "dem_test" if replace else None)
                        if size > MAX_RASTER_SIZE:
                            self.assertEqual(response.status_code, 400)
                            self.assertIn("1 GB", json.loads(response.content)["message"])
                            publish.assert_not_called()
                            objects.update_or_create.assert_not_called()
                        else:
                            self.assertEqual(response.status_code, 200)
                            publish.assert_called_once_with("ptn", "dem_test", upload, store_name="dem_test", replace=replace)
                            objects.update_or_create.assert_called_once()

    def setUp(self):
        """Chuẩn bị bộ tạo request giả lập, không gọi dịch vụ bên ngoài."""
        self.factory = RequestFactory()

    @patch("layers.raster.geoserver_json")
    def test_sync_keeps_actual_tiff_dimensions(self, metadata):
        """Xác nhận kích thước TIFF được tính theo phạm vi và độ phân giải thực tế."""
        metadata.return_value = {"coverage": {
            "nativeBoundingBox": {"minx": 105, "miny": 20.984, "maxx": 105.016, "maxy": 21},
            "grid": {"range": {"low": "0 0", "high": "16 16"}, "transform": {"scaleX": 0.001, "scaleY": -0.001}},
        }}
        result = coverage_metadata("ptn", "test", "test")
        self.assertEqual((result["width"], result["height"]), (16, 16))

    @patch("layers.raster.geoserver_request")
    @patch("layers.raster.RasterMetadata.objects")
    def test_delete_uses_registered_store_and_keeps_source_files(self, objects, geoserver):
        """Xác nhận xóa đúng store đã đăng ký mà không yêu cầu xóa tệp nguồn."""
        objects.filter.return_value.first.return_value = SimpleNamespace(
            technical_metadata={"coverage_store": "anh25k"},
        )
        geoserver.return_value = b'{"coverages":{"coverage":[{"name":"fast_alpha"}]}}'

        response = delete_raster.__wrapped__(self.factory.delete("/"), "fast_alpha")

        self.assertEqual(response.status_code, 200)
        calls = geoserver.call_args_list
        self.assertIn("/anh25k?recurse=true", calls[-1].args[0])
        self.assertNotIn("purge", calls[-1].args[0])
        objects.filter.return_value.delete.assert_called_once()

    @patch("layers.raster.geoserver_request")
    @patch("layers.raster.RasterMetadata.objects")
    def test_shared_store_cannot_delete_another_coverage(self, objects, geoserver):
        """Xác nhận không gỡ store khi vẫn có coverage khác dùng chung."""
        objects.filter.return_value.first.return_value = SimpleNamespace(
            technical_metadata={"coverage_store": "shared"},
        )
        geoserver.return_value = b'{"coverages":{"coverage":[{"name":"dem_a"},{"name":"dem_b"}]}}'

        response = delete_raster.__wrapped__(self.factory.delete("/"), "dem_a")

        self.assertEqual(response.status_code, 409)
        self.assertFalse(any(call.kwargs.get("method") == "DELETE" for call in geoserver.call_args_list))
        objects.filter.return_value.delete.assert_not_called()

    @patch("layers.raster.geoserver_request")
    @patch("layers.raster.geoserver_json")
    def test_replacement_does_not_remove_existing_store_first(self, metadata, geoserver):
        """Xác nhận thay TIFF bằng upload tên mới, không xóa store trước khi tải lên."""
        metadata.return_value = {"coverageStore": {"type": "GeoTIFF"}}
        upload = SimpleNamespace(size=12, chunks=lambda: iter([b"test raster"]))

        publish_raster("ptn", "SRTM_30_VN_UTM", upload, store_name="demvn", replace=True)

        self.assertEqual(geoserver.call_count, 1)
        self.assertEqual(geoserver.call_args.kwargs["method"], "PUT")
        self.assertIn("/demvn/file.geotiff?", geoserver.call_args.args[0])
        self.assertIn("coverageName=SRTM_30_VN_UTM", geoserver.call_args.args[0])
        parameters = parse_qs(urlsplit(geoserver.call_args.args[0]).query)
        self.assertRegex(parameters["filename"][0], r"^SRTM_30_VN_UTM_[0-9a-f]{32}\.tif$")

    @patch("layers.raster.geoserver_request")
    @patch("layers.raster.geoserver_json")
    def test_mosaic_cannot_be_replaced_by_single_tiff(self, metadata, geoserver):
        """Xác nhận ImageMosaic bị từ chối trước khi gửi yêu cầu thay bằng TIFF đơn."""
        metadata.return_value = {"coverageStore": {"type": "ImageMosaic"}}

        with self.assertRaises(RuntimeError):
            publish_raster("ptn", "fast_alpha", None, store_name="anh25k", replace=True)
        geoserver.assert_not_called()

    def test_anonymous_user_cannot_delete_raster(self):
        """Xác nhận khách chưa đăng nhập nhận HTTP 403 khi xóa raster."""
        request = self.factory.delete("/")
        request.user = SimpleNamespace(is_authenticated=False)
        self.assertEqual(delete_raster(request, "fast_alpha").status_code, 403)


class AccountDatabaseTests(TestCase):
    def test_profile_is_managed_and_links_to_django_user(self):
        """Xác nhận hồ sơ do Django quản lý và được xóa cùng tài khoản liên kết."""
        self.assertTrue(UserProfile._meta.managed)
        user = User.objects.create_user(username="ptn_student", password="A-long-test-password-42")
        profile = UserProfile.objects.create(user=user, full_name="Học viên kiểm thử")
        self.assertEqual(profile.role, UserProfile.Role.STUDENT)
        user.delete()
        self.assertFalse(UserProfile.objects.filter(pk=profile.pk).exists())

    def test_existing_superuser_can_login_and_get_admin_profile(self):
        """Xác nhận superuser chưa có hồ sơ được đăng nhập và nhận quyền quản trị."""
        user = User.objects.create_superuser(username="ptn_admin", password="A-long-test-password-42")
        response = self.client.post(
            "/api/auth/login/", data=json.dumps({"username": user.username, "password": "A-long-test-password-42"}),
            content_type="application/json",
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["role"], "admin")
        self.assertEqual(self.client.get("/api/auth/admin/overview/").status_code, 200)

    def test_registration_and_login_use_same_profile(self):
        """Xác nhận đăng ký tạo đúng một hồ sơ học viên và không cấp quyền quản trị."""
        payload = {"username": "student_new", "password": "A-long-test-password-42", "email": "student@example.test", "full_name": "Học viên mới"}
        response = self.client.post("/api/auth/register/", data=json.dumps(payload), content_type="application/json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.client.get("/api/auth/profile/").json()["profile"]["full_name"], payload["full_name"])
        self.assertEqual(self.client.get("/api/auth/admin/overview/").status_code, 403)
        self.assertEqual(UserProfile.objects.count(), 1)


class VectorValidationTests(SimpleTestCase):
    def test_empty_numeric_fields_preserve_zero_text_and_omitted_fields(self):
        properties = read_properties(get_config("tthc"), {
            "stt": 0, "kinhdo": "", "vido": "   ", "tentinh": "", "gid": 123,
        })
        self.assertEqual(properties, {"stt": 0, "kinhdo": None, "vido": None, "tentinh": ""})
        self.assertEqual(read_properties(get_config("tthc"), {"tentinh": "test"}), {"tentinh": "test"})
        self.assertEqual(read_properties(get_config("nenbien"), {"dosau": "0-20"}), {"dosau": "0-20"})

    @patch("layers.vector.connection")
    def test_add_saves_stt_and_empty_numeric_fields(self, connection):
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.fetchone.return_value = [123]
        request = RequestFactory().post("/", data=json.dumps({
            "stt": "1", "tentinh": "test", "kinhdo": "", "vido": " ",
            "geometry": {"type": "Point", "coordinates": [105, 21]},
        }), content_type="application/json")
        response = add_feature.__wrapped__(request, "tthc")
        self.assertEqual(response.status_code, 200)
        sql, values = cursor.execute.call_args.args
        self.assertIn("stt", sql)
        self.assertEqual(values[:-1], ["1", "test", None, None])

    @patch("layers.vector.connection")
    def test_edit_saves_stt_and_clears_numeric_fields_without_changing_geometry(self, connection):
        cursor = connection.cursor.return_value.__enter__.return_value
        cursor.rowcount = 1
        request = RequestFactory().put("/", data=json.dumps({
            "stt": "2", "kinhdo": "", "vido": None,
        }), content_type="application/json")
        response = edit_feature.__wrapped__(request, "tthc", 123)
        self.assertEqual(response.status_code, 200)
        sql, values = cursor.execute.call_args.args
        self.assertIn("stt = %s", sql)
        self.assertNotIn("geom =", sql)
        self.assertEqual(values, ["2", None, None, 123])

    @patch("layers.vector.connection")
    def test_invalid_database_value_returns_validation_error(self, connection):
        """Xác nhận thuộc tính sai kiểu hoặc quá dài trả lỗi đầu vào thay vì lỗi máy chủ."""
        connection.cursor.return_value.__enter__.return_value.execute.side_effect = DataError("value too long")
        request = RequestFactory().post("/", data=json.dumps({
            "tentinh": "x" * 1000, "geometry": {"type": "Point", "coordinates": [105, 21]},
        }), content_type="application/json")
        response = add_feature.__wrapped__(request, "tthc")
        self.assertEqual(response.status_code, 400)
