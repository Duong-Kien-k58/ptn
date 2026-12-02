"""Gộp lịch sử metadata raster 0001–0004; giữ tương thích database đã nâng cấp."""

from django.db import migrations, models


def add_existing_rasters(apps, schema_editor):  # Hàm thêm dữ liệu raster có sẵn
    """Khai báo ảnh nền VN25K và DEM Việt Nam nếu metadata của chúng chưa tồn tại."""
    RasterMetadata = apps.get_model("layers", "RasterMetadata")  # Lấy model RasterMetadata tại thời điểm migration
    for name, title in [
        ("fast_alpha", "Dữ liệu nền VN25K"),  # Raster nền VN25K
        ("SRTM_30_VN_UTM", "DEM Việt Nam (SRTM 30 m)"),  # Raster DEM
    ]:
        RasterMetadata.objects.using(schema_editor.connection.alias).get_or_create(
            name=name,
            defaults={"title": title}
        )

def classify_existing_rasters(apps, schema_editor):
    """Gán ảnh nền VN25K vào nhóm vệ tinh và SRTM vào nhóm DEM."""
    RasterMetadata = apps.get_model("layers", "RasterMetadata")
    RasterMetadata.objects.using(schema_editor.connection.alias).filter(name="fast_alpha").update(presentation_type="satellite")
    RasterMetadata.objects.using(schema_editor.connection.alias).filter(name="SRTM_30_VN_UTM").update(presentation_type="dem")

def align_restored_metadata(apps, schema_editor):
    """Bỏ dấu xóa cũ, chuẩn hóa nhóm raster và khôi phục liên kết CoverageStore."""
    Raster = apps.get_model("layers", "RasterMetadata")
    alias = schema_editor.connection.alias
    if schema_editor.connection.vendor == "postgresql":
        with schema_editor.connection.cursor() as cursor:
            columns = schema_editor.connection.introspection.get_table_description(cursor, "raster_metadata")
            if any(column.name == "is_deleted" for column in columns):
                # PTN xóa metadata trực tiếp; bỏ các dấu xóa của dự án cũ.
                cursor.execute('DELETE FROM "raster_metadata" WHERE "is_deleted" = TRUE')
                cursor.execute('ALTER TABLE "raster_metadata" DROP COLUMN "is_deleted"')

    valid_types = {"satellite", "aerial", "dem", "thematic"}
    for raster in Raster.objects.using(alias).all().iterator():
        technical = dict(raster.technical_metadata or {})
        previous_type = technical.pop("_previous_presentation_type", None)
        presentation_type = raster.presentation_type
        if presentation_type not in valid_types:
            if previous_type in valid_types:
                presentation_type = previous_type
            elif raster.name.startswith("dem_") or raster.name == "SRTM_30_VN_UTM":
                presentation_type = "dem"
            else:
                presentation_type = "satellite" if raster.name == "fast_alpha" else "thematic"
        if raster.name in {"fast_alpha", "SRTM_30_VN_UTM"}:
            technical["coverage_store"] = "anh25k" if raster.name == "fast_alpha" else "demvn"
        Raster.objects.using(alias).filter(pk=raster.pk).update(
            presentation_type=presentation_type, technical_metadata=technical,
        )


class Migration(migrations.Migration):

    # Giữ để Django nhận ra cả lịch sử cũ khi phục hồi database.
    replaces = [
        ('layers', '0001_initial'),
        ('layers', '0002_rastermetadata_technical_metadata'),
        ('layers', '0003_rastermetadata_presentation_type'),
        ('layers', '0004_align_restored_metadata'),
    ]

    initial = True

    dependencies = [
    ]

    operations = [
        migrations.CreateModel(
            name='RasterMetadata',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('name', models.CharField(max_length=63, unique=True)),
                ('title', models.CharField(max_length=150)),
                ('crs', models.CharField(blank=True, max_length=64)),
                ('bbox', models.JSONField(default=list)),
                ('width', models.PositiveIntegerField(blank=True, null=True)),
                ('height', models.PositiveIntegerField(blank=True, null=True)),
                ('source_filename', models.CharField(blank=True, max_length=255)),
                ('created_at', models.DateTimeField(auto_now_add=True)),
                ('updated_at', models.DateTimeField(auto_now=True)),
            ],
            options={
                'db_table': 'raster_metadata',
                'ordering': ['title', 'name'],
            },
        ),
        migrations.RunPython(
            code=add_existing_rasters,
            reverse_code=migrations.RunPython.noop,
        ),
        migrations.AddField(
            model_name='rastermetadata',
            name='technical_metadata',
            field=models.JSONField(blank=True, default=dict),
        ),
        migrations.AddField(
            model_name='rastermetadata',
            name='presentation_type',
            field=models.CharField(choices=[('satellite', 'Ảnh vệ tinh'), ('aerial', 'Ảnh hàng không'), ('dem', 'Dữ liệu DEM'), ('thematic', 'Raster chuyên đề')], default='thematic', max_length=16),
        ),
        migrations.RunPython(
            code=classify_existing_rasters,
            reverse_code=migrations.RunPython.noop,
        ),
        migrations.RunPython(
            code=align_restored_metadata,
        ),
    ]
