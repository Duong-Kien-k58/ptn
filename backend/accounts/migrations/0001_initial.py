"""Tạo bảng hồ sơ và bổ sung hồ sơ cho tài khoản Django đã có."""

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def create_existing_profiles(apps, schema_editor):
    """Bổ sung hồ sơ còn thiếu; tài khoản superuser được gán vai trò quản trị."""
    User = apps.get_model(*settings.AUTH_USER_MODEL.split('.'))
    Profile = apps.get_model('accounts', 'UserProfile')
    alias = schema_editor.connection.alias
    for user in User.objects.using(alias).all().iterator():
        Profile.objects.using(alias).get_or_create(
            user_id=user.pk,
            defaults={
                'full_name': f'{user.first_name} {user.last_name}'.strip() or user.username,
                'role': 'admin' if user.is_superuser else 'student',
            },
        )


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='UserProfile',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('full_name', models.CharField(max_length=150)),
                ('student_code', models.CharField(blank=True, max_length=50, null=True, unique=True)),
                ('phone', models.CharField(blank=True, max_length=20, null=True)),
                ('class_name', models.CharField(blank=True, max_length=100, null=True)),
                ('avatar', models.CharField(blank=True, max_length=255, null=True)),
                ('role', models.CharField(choices=[('student', 'Học viên'), ('admin', 'Quản trị viên')], default='student', max_length=10)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
                ('user', models.OneToOneField(db_column='user_id', on_delete=django.db.models.deletion.CASCADE, related_name='profile', to=settings.AUTH_USER_MODEL)),
            ],
            options={
                'db_table': 'user_profiles',
            },
        ),
        migrations.RunPython(create_existing_profiles, migrations.RunPython.noop),
    ]
