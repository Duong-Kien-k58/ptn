#!/usr/bin/env python
"""Điểm chạy các lệnh Django: check, migrate, test và runserver."""
import os
import sys


def main():
    """Nạp cấu hình PTN và chuyển tham số dòng lệnh cho Django thực thi."""
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'config.settings')
    try:
        from django.core.management import execute_from_command_line
    except ImportError as exc:
        raise ImportError(
            "Couldn't import Django. Are you sure it's installed and "
            "available on your PYTHONPATH environment variable? Did you "
            "forget to activate a virtual environment?"
        ) from exc
    execute_from_command_line(sys.argv)


if __name__ == '__main__':
    main()
