"""Tạo phản hồi JSON thống nhất cho các API dữ liệu GIS."""

from django.http import JsonResponse


def error(message, status=400):
    """Trả thông báo lỗi cùng mã HTTP; mặc định là lỗi đầu vào 400."""
    return JsonResponse({"success": False, "message": message}, status=status)


def success(message, **data):
    """Trả thông báo thành công và dữ liệu bổ sung cho frontend."""
    return JsonResponse({"success": True, "message": message, **data})
