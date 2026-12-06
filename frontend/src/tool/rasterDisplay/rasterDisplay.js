// Các mục trong menu Hiển thị dữ liệu raster.
import { createLayerDisplayFeatures } from '../otherTools/ui.js'

// Mã bên trái trùng với data-section của nút trình bày trong index.html.
export const RASTER_STYLE_DEFINITIONS = {
  'raster-aerial': {
    kind: 'raster', rasterType: 'aerial', title: 'Trình bày ảnh hàng không',
  },
  'raster-dem': {
    kind: 'raster', rasterType: 'dem', title: 'Trình bày dữ liệu DEM',
  },
  'raster-satellite': {
    kind: 'raster', rasterType: 'satellite', title: 'Trình bày ảnh vệ tinh',
  },
  'raster-thematic': {
    kind: 'raster', rasterType: 'thematic', title: 'Trình bày raster chuyên đề',
  },
}

// Mỗi bảng bật/tắt chỉ liệt kê các lớp phù hợp với loại dữ liệu đã chọn.
const RASTER_VISIBILITY_DEFINITIONS = [
  {
    id: 'raster-show-aerial', title: 'Hiển thị ảnh hàng không', kind: 'raster', rasterType: 'aerial',
  },
  {
    id: 'raster-show-dem', title: 'Hiển thị dữ liệu DEM', kind: 'raster', rasterType: 'dem',
  },
  {
    id: 'raster-show-satellite', title: 'Hiển thị ảnh vệ tinh', kind: 'raster', rasterType: 'satellite',
  },
  {
    id: 'raster-show-thematic', title: 'Hiển thị raster chuyên đề', kind: 'raster', rasterType: 'thematic',
  },
]

// Dùng chung công cụ overview và tra cứu, mở sẵn chế độ raster từ menu này.
export function createRasterDisplayFeatures(context) {
  return createLayerDisplayFeatures(
    context, 'raster', RASTER_STYLE_DEFINITIONS, RASTER_VISIBILITY_DEFINITIONS,
  )
}
