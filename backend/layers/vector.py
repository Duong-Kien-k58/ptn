"""Kiểm tra GeoJSON và thêm, sửa, xóa vector trong các bảng PostGIS cho phép."""

import json
import logging
import math

from django.db import DatabaseError, DataError, connection

from accounts.permissions import admin_required

from .responses import error, success

logger = logging.getLogger(__name__)


def layer(table, geometry_type, fields):
    """Khai báo bảng, cột hình học và các thuộc tính được phép chỉnh sửa của một lớp."""
    return {
        "table": table,
        "id_field": "gid",
        "geometry_field": "geom",
        "geometry_type": geometry_type,
        "fields": fields,
    }

# Chỉ các bảng và cột khai báo tại đây mới được đưa vào câu lệnh SQL.
LAYER_CONFIG = {
    "nenbien": layer("nenbien", "MultiPolygon", ["dosau"]),
    "nuocngoai": layer("nuocngoai", "MultiPolygon", ["ten"]),
    "vn_tinh": layer("vn_tinh", "MultiPolygon", ["ma_tinh", "ten_tinh", "sap_nhap", "quy_mo", "tru_so", "loai", "dan_so", "dtich_km2", "cap", "stt", "matdo_km2"]),
    "vn_xa": layer("vn_xa", "MultiPolygon", ["ma_xa", "ten_xa", "ma_tinh", "ten_tinh", "sap_nhap", "tru_so", "loai", "cap", "stt", "dtich_km2", "dan_so", "matdo_km2"]),
    "dao": layer("dao", "MultiLineString", ["ma_tinh", "ten_tinh", "ghtg"]),
    "tthc": layer("tthc", "Point", ["stt", "tentinh", "tinhly", "nguontd", "loaidiem", "kinhdo", "vido"]),
    "qlo": layer("qlo", "MultiLineString", ["td", "bientap"]),
    "tinhlo": layer("tinhlo", "MultiLineString", ["tenduong", "loaiduong", "tdg"]),
    "duongsat": layer("duongsat", "MultiLineString", ["name", "fclass", "osm_id", "bridge", "tunnel", "code", "layer"]),
    "song1net": layer("song1net", "MultiLineString", ["ten", "chdai", "tyle"]),
    "song2net": layer("song2net", "MultiPolygon", ["ma_tinh", "ten_tinh", "sap_nhap", "quy_mo", "tru_so", "loai", "cap", "stt", "dtich_km2", "dan_so", "matdo_km2"]),
    "duongbobien": layer("duongbobien", "MultiLineString", ["left_fid", "right_fid"]),
}

NUMERIC_FIELDS = {
    "tthc": {"stt", "kinhdo", "vido"},
    "vn_tinh": {"cap", "stt", "dtich_km2", "dan_so", "matdo_km2"},
    "vn_xa": {"cap", "stt", "dtich_km2", "dan_so", "matdo_km2"},
    "song2net": {"cap", "stt", "dtich_km2", "dan_so", "matdo_km2"},
    "qlo": {"bientap"},
    "duongsat": {"code", "layer"},
    "song1net": {"chdai", "tyle"},
    "duongbobien": {"left_fid", "right_fid"},
}


def read_properties(config, data):
    """Chỉ lấy cột cho phép và đổi ô số trống thành NULL của PostGIS."""
    numeric_fields = NUMERIC_FIELDS.get(config["table"], set())
    properties = {}
    for field in config["fields"]:
        if field not in data:
            continue
        value = data[field]
        if field in numeric_fields and isinstance(value, str) and not value.strip():
            value = None
        properties[field] = value
    return properties


ALLOWED_GEOMETRIES = {
    "Point": {"Point"},
    "MultiLineString": {"LineString", "MultiLineString"},
    "MultiPolygon": {"Polygon", "MultiPolygon"},
}


def read_json(request):
    """Đọc body JSON dạng object; trả None khi dữ liệu không hợp lệ."""
    try:
        data = json.loads(request.body or "{}")
    except (TypeError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def valid_position(value):
    """Kiểm tra một vị trí có ít nhất hai tọa độ X, Y là số hữu hạn."""
    return (
        isinstance(value, (list, tuple))
        and len(value) >= 2
        and all(
            isinstance(item, (int, float))
            and not isinstance(item, bool)
            and math.isfinite(item)
            for item in value[:2]
        )
    )


def valid_coordinates(coordinates, geometry_type):
    """Kiểm tra cấu trúc tọa độ GeoJSON theo từng kiểu hình học."""
    if geometry_type == "Point":
        return valid_position(coordinates)
    if geometry_type == "LineString":
        return (
            isinstance(coordinates, list)
            and len(coordinates) >= 2
            and all(valid_position(item) for item in coordinates)
        )
    if geometry_type == "MultiLineString":
        return (
            isinstance(coordinates, list)
            and bool(coordinates)
            and all(valid_coordinates(item, "LineString") for item in coordinates)
        )
    if geometry_type == "Polygon":
        # Polygon có vòng ngoài và có thể có các vòng lỗ; mỗi vòng phải khép kín.
        if not isinstance(coordinates, list) or not coordinates:
            return False
        return all(
            isinstance(ring, list)
            and len(ring) >= 4
            and all(valid_position(item) for item in ring)
            and ring[0][:2] == ring[-1][:2]
            for ring in coordinates
        )
    if geometry_type == "MultiPolygon":
        return (
            isinstance(coordinates, list)
            and bool(coordinates)
            and all(valid_coordinates(item, "Polygon") for item in coordinates)
        )
    return False


def validate_geometry(geometry, expected_type):
    """Kiểm tra kiểu và tọa độ GeoJSON; trả thông báo lỗi hoặc None."""
    if (
        not isinstance(geometry, dict)
        or geometry.get("type") not in ALLOWED_GEOMETRIES[expected_type]
        or "coordinates" not in geometry
    ):
        return f"Lớp này yêu cầu GeoJSON kiểu {expected_type} hợp lệ."
    return (
        None if valid_coordinates(geometry["coordinates"], geometry["type"])
        else "Tọa độ GeoJSON không hợp lệ."
    )


def geometry_expression(config):
    """Dựng biểu thức PostGIS; GeoJSON đầu vào luôn theo EPSG:4326."""
    # Gán EPSG:4326 cho GeoJSON đầu vào và chỉ lưu hai chiều X, Y.
    expression = "ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))"
    if config["geometry_type"] == "MultiPolygon":
        return f"ST_Multi(ST_CollectionExtract(ST_MakeValid({expression}), 3))"
    return (
        f"ST_Multi({expression})" if config["geometry_type"] == "MultiLineString"
        else expression
    )


def get_config(layer_name):
    """Lấy cấu hình lớp trong danh sách cho phép; trả None nếu lớp chưa hỗ trợ."""
    return LAYER_CONFIG.get(layer_name)


@admin_required
def add_feature(request, layer_name):
    """Thêm đối tượng vào lớp trong danh sách cho phép, trả gid mới tạo."""
    if request.method != "POST":
        return error("Chỉ hỗ trợ phương thức POST.", 405)
    config, data = get_config(layer_name), read_json(request)
    if not config:
        return error("Lớp không tồn tại hoặc chưa được phép chỉnh sửa.", 404)
    if data is None:
        return error("Dữ liệu gửi lên phải là JSON hợp lệ.")
    geometry_error = validate_geometry(data.get("geometry"), config["geometry_type"])
    if geometry_error:
        return error(geometry_error)
    properties = read_properties(config, data)
    columns = [*properties, config["geometry_field"]]
    values = [*properties.values(), json.dumps(data["geometry"])]
    placeholders = [*(["%s"] * len(properties)), geometry_expression(config)]
    sql = (
        f"INSERT INTO {config['table']} ({', '.join(columns)}) "
        f"VALUES ({', '.join(placeholders)}) RETURNING {config['id_field']}"
    )
    try:
        with connection.cursor() as cursor:
            cursor.execute(sql, values)
            feature_id = cursor.fetchone()[0]
    except DataError:
        return error("Thuộc tính sai kiểu dữ liệu hoặc vượt quá độ dài cho phép.")
    except DatabaseError:
        logger.exception("Không thể thêm đối tượng vào lớp %s", layer_name)
        return error("Không thể thêm đối tượng vào cơ sở dữ liệu.", 500)
    return success("Đã thêm đối tượng.", feature_id=feature_id)


@admin_required
def edit_feature(request, layer_name, feature_id):
    """Sửa thuộc tính; chỉ cập nhật hình học khi request có trường geometry."""
    if request.method != "PUT":
        return error("Chỉ hỗ trợ phương thức PUT.", 405)
    config, data = get_config(layer_name), read_json(request)
    if not config:
        return error("Lớp không tồn tại hoặc chưa được phép chỉnh sửa.", 404)
    if data is None:
        return error("Dữ liệu gửi lên phải là JSON hợp lệ.")
    properties = read_properties(config, data)
    assignments, values = [f"{field} = %s" for field in properties], list(properties.values())
    if "geometry" in data:
        geometry_error = validate_geometry(data["geometry"], config["geometry_type"])
        if geometry_error:
            return error(geometry_error)
        assignments.append(f"{config['geometry_field']} = {geometry_expression(config)}")
        values.append(json.dumps(data["geometry"]))
    if not assignments:
        return error("Chưa có thuộc tính hoặc hình học hợp lệ để cập nhật.")
    try:
        with connection.cursor() as cursor:
            sql = (
                f"UPDATE {config['table']} SET {', '.join(assignments)} "
                f"WHERE {config['id_field']} = %s"
            )
            cursor.execute(sql, [*values, feature_id])
            if not cursor.rowcount:
                return error("Không tìm thấy đối tượng cần cập nhật.", 404)
    except DataError:
        return error("Thuộc tính sai kiểu dữ liệu hoặc vượt quá độ dài cho phép.")
    except DatabaseError:
        logger.exception("Không thể cập nhật đối tượng %s của lớp %s", feature_id, layer_name)
        return error("Không thể cập nhật đối tượng.", 500)
    return success("Đã cập nhật đối tượng.", feature_id=feature_id)


@admin_required
def delete_feature(request, layer_name, feature_id):
    """Xóa đúng một đối tượng theo gid trong lớp được cho phép."""
    if request.method != "DELETE":
        return error("Chỉ hỗ trợ phương thức DELETE.", 405)
    config = get_config(layer_name)
    if not config:
        return error("Lớp không tồn tại hoặc chưa được phép chỉnh sửa.", 404)
    try:
        with connection.cursor() as cursor:
            cursor.execute(
                f"DELETE FROM {config['table']} WHERE {config['id_field']} = %s",
                [feature_id],
            )
            if not cursor.rowcount:
                return error("Không tìm thấy đối tượng cần xóa.", 404)
    except DatabaseError:
        logger.exception("Không thể xóa đối tượng %s của lớp %s", feature_id, layer_name)
        return error("Không thể xóa đối tượng.", 500)
    return success("Đã xóa đối tượng.", feature_id=feature_id)
