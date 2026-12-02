"""API kiểm tra trạng thái hoạt động của backend PTN."""

from django.http import JsonResponse


def health(request):
    """Báo Django đang đáp ứng; không kiểm tra kết nối PostGIS hoặc GeoServer."""
    return JsonResponse({"status": "ok", "service": "PTN WebGIS backend"})
