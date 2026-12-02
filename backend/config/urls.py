"""Điểm nối API tài khoản, API GIS và tệp media khi chạy phát triển."""

from django.conf import settings
from django.conf.urls.static import static
from django.urls import include, path

urlpatterns = [
    path("api/auth/", include("accounts.urls")),  # Các API tài khoản: login, logout, profile...
    path("api/", include("layers.urls")),  # Các API dữ liệu GIS: vector, raster, CRUD...
]

if settings.DEBUG:  # Chỉ dùng khi đang phát triển
    urlpatterns += static(
        settings.MEDIA_URL,
        document_root=settings.MEDIA_ROOT
    )  # Cho phép truy cập avatar/file trong thư mục media
