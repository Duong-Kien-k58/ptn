"""Xử lý tài khoản, hồ sơ cá nhân và các chức năng quản trị người dùng."""

import json
from pathlib import Path
from uuid import uuid4

from django.contrib.auth import (
    authenticate,
    login as auth_login,
    logout as auth_logout,
    update_session_auth_hash,
)
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.files.storage import default_storage
from django.core.validators import validate_email
from django.db import DatabaseError, IntegrityError, connection, transaction
from django.db.models import Q
from django.http import JsonResponse
from django.middleware.csrf import get_token
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_http_methods, require_POST

from .models import UserProfile
from .permissions import admin_required

MAX_AVATAR_SIZE = 50 * 1024 * 1024


# Đọc đầu vào, kiểm tra hồ sơ và xử lý ảnh đại diện.
def read_json(request):
    """Đọc JSON dạng object; trả None khi body sai định dạng hoặc không phải object."""
    try:
        data = json.loads(request.body or "{}")
    except (TypeError, json.JSONDecodeError):
        return None
    return data if isinstance(data, dict) else None


def error(message, status=400):
    """Trả lỗi JSON theo cấu trúc mà frontend đang sử dụng."""
    return JsonResponse({"success": False, "message": message}, status=status)


def user_data(user):
    """Tạo thông tin tài khoản cho giao diện; không trả mật khẩu hoặc dữ liệu nội bộ."""
    profile = UserProfile.objects.filter(user=user).first()
    role = profile.role if profile else UserProfile.Role.STUDENT
    return {
        "username": user.username,
        "full_name": profile.full_name if profile else user.get_full_name() or user.username,
        "role": role,
        "avatar": default_storage.url(profile.avatar) if profile and profile.avatar else "",
    }


def current_profile(request):
    """Trả cặp (hồ sơ, lỗi); người gọi dừng xử lý khi phần lỗi khác None."""
    if not request.user.is_authenticated:
        return None, error("Bạn cần đăng nhập để thực hiện thao tác này.", 401)
    profile = UserProfile.objects.filter(user=request.user).first()
    if not profile:
        return None, error("Không tìm thấy hồ sơ người dùng.", 404)
    return profile, None


def validate_avatar(upload):
    """Kiểm tra định dạng và dung lượng; trả con trỏ về đầu trước khi lưu."""
    extension = Path(upload.name).suffix.lower()
    signature = upload.read(12)
    upload.seek(0)
    is_png = extension == ".png" and signature.startswith(b"\x89PNG\r\n\x1a\n")
    is_jpeg = extension in {".jpg", ".jpeg"} and signature.startswith(b"\xff\xd8\xff")
    if not is_png and not is_jpeg:
        return "Chỉ hỗ trợ ảnh PNG, JPG hoặc JPEG hợp lệ."
    if upload.size > MAX_AVATAR_SIZE:
        return "Ảnh đại diện không được vượt quá 50 MB."
    return None


def save_avatar(profile, upload):
    """Lưu avatar bằng tên ngẫu nhiên rồi gỡ tệp cũ thuộc thư mục avatars."""
    extension = Path(upload.name).suffix.lower()
    old_avatar = profile.avatar
    profile.avatar = default_storage.save(f"avatars/{profile.user_id}/{uuid4().hex}{extension}", upload)
    if old_avatar and old_avatar.startswith("avatars/"):
        default_storage.delete(old_avatar)


# API tài khoản và hồ sơ cá nhân.
@ensure_csrf_cookie
def csrf(request):
    """Cấp CSRF cookie/token trước các yêu cầu thay đổi dữ liệu."""
    return JsonResponse({"success": True, "csrfToken": get_token(request)})


def me(request):
    """Trả tài khoản của phiên hiện tại; khách chưa đăng nhập nhận user=None."""
    user = request.user if request.user.is_authenticated else None
    return JsonResponse({"success": True, "user": user_data(user) if user else None})


@require_http_methods(["GET", "PUT", "POST"])
def profile(request):
    """GET đọc hồ sơ; POST nhận biểu mẫu/avatar; PUT nhận dữ liệu JSON."""
    profile, response = current_profile(request)
    if response:
        return response

    if request.method == "GET":
        return JsonResponse({
            "success": True,
            "profile": {
                **user_data(request.user),
                "email": request.user.email,
                "student_code": profile.student_code or "",
                "phone": profile.phone or "",
                "class_name": profile.class_name or "",
            },
        })

    data = request.POST if request.method == "POST" else read_json(request)
    if data is None:
        return error("Dữ liệu cập nhật không hợp lệ.")

    full_name = str(data.get("full_name", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    student_code = str(data.get("student_code", "")).strip() or None

    if not full_name or not email:
        return error("Họ tên và email là bắt buộc.")

    try:
        validate_email(email)
    except ValidationError as exc:
        return error(" ".join(exc.messages))

    if User.objects.filter(email__iexact=email).exclude(pk=request.user.pk).exists():
        return error("Email đã được sử dụng.")

    if student_code and UserProfile.objects.filter(student_code=student_code).exclude(pk=profile.pk).exists():
        return error("Mã học viên đã được sử dụng.")

    upload = request.FILES.get("avatar")
    if upload:
        avatar_error = validate_avatar(upload)
        if avatar_error:
            return error(avatar_error)

    request.user.email = email
    request.user.save(update_fields=["email"])

    profile.full_name = full_name
    profile.student_code = student_code
    profile.phone = str(data.get("phone", "")).strip() or None
    profile.class_name = str(data.get("class_name", "")).strip() or None

    if upload:
        save_avatar(profile, upload)

    profile.save()
    return JsonResponse({"success": True, "user": user_data(request.user), "message": "Đã cập nhật thông tin cá nhân."})


@require_POST
def change_password(request):
    """Kiểm tra mật khẩu cũ, đổi mật khẩu mới và giữ phiên đăng nhập hiện tại."""
    _, response = current_profile(request)
    if response:
        return response

    data = read_json(request) or {}
    current_password = data.get("current_password", "")
    new_password = data.get("new_password", "")

    if not request.user.check_password(current_password):
        return error("Mật khẩu hiện tại không đúng.")

    try:
        validate_password(new_password, request.user)
    except ValidationError as exc:
        return error(" ".join(exc.messages))

    request.user.set_password(new_password)
    request.user.save(update_fields=["password"])
    # Cập nhật session để người dùng không bị đăng xuất ngay sau khi đổi mật khẩu.
    update_session_auth_hash(request, request.user)
    return JsonResponse({"success": True, "message": "Đã đổi mật khẩu."})


@require_POST
def register(request):
    """Tạo User và hồ sơ học viên trong cùng transaction, sau đó đăng nhập."""
    data = read_json(request)
    if not data:
        return error("Dữ liệu đăng ký không hợp lệ.")

    username = str(data.get("username", "")).strip()
    password = data.get("password", "")
    email = str(data.get("email", "")).strip().lower()
    full_name = str(data.get("full_name", "")).strip()
    student_code = str(data.get("student_code", "")).strip() or None

    if len(username) < 3 or not password or not email or not full_name:
        return error("Hãy nhập tên đăng nhập, họ tên, email và mật khẩu.")

    try:
        validate_email(email)
        validate_password(password, User(username=username, email=email))
    except ValidationError as exc:
        return error(" ".join(exc.messages))

    if User.objects.filter(username__iexact=username).exists():
        return error("Tên đăng nhập đã được sử dụng.")

    if User.objects.filter(email__iexact=email).exists():
        return error("Email đã được sử dụng.")

    if student_code and UserProfile.objects.filter(student_code=student_code).exists():
        return error("Mã học viên đã được sử dụng.")

    # Hai bản ghi phải được tạo cùng nhau; nếu một bước lỗi thì hủy cả hai.
    try:
        with transaction.atomic():
            user = User.objects.create_user(username=username, email=email, password=password)
            UserProfile.objects.create(
                user=user,
                full_name=full_name,
                student_code=student_code,
                phone=str(data.get("phone", "")).strip() or None,
                class_name=str(data.get("class_name", "")).strip() or None,
                role=UserProfile.Role.STUDENT,
            )
    except IntegrityError:
        return error("Thông tin đăng ký đã tồn tại. Vui lòng kiểm tra lại.")

    auth_login(request, user)
    return JsonResponse({"success": True, "user": user_data(user)}, status=201)


@require_POST
def login(request):
    """Xác thực bằng Django; bổ sung hồ sơ cho tài khoản được tạo từ terminal."""
    data = read_json(request) or {}
    user = authenticate(
        request,
        username=str(data.get("username", "")).strip(),
        password=data.get("password", ""),
    )

    if user is None:
        return error("Tên đăng nhập hoặc mật khẩu không đúng.")

    # User tạo bằng createsuperuser có thể chưa có hồ sơ PTN.
    UserProfile.objects.get_or_create(
        user=user,
        defaults={
            "full_name": user.get_full_name() or user.username,
            "role": UserProfile.Role.ADMIN if user.is_superuser else UserProfile.Role.STUDENT,
        },
    )
    auth_login(request, user)
    return JsonResponse({"success": True, "user": user_data(user)})


@require_POST
def logout(request):
    """Kết thúc phiên đăng nhập hiện tại."""
    auth_logout(request)
    return JsonResponse({"success": True, "message": "Đã đăng xuất."})


# API quản trị người dùng; các thao tác bên dưới được kiểm tra quyền admin.
def admin_user_data(profile):
    """Chọn các trường cần hiển thị trong danh sách quản trị người dùng."""
    user = profile.user
    return {
        "id": user.id,
        "username": user.username,
        "full_name": profile.full_name,
        "email": user.email,
        "student_code": profile.student_code or "",
        "class_name": profile.class_name or "",
        "role": profile.role,
    }


@admin_required
def admin_overview(request):
    """Đọc trạng thái database và số lượng tài khoản/raster, không sửa cấu hình."""
    if request.method != "GET":
        return error("Chỉ hỗ trợ phương thức GET.", 405)

    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
            cursor.fetchone()

        from layers.models import RasterMetadata

        return JsonResponse({
            "success": True,
            "overview": {
                "database_online": True,
                "student_count": UserProfile.objects.filter(role=UserProfile.Role.STUDENT).count(),
                "admin_count": UserProfile.objects.filter(role=UserProfile.Role.ADMIN).count(),
                "raster_count": RasterMetadata.objects.count(),
            },
        })
    except DatabaseError:
        return error("Không thể kết nối cơ sở dữ liệu.", 503)


@admin_required
def admin_users(request):
    """Tìm tài khoản theo vai trò hoặc từ khóa; giới hạn tối đa 100 kết quả."""
    if request.method != "GET":
        return error("Chỉ hỗ trợ phương thức GET.", 405)

    keyword = request.GET.get("q", "").strip()
    role = request.GET.get("role", "").strip()

    profiles = UserProfile.objects.select_related("user").order_by("full_name", "user__username")

    if role:
        if role not in UserProfile.Role.values:
            return error("Vai trò lọc không hợp lệ.")
        profiles = profiles.filter(role=role)

    if keyword:
        profiles = profiles.filter(
            Q(full_name__icontains=keyword)
            | Q(user__username__icontains=keyword)
            | Q(user__email__icontains=keyword)
            | Q(student_code__icontains=keyword)
        )

    return JsonResponse({"success": True, "users": [admin_user_data(profile) for profile in profiles[:100]]})


@admin_required
def update_user_role(request, user_id):
    """Đổi vai trò tài khoản khác; không cho quản trị viên tự đổi vai trò."""
    if request.method != "PUT":
        return error("Chỉ hỗ trợ phương thức PUT.", 405)

    data = read_json(request)
    role = str(data.get("role", "")).strip() if data else ""

    if role not in UserProfile.Role.values:
        return error("Vai trò không hợp lệ.")

    try:
        profile = UserProfile.objects.select_related("user").get(user_id=user_id)
    except UserProfile.DoesNotExist:
        return error("Không tìm thấy người dùng.", 404)

    if profile.user_id == request.user.id:
        return error("Không thể tự thay đổi vai trò của chính mình.")

    profile.role = role
    profile.save(update_fields=["role", "updated_at"])

    return JsonResponse({"success": True, "message": "Đã cập nhật vai trò.", "user": admin_user_data(profile)})
