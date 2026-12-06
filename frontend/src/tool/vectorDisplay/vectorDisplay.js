// Các mục trong menu Hiển thị dữ liệu vector.
import { createLayerDisplayFeatures } from '../otherTools/ui.js'

// Mã bên trái trùng với data-section của nút trình bày trong index.html.
export const VECTOR_STYLE_DEFINITIONS = {
  'vector-line': {
    kind: 'vector', geometry: 'LineString', title: 'Trình bày dữ liệu đường',
  },
  'vector-point': {
    kind: 'vector', geometry: 'Point', title: 'Trình bày dữ liệu điểm',
  },
  'vector-polygon': {
    kind: 'vector', geometry: 'Polygon', title: 'Trình bày dữ liệu vùng',
  },
  'vector-thematic': {
    kind: 'vector', thematic: true, title: 'Trình bày vector chuyên đề',
  },
}

// Mỗi bảng bật/tắt chỉ liệt kê các lớp phù hợp với loại dữ liệu đã chọn.
const VECTOR_VISIBILITY_DEFINITIONS = [
  {
    id: 'vector-show-line', title: 'Hiển thị dữ liệu đường', kind: 'vector', geometry: 'LineString',
  },
  {
    id: 'vector-show-point', title: 'Hiển thị dữ liệu điểm', kind: 'vector', geometry: 'Point',
  },
  {
    id: 'vector-show-polygon', title: 'Hiển thị dữ liệu vùng', kind: 'vector', geometry: 'Polygon',
  },
  {
    id: 'vector-show-thematic', title: 'Hiển thị vector chuyên đề', kind: 'vector',
  },
]

// Dùng chung công cụ overview và tra cứu, mở sẵn chế độ vector từ menu này.
export function createVectorDisplayFeatures(context) {
  return createLayerDisplayFeatures(
    context, 'vector', VECTOR_STYLE_DEFINITIONS, VECTOR_VISIBILITY_DEFINITIONS,
  )
}
