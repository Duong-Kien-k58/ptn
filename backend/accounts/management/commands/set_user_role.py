"""Đổi vai trò từ terminal: python manage.py set_user_role <username> <student|admin>."""

from django.core.management.base import BaseCommand, CommandError

from accounts.models import UserProfile


class Command(BaseCommand):
    """Lệnh quản trị vai trò cho tài khoản đã có hồ sơ PTN."""

    help = "Set an account role to student or admin."

    def add_arguments(self, parser):
        """Nhận tên đăng nhập và vai trò student/admin từ dòng lệnh."""
        parser.add_argument("username", help="Username to update")  # Username cần đổi quyền
        parser.add_argument("role", choices=["student", "admin"], help="New role")  # Quyền mới, chỉ cho student hoặc admin

    def handle(self, *args, **options):
        """Tìm hồ sơ, lưu vai trò mới và báo lỗi nếu không tìm thấy hồ sơ."""
        try:
            profile = UserProfile.objects.select_related("user").get(
                user__username=options["username"],
            )
        except UserProfile.DoesNotExist as exc:
            raise CommandError("User profile was not found.") from exc  # Không tìm thấy thì báo lỗi

        profile.role = options["role"]  # Gán quyền mới
        profile.save(update_fields=["role", "updated_at"])  # Lưu quyền vào database
        self.stdout.write(
            self.style.SUCCESS(f"Role for {profile.user.username} is now {options['role']}."),
        )
