"""Nối từng URL dữ liệu GIS trực tiếp với phần xử lý vector hoặc raster."""

from django.urls import path

from . import raster, vector, views

urlpatterns = [
    path("health/", views.health),
    path("features/<str:layer_name>/add/", vector.add_feature),
    path("features/<str:layer_name>/<int:feature_id>/edit/", vector.edit_feature),
    path("features/<str:layer_name>/<int:feature_id>/delete/", vector.delete_feature),
    path("rasters/", raster.list_rasters),
    path("rasters/upload/", raster.save_raster),
    path("rasters/<str:raster_name>/upload/", raster.save_raster),
    path("rasters/<str:raster_name>/metadata/", raster.update_raster_metadata),
    path("rasters/<str:raster_name>/sync/", raster.sync_raster_from_geoserver),
    path("rasters/<str:raster_name>/delete/", raster.delete_raster),
]
