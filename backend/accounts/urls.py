"""Đường dẫn API đăng nhập, hồ sơ cá nhân và quản trị tài khoản."""

from django.urls import path
from . import views
urlpatterns = [
    path("csrf/", views.csrf),  # Lấy CSRF token
    path("register/", views.register),  # Đăng ký tài khoản
    path("login/", views.login),  # Đăng nhập
    path("logout/", views.logout),  # Đăng xuất
    path("me/", views.me),  # Lấy thông tin người dùng hiện tại
    path("profile/", views.profile),  # Xem hoặc cập nhật hồ sơ cá nhân
    path("change-password/", views.change_password),  # Đổi mật khẩu
    path("admin/overview/", views.admin_overview),  # Lấy thông tin tổng quan cho Admin
    path("admin/users/", views.admin_users),  # Lấy danh sách người dùng cho Admin
    path("admin/users/<int:user_id>/role/", views.update_user_role),  # Cập nhật quyền của một người dùng theo user_id
]
