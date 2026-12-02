// Dùng chung: form trình bày, dựng SLD, kiểm tra WMS và lưu cấu hình.
import { GEOSERVER_CONFIG, MAP_LAYER_CONFIGS, loadVectorLayerMetadata, fetchWms, getEnabledMapLayers } from '../map/map.js'
import { createToolPanel } from './panelUtils.js'

// Cấu hình trình bày dùng chung; giữ mã menu và khóa style đã lưu.
export const STYLE_DEFINITIONS = {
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

const STORAGE_KEY = 'ptn-layer-presentation-v1'
const CUSTOM_STYLE_NAME = 'ptn-custom'
const COLOR_MAPPED_RASTER_TYPES = new Set(['dem', 'thematic'])
const DEFAULT_RASTER_RANGE = { min: 0, max: 3000 }
const DEFAULT_RASTER_STEPS = 15
const MIN_RASTER_STEPS = 5
const MAX_RASTER_STEPS = 30
const wmsCapabilitiesRequests = new Map()
const THEMATIC_VERSION = 2
const NUMERIC_FIELD_TYPES = new Set([
  'number', 'byte', 'short', 'int', 'long', 'integer', 'float', 'double', 'decimal',
  'unsignedbyte', 'unsignedshort', 'unsignedint', 'unsignedlong',
  'positiveinteger', 'nonnegativeinteger', 'negativeinteger', 'nonpositiveinteger',
])
const PALETTES = {
  terrain: ['#006837', '#1a9850', '#66bd63', '#a6d96a', '#d9ef8b', '#ffffbf', '#fee08b', '#fdae61', '#f46d43', '#d73027', '#8c1d18', '#f5f5f5'],
  elevation: ['#0b3d2e', '#146b3a', '#2f8f46', '#62ad55', '#9fcf6b', '#d8e68a', '#f2e6a2', '#d6b46c', '#ad7d4f', '#805238', '#57382e', '#d9d9d9', '#ffffff'],
  spectral: ['#5e4fa2', '#3f75b5', '#3288bd', '#41b6c4', '#66c2a5', '#a6d96a', '#d9ef8b', '#ffffbf', '#fee08b', '#fdae61', '#f46d43', '#d53e4f', '#9e0142'],
  viridis: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'],
  earth: ['#183a37', '#285943', '#3f7652', '#659157', '#91b45f', '#c4cd73', '#e2d49a', '#cfb27c', '#aa7b55', '#81503b', '#5b342d', '#e8e1d5'],
  blue: ['#f7fbff', '#e3eef9', '#cfe1f2', '#b5d4e9', '#93c4df', '#6baed6', '#4292c6', '#2171b5', '#08519c', '#08306b'],
  warm: ['#ffffcc', '#ffeda0', '#fed976', '#feb24c', '#fd8d3c', '#fc4e2a', '#e31a1c', '#bd0026', '#800026'],
  category: ['#2dd4bf', '#60a5fa', '#fbbf24', '#f87171', '#a78bfa', '#34d399', '#fb7185'],
}


function escapeXml(value) {
  // Mã hóa ký tự đặc biệt trước khi ghép giá trị vào XML SLD.
  return String(value).replace(/[<>&'\"]/g, (character) => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;',
  })[character])
}

function number(value, fallback, min = -Infinity, max = Infinity) {
  // Đọc số hữu hạn, giới hạn khoảng cho phép và dùng mặc định nếu không hợp lệ.
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, min), max) : fallback
}

function interpolatePalette(paletteName, count) {
  // Nội suy bảng màu để có đúng số mốc màu được yêu cầu.
  const anchors = PALETTES[paletteName] || PALETTES.terrain
  if (count <= 1) return [anchors[0]]
  return Array.from({ length: count }, (_, index) => {
    // Nội suy một mốc màu theo vị trí giữa các màu gốc.
    const position = index * (anchors.length - 1) / (count - 1)
    const left = Math.floor(position)
    const right = Math.min(left + 1, anchors.length - 1)
    const ratio = position - left
    const channels = [1, 3, 5].map((offset) => {
      // Nội suy một kênh RGB và chuyển về chuỗi hex hai ký tự.
      const start = parseInt(anchors[left].slice(offset, offset + 2), 16)
      const end = parseInt(anchors[right].slice(offset, offset + 2), 16)
      return Math.round(start + (end - start) * ratio).toString(16).padStart(2, '0')
    })
    return `#${channels.join('')}`
  })
}

function steppedGradient(colors) {
  // Tạo dải màu CSS chia thành từng khoảng rời nhau.
  const stops = colors.flatMap((color, index) => {
    // Tạo cặp điểm đầu/cuối của từng khoảng màu CSS.
    const start = index * 100 / colors.length
    const end = (index + 1) * 100 / colors.length
    return [`${color} ${start}%`, `${color} ${end}%`]
  })
  return `linear-gradient(90deg, ${stops.join(', ')})`
}

function svgElement(name, attributes) {
  // Tạo phần tử SVG và gán các thuộc tính cho hình xem trước.
  const element = document.createElementNS('http://www.w3.org/2000/svg', name)
  Object.entries(attributes).forEach(([key, value]) => element.setAttribute(key, value))
  return element
}

function starPoints(centerX, centerY, outerRadius, innerRadius) {
  // Tính tọa độ mười đỉnh xen kẽ để dựng ký hiệu ngôi sao.
  return Array.from({ length: 10 }, (_, index) => {
    // Tính một đỉnh ngoài hoặc đỉnh trong của ngôi sao.
    const angle = -Math.PI / 2 + index * Math.PI / 5
    const radius = index % 2 ? innerRadius : outerRadius
    return `${centerX + Math.cos(angle) * radius},${centerY + Math.sin(angle) * radius}`
  }).join(' ')
}

function getLayerName(layer) {
  // Đọc tên lớp đầy đủ từ tham số WMS.
  return layer.getSource()?.getParams?.().LAYERS || ''
}

function getSldLayerName(layer) {
  // Chọn tên NamedLayer phù hợp với vector/raster và endpoint GeoServer.
  const qualifiedName = getLayerName(layer)
  const [workspace, shortName] = qualifiedName.split(':')
  if (!workspace || !shortName) return qualifiedName

  // GeoServer ghép NamedLayer không đồng nhất trên endpoint WMS theo workspace:
  // coverage raster cần namespace, còn feature type vector cần tên ngắn.
  if (layer.get('layerKind') === 'raster') return qualifiedName
  const sourceUrl = layer.getSource()?.getUrls?.()[0]
  if (!sourceUrl) return qualifiedName
  const pathname = new URL(sourceUrl, window.location.origin).pathname.replace(/\/+$/, '')
  return pathname.endsWith(`/geoserver/${workspace}/wms`) ? shortName : qualifiedName
}

function readSavedStyles() {
  // Đọc style trong localStorage; trả cấu hình rỗng khi dữ liệu không hợp lệ.
  try {
    const styles = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (!styles || typeof styles !== 'object' || Array.isArray(styles)) return {}
    const legacy = { 'style-point': 'vector-point', 'style-line': 'vector-line', 'style-polygon': 'vector-polygon', 'style-thematic': 'vector-thematic', 'style-satellite': 'raster-satellite', 'style-dem': 'raster-dem' }
    return Object.fromEntries(Object.entries(styles).filter(([, value]) => value && typeof value === 'object').map(([key, value]) => [key, { ...value, section: legacy[value.section] || value.section }]))
  } catch {
    return {}
  }
}

function writeSavedStyles(styles) {
  // Lưu style vào trình duyệt và báo kết quả ghi thành công hay thất bại.
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(styles))
    return true
  } catch {
    return false
  }
}

function wrapSld(layerName, symbolizer, rules = '') {
  // Ghép tên lớp, quy tắc và ký hiệu thành tài liệu SLD hoàn chỉnh.
  return `<?xml version="1.0" encoding="UTF-8"?>
<sld:StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:sld="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc">
  <sld:NamedLayer><sld:Name>${escapeXml(layerName)}</sld:Name><sld:UserStyle><sld:Name>${CUSTOM_STYLE_NAME}</sld:Name><sld:IsDefault>1</sld:IsDefault><sld:FeatureTypeStyle>
    ${rules || `<sld:Rule>${symbolizer}</sld:Rule>`}
  </sld:FeatureTypeStyle></sld:UserStyle></sld:NamedLayer>
</sld:StyledLayerDescriptor>`
}

// SLD là XML gửi cho GeoServer; tách từng thành phần để dễ sửa màu/nét.
function vectorSymbolizer(geometry, style) {
  // Dựng ký hiệu SLD cho điểm, đường hoặc vùng.
  let dashParameter = ''
  if (style.dash && style.dash !== 'solid') {
    dashParameter = `<sld:CssParameter name="stroke-dasharray">${style.dash}</sld:CssParameter>`
  }
  const stroke = `
    <sld:Stroke>
      <sld:CssParameter name="stroke">${style.stroke}</sld:CssParameter>
      <sld:CssParameter name="stroke-width">${style.width}</sld:CssParameter>
      <sld:CssParameter name="stroke-opacity">${style.strokeOpacity ?? 1}</sld:CssParameter>
      ${dashParameter}
    </sld:Stroke>`
  const fill = `
    <sld:Fill>
      <sld:CssParameter name="fill">${style.fill}</sld:CssParameter>
      <sld:CssParameter name="fill-opacity">${style.fillOpacity}</sld:CssParameter>
    </sld:Fill>`

  if (geometry === 'Point') {
    return `
      <sld:PointSymbolizer>
        <sld:Graphic>
          <sld:Mark>
            <sld:WellKnownName>${style.shape || 'circle'}</sld:WellKnownName>
            ${fill}${stroke}
          </sld:Mark>
          <sld:Size>${style.radius * 2}</sld:Size>
        </sld:Graphic>
      </sld:PointSymbolizer>`
  }
  if (geometry === 'LineString') {
    return `<sld:LineSymbolizer>${stroke}</sld:LineSymbolizer>`
  }
  return `<sld:PolygonSymbolizer>${fill}${stroke}</sld:PolygonSymbolizer>`
}

function buildSimpleVectorSld(layer, geometry, style) {
  // Tạo SLD một kiểu ký hiệu cho toàn bộ lớp vector.
  return wrapSld(getSldLayerName(layer), vectorSymbolizer(geometry, style))
}

// Khoảng đều: lấy cận dưới, bỏ cận trên; riêng khoảng cuối lấy cả cận trên.
function buildClassFilter(state, item, isLastClass) {
  // Dựng bộ lọc theo giá trị riêng biệt hoặc khoảng phân loại.
  const fieldName = escapeXml(state.field)
  if (state.method !== 'range') {
    return `
      <ogc:PropertyIsEqualTo>
        <ogc:PropertyName>${fieldName}</ogc:PropertyName>
        <ogc:Literal>${escapeXml(item.value)}</ogc:Literal>
      </ogc:PropertyIsEqualTo>`
  }
  const upperOperator = isLastClass ? 'PropertyIsLessThanOrEqualTo' : 'PropertyIsLessThan'
  return `
    <ogc:And>
      <ogc:PropertyIsGreaterThanOrEqualTo>
        <ogc:PropertyName>${fieldName}</ogc:PropertyName>
        <ogc:Literal>${item.min}</ogc:Literal>
      </ogc:PropertyIsGreaterThanOrEqualTo>
      <ogc:${upperOperator}>
        <ogc:PropertyName>${fieldName}</ogc:PropertyName>
        <ogc:Literal>${item.max}</ogc:Literal>
      </ogc:${upperOperator}>
    </ogc:And>`
}

function createClassStyle(geometry, color) {
  // Tạo ký hiệu cho một nhóm phân loại theo kiểu hình học.
  if (geometry === 'LineString') {
    return { stroke: color, width: 3, strokeOpacity: 1 }
  }
  if (geometry === 'Point') {
    return { fill: color, fillOpacity: .85, stroke: '#ffffff', width: 1.2, radius: 6 }
  }
  return { fill: color, fillOpacity: .7, stroke: '#263238', width: 1, strokeOpacity: 1 }
}

function createUnclassifiedStyle(geometry) {
  // Tạo ký hiệu dự phòng cho giá trị chưa thuộc nhóm phân loại.
  if (geometry === 'LineString') {
    return { stroke: '#94a3b8', width: 2, strokeOpacity: .75 }
  }
  if (geometry === 'Point') {
    return { fill: '#94a3b8', fillOpacity: .65, stroke: '#ffffff', width: 1, radius: 5 }
  }
  return { fill: '#94a3b8', fillOpacity: .35, stroke: '#475569', width: 1, strokeOpacity: 1 }
}

function createThematicClasses(values, state) {
  const usable = values.filter((value) => value !== null && value !== undefined && String(value).trim() !== '')
  if (!usable.length) throw new Error('Trường đã chọn không có dữ liệu để phân loại.')
  const counts = new Map()
  for (const value of usable) {
    const key = String(value)
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  let classes
  if (state.method === 'unique') {
    // Phân loại đủ mọi giá trị, không cắt danh sách theo một số lớp nhập trước.
    const numericKeys = [...counts.keys()].every((value) => Number.isFinite(Number(value)))
    classes = [...counts].sort(([first], [second]) =>
      (numericKeys ? Number(first) - Number(second) : 0) || first.localeCompare(second, 'vi', { numeric: true }),
    )
      .map(([value, count]) => ({ value, label: value, count }))
  } else {
    const numeric = usable.map((value) => {
      if (typeof value === 'number') return value
      if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value.trim())) return NaN
      return Number(value)
    })
    if (numeric.some((value) => !Number.isFinite(value))) {
      throw new Error('Phân bố đều chỉ dùng cho trường có toàn bộ giá trị hợp lệ là số. Hãy chọn Giá trị riêng biệt cho trường chữ.')
    }
    const min = numeric.reduce((result, value) => Math.min(result, value), Infinity)
    const max = numeric.reduce((result, value) => Math.max(result, value), -Infinity)
    // Số khoảng tự theo bảng màu; số đối tượng chỉ dùng để thống kê từng nhóm.
    const count = (PALETTES[state.palette] || PALETTES.category).length
    const bounds = Array.from({ length: count + 1 }, (_, index) =>
      index === 0 ? min : index === count ? max : min * (1 - index / count) + max * (index / count),
    ).filter((value, index, items) => index === 0 || value > items[index - 1])
    const format = (value) => value.toLocaleString('vi-VN', { maximumSignificantDigits: 12 })
    classes = min === max ? [{ min, max, label: format(min), count: 0 }]
      : bounds.slice(1).map((upper, index) => ({
        min: bounds[index], max: upper, count: 0,
        label: `[${format(bounds[index])}; ${format(upper)}${index === bounds.length - 2 ? ']' : ')'}`,
      }))
    for (const value of numeric) {
      const index = classes.findIndex((item, position) => value >= item.min
        && (value < item.max || (position === classes.length - 1 && value === item.max)))
      if (index < 0) throw new Error('Không xác định được khoảng phân loại cho một giá trị số.')
      classes[index].count += 1
    }
  }
  return { classes, totalCount: values.length, missingCount: values.length - usable.length }
}

function buildThematicVectorSld(layer, geometry, state, classes) {
  // Tạo SLD chuyên đề từ danh sách nhóm và bảng màu.
  const colors = interpolatePalette(state.palette, classes.length)
  const rules = classes.map((item, index) => {
    // Dựng quy tắc SLD cho một nhóm phân loại.
    const color = colors[index]
    const filter = buildClassFilter(state, item, index === classes.length - 1)
    const symbolizer = vectorSymbolizer(geometry, createClassStyle(geometry, color))
    return `
      <sld:Rule>
        <sld:Title>${escapeXml(item.label)}</sld:Title>
        <ogc:Filter>${filter}</ogc:Filter>
        ${symbolizer}
      </sld:Rule>`
  }).join('')

  // Chỉ dùng ký hiệu dự phòng cho dữ liệu trống hoặc mới phát sinh sau phân loại.
  const symbolizer = vectorSymbolizer(geometry, createUnclassifiedStyle(geometry))
  const otherRule = `
      <sld:Rule>
        <sld:Title>Chưa có giá trị hoặc chưa phân loại</sld:Title>
        <ogc:ElseFilter/>${symbolizer}
      </sld:Rule>`
  return wrapSld(getSldLayerName(layer), '', rules + otherRule).replace(/>\s+</g, '><')
}

function buildRasterSld(layer, state, withColorMap) {
  // Dựng SLD raster với thang màu hoặc hiệu chỉnh tương phản ảnh.
  let colorMap = ''
  if (withColorMap) {
    if (state.max <= state.min) throw new Error('Giá trị lớn nhất phải lớn hơn giá trị nhỏ nhất.')
    const steps = Math.round(number(state.steps, DEFAULT_RASTER_STEPS, MIN_RASTER_STEPS, MAX_RASTER_STEPS))
    const colors = interpolatePalette(state.palette, steps)
    const step = (state.max - state.min) / steps
    const entries = colors.map((color, index) => {
      // Tạo mốc ColorMap theo màu và khoảng giá trị raster.
      const quantity = state.min + step * index
      const nextQuantity = state.min + step * (index + 1)
      // GeoServer dùng quantity làm cận trên; dịch mốc cuối để lấy cả max.
      const upper = index === colors.length - 1
        ? state.max + Math.max(1, Math.abs(state.max)) * Number.EPSILON * 2
        : nextQuantity
      return `<sld:ColorMapEntry color="${color}" quantity="${upper}" label="${quantity.toFixed(1)} – ${nextQuantity.toFixed(1)}"/>`
    })
    entries.unshift(`<sld:ColorMapEntry color="#000000" opacity="0" quantity="${state.min}"/>`)
    colorMap = `<sld:ColorMap type="intervals">${entries.join('')}</sld:ColorMap>`
  }
  // ColorMap phân loại theo giá trị pixel gốc. Normalize/Gamma làm thay đổi
  // giá trị trước khi phân màu nên chỉ dùng cho ảnh RGB.
  const contrast = !withColorMap && (state.normalize || state.gamma !== 1)
    ? `<sld:ContrastEnhancement>${state.normalize ? '<sld:Normalize/>' : ''}<sld:GammaValue>${state.gamma}</sld:GammaValue></sld:ContrastEnhancement>`
    : ''
  // ImageMosaic có alpha có thể lỗi khi tăng tương phản toàn ảnh.
  // Áp dụng riêng từng kênh để GeoServer xử lý đúng RGB hoặc ảnh xám.
  const metadata = layer.get('rasterMetadata') || {}
  const bands = Number(metadata.technical_metadata?.band_count ?? metadata.band_count)
  const channelNames = bands === 1 ? ['Gray'] : ['Red', 'Green', 'Blue']
  const channels = contrast ? `<sld:ChannelSelection>${channelNames.map((name, index) =>
    `<sld:${name}Channel><sld:SourceChannelName>${index + 1}</sld:SourceChannelName>${contrast}</sld:${name}Channel>`,
  ).join('')}</sld:ChannelSelection>` : ''
  const symbolizer = `<sld:RasterSymbolizer>${channels}${colorMap}</sld:RasterSymbolizer>`
  return wrapSld(getSldLayerName(layer), symbolizer)
}

async function validateSld(layer, sld) {
  // Thử ảnh trên phạm vi thật; ảnh toàn cầu 2×2 thường rỗng nên bỏ sót lỗi raster.
  const source = layer.getSource()
  const sourceUrl = source?.getUrls?.()[0]
  if (!sourceUrl) throw new Error('Lớp không có địa chỉ WMS để áp dụng style.')
  const url = new URL(sourceUrl, window.location.origin)
  url.search = ''
  if (!wmsCapabilitiesRequests.has(sourceUrl)) {
    const capabilitiesUrl = new URL(url)
    capabilitiesUrl.search = new URLSearchParams({ service: 'WMS', request: 'GetCapabilities' })
    const request = fetch(capabilitiesUrl, { cache: 'no-store' }).then(async (response) => {
      if (!response.ok) throw new Error(`Không đọc được phạm vi WMS (HTTP ${response.status}).`)
      return new DOMParser().parseFromString(await response.text(), 'text/xml')
    })
    wmsCapabilitiesRequests.set(sourceUrl, request)
    request.catch(() => wmsCapabilitiesRequests.delete(sourceUrl))
  }
  const capabilities = await wmsCapabilitiesRequests.get(sourceUrl)
  const names = [getLayerName(layer), getLayerName(layer).split(':').at(-1)]
  const child = (element, name) => Array.from(element.children).find((item) => item.localName === name)
  const entry = Array.from(capabilities.getElementsByTagName('*')).find((element) =>
    element.localName === 'Layer' && names.includes(child(element, 'Name')?.textContent),
  )
  const bounds = entry && child(entry, 'EX_GeographicBoundingBox')
  const extent = bounds && ['westBoundLongitude', 'southBoundLatitude', 'eastBoundLongitude', 'northBoundLatitude']
    .map((name) => Number(child(bounds, name)?.textContent))
  if (!extent?.every(Number.isFinite) || extent[0] >= extent[2] || extent[1] >= extent[3]) {
    throw new Error('Không đọc được phạm vi lớp để kiểm tra style.')
  }
  const params = {
    service: 'WMS', version: '1.1.1', request: 'GetMap', layers: getLayerName(layer),
    styles: CUSTOM_STYLE_NAME, sld_body: sld, srs: 'EPSG:4326', bbox: extent.join(','),
    width: '64', height: '64', format: 'image/png', transparent: 'true',
  }
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value))
  const response = await fetchWms(url)
  const contentType = response.headers.get('content-type') || ''
  if (!response.ok || !contentType.startsWith('image/')) {
    const detail = (await response.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 220)
    throw new Error(detail || `GeoServer từ chối style (HTTP ${response.status}).`)
  }
}

export function createLayerStyleTool({ map, thematicGroups, rasterGroup, definitions }) {
  // Quản lý biểu mẫu, xem trước, áp dụng và lưu cách trình bày lớp.
  const SECTION_CONFIG = definitions
  const panel = createToolPanel({
    id: 'layer-style-panel',
    title: 'Trình bày lớp dữ liệu',
    content: `
      <label>Lớp dữ liệu<select data-style-layer></select></label>
      <div class="layer-style-preview" data-style-preview></div>
      <div class="layer-style-controls" data-style-controls></div>
      <button type="button" data-style-classify hidden>Phân loại</button>
      <p class="tool-hint" data-classification-summary hidden></p>
      <div class="data-result" data-classification-list hidden></div>
      <p class="tool-hint">Áp dụng chỉ thay đổi phiên làm việc hiện tại. Lưu sẽ ghi cấu hình vào trình duyệt này.</p>
      <div class="crud-status" data-style-status>Chọn lớp và thiết lập cách trình bày.</div>
      <div class="crud-form-actions"><button type="button" data-style-apply>Áp dụng</button><button type="button" data-style-save>Lưu</button><button type="button" class="secondary" data-style-reset>Mặc định</button></div>
    `,
  })
  const title = panel.querySelector('.tool-panel-header strong')
  const layerSelect = panel.querySelector('[data-style-layer]')
  const controls = panel.querySelector('[data-style-controls]')
  const preview = panel.querySelector('[data-style-preview]')
  const status = panel.querySelector('[data-style-status]')
  const classifyButton = panel.querySelector('[data-style-classify]')
  const classificationSummary = panel.querySelector('[data-classification-summary]')
  const classificationList = panel.querySelector('[data-classification-list]')
  const actionButtons = panel.querySelectorAll('[data-style-apply], [data-style-save], [data-style-reset], [data-style-classify]')
  const configs = new Map(MAP_LAYER_CONFIGS.map((config) => [config.id, config]))
  const sessionStyles = new Map()
  let currentSection = ''
  let currentDefinition = null
  let currentLayers = []
  let applying = false
  let classification = null
  let dataVersion = 0
  function allVectorLayers() {
    // Lấy các lớp vector từ các nhóm chuyên đề.
    return thematicGroups.flatMap((group) => group.getLayers().getArray())
  }

  function rasterType(layer) {
    // Đọc nhóm trình bày raster; mặc định là chuyên đề khi thiếu metadata.
    const metadata = layer.get('rasterMetadata') || {}
    return metadata.presentation_type || 'thematic'
  }

  function availableLayers(definition) {
    // Lọc các lớp phù hợp với chức năng trình bày đang chọn.
    const enabled = getEnabledMapLayers(map)
    if (definition.kind === 'raster') {
      return enabled.filter((layer) => layer.get('layerKind') === 'raster' && rasterType(layer) === definition.rasterType)
    }
    return allVectorLayers().filter((layer) => enabled.includes(layer)).filter((layer) => {
      const config = configs.get(layer.get('configId'))
      return definition.thematic || config?.type === definition.geometry
    })
  }

  function currentLayer() {
    // Tìm lớp WMS ứng với lựa chọn hiện tại trong biểu mẫu style.
    return currentDefinition && availableLayers(currentDefinition).find((layer) => getLayerName(layer) === layerSelect.value)
  }

  function setStatus(message, isError = false) {
    // Hiển thị thông báo xử lý và đánh dấu lỗi khi cần.
    status.textContent = message
    status.classList.toggle('error', isError)
  }

  function fieldsFor(layer) {
    // Lấy thuộc tính WFS đã đọc tự động cho lớp vector.
    return configs.get(layer?.get('configId'))?.fields || []
  }

  function updateThematicMethod(preferDefault = false) {
    if (!currentDefinition?.thematic) return
    const field = fieldsFor(currentLayer()).find((item) => item.id === controls.querySelector('[data-field]')?.value)
    const type = field?.type?.toLowerCase()
    const numeric = NUMERIC_FIELD_TYPES.has(type)
    const method = controls.querySelector('[data-method]')
    method.querySelector('[value="range"]').disabled = Boolean(type) && !numeric
    if (preferDefault) method.value = numeric ? 'range' : 'unique'
    if (type && !numeric) method.value = 'unique'
    controls.querySelector('[data-method-hint]').textContent = numeric
      ? 'Trường số: chọn phân bố đều hoặc từng giá trị riêng biệt. Phân bố đều tự chia khoảng theo số màu của bảng màu.'
      : 'Giá trị riêng biệt: mỗi giá trị khác nhau là một nhóm; các đối tượng cùng giá trị dùng cùng màu.'
  }

  function clearClassification() {
    classification = null
    classificationSummary.hidden = true
    classificationSummary.textContent = ''
    classificationList.hidden = true
    classificationList.replaceChildren()
  }

  function rasterRange(layer) {
    // Đọc khoảng giá trị raster hoặc dùng khoảng mặc định khi thiếu thống kê.
    const metadata = layer?.get('rasterMetadata') || {}
    const technical = metadata.technical_metadata || {}
    const min = number(technical.value_min ?? metadata.value_min, DEFAULT_RASTER_RANGE.min)
    const max = number(technical.value_max ?? metadata.value_max, DEFAULT_RASTER_RANGE.max)
    return max > min ? { min, max } : { ...DEFAULT_RASTER_RANGE }
  }

  // 1. Dựng biểu mẫu theo loại dữ liệu được chọn.
  function renderControls() {
    // Dựng biểu mẫu trình bày theo kiểu vector, raster hoặc chuyên đề.
    const layer = currentLayer()
    controls.replaceChildren()
    preview.replaceChildren()
    clearClassification()
    classifyButton.hidden = !currentDefinition.thematic
    actionButtons.forEach((button) => {
      // Khóa các nút khi không có lớp phù hợp để trình bày.
      button.disabled = !layer
    })
    if (!layer) return setStatus('Chưa có lớp phù hợp với loại dữ liệu này.', true)

    if (currentDefinition.thematic) {
      const fields = fieldsFor(layer)
      controls.innerHTML = `
        <label>Trường phân loại<select data-field></select></label>
        <label>Phương pháp<select data-method><option value="unique">Giá trị riêng biệt</option><option value="range">Phân bố đều</option></select></label>
        <label>Bảng màu<select data-palette><option value="category">Phân loại</option><option value="terrain">Địa hình</option><option value="blue">Xanh lam</option><option value="warm">Màu nóng</option></select></label>
        <p class="tool-option tool-hint" data-method-hint></p>`
      const fieldSelect = controls.querySelector('[data-field]')
      fieldSelect.replaceChildren(...fields.map((field) => new Option(field.label || field.id, field.id)))
      updateThematicMethod(true)
      if (!fields.length) setStatus('Không đọc được trường thuộc tính dùng để phân loại.', true)
    } else if (currentDefinition.kind === 'vector') {
      const pointFields = currentDefinition.geometry === 'Point' ? `
        <label>Hình dạng<select data-shape><option value="circle">Hình tròn</option><option value="square">Hình vuông</option><option value="triangle">Tam giác</option><option value="star">Ngôi sao</option></select></label>
        <label>Kích thước<input data-radius type="number" min="2" max="30" value="6"></label>` : ''
      const fillFields = currentDefinition.geometry !== 'LineString' ? `
        <label>Màu nền<input data-fill type="color" value="#2dd4bf"></label>
        <label>Độ trong suốt nền<input data-fill-opacity type="range" min="0" max="1" step="0.05" value="0.65"></label>` : ''
      const strokeLabel = currentDefinition.geometry === 'LineString' ? 'Màu nét' : 'Màu đường viền'
      const widthLabel = currentDefinition.geometry === 'LineString' ? 'Độ rộng nét' : 'Độ rộng đường viền'
      controls.innerHTML = `${pointFields}${fillFields}
        <label>${strokeLabel}<input data-stroke type="color" value="#0f172a"></label>
        <label>${widthLabel}<input data-width type="number" min="0.5" max="12" step="0.5" value="2"></label>
        <label>Kiểu đường<select data-dash><option value="solid">Nét liền</option><option value="8 5">Nét đứt</option><option value="2 4">Nét chấm</option></select></label>`
    } else {
      const hasColorMap = COLOR_MAPPED_RASTER_TYPES.has(currentDefinition.rasterType)
      const range = rasterRange(layer)
      const rasterStyleFields = hasColorMap ? `
        <label>Giá trị nhỏ nhất<input data-min type="number" value="${range.min}"></label>
        <label>Giá trị lớn nhất<input data-max type="number" value="${range.max}"></label>
        <label>Số khoảng màu<input data-steps type="number" min="${MIN_RASTER_STEPS}" max="${MAX_RASTER_STEPS}" value="${DEFAULT_RASTER_STEPS}"></label>
        <label>Bảng màu<select data-palette><option value="terrain">Địa hình</option><option value="elevation">Cao độ tự nhiên</option><option value="spectral">Phổ màu</option><option value="viridis">Viridis</option><option value="earth">Màu đất</option><option value="blue">Xanh lam</option><option value="warm">Màu nóng</option></select></label>` : `
        <label>Gamma<input data-gamma type="range" min="0.2" max="3" step="0.1" value="1"></label>
        <label class="tool-option"><input data-normalize type="checkbox"> Chuẩn hóa tương phản</label>`
      controls.innerHTML = `
        <label>Độ hiển thị<input data-opacity type="range" min="0" max="1" step="0.05" value="1"></label>
        ${rasterStyleFields}`
    }
    renderPreview()
    setStatus('Điều chỉnh thông số rồi bấm Áp dụng hoặc Lưu.')
  }

  // 2. Đọc thông số từ biểu mẫu và tạo hình xem trước.
  function readState() {
    // Đọc và chuẩn hóa các thông số trình bày từ biểu mẫu.
    if (currentDefinition.thematic) {
      return {
        section: currentSection,
        field: controls.querySelector('[data-field]')?.value || '',
        method: controls.querySelector('[data-method]')?.value || 'unique',
        palette: controls.querySelector('[data-palette]')?.value || 'category',
      }
    }
    if (currentDefinition.kind === 'vector') {
      return {
        section: currentSection,
        fill: controls.querySelector('[data-fill]')?.value || '#2dd4bf',
        fillOpacity: number(controls.querySelector('[data-fill-opacity]')?.value, .65, 0, 1),
        stroke: controls.querySelector('[data-stroke]')?.value || '#0f172a',
        strokeOpacity: 1,
        width: number(controls.querySelector('[data-width]')?.value, 2, .5, 12),
        radius: number(controls.querySelector('[data-radius]')?.value, 6, 2, 30),
        shape: controls.querySelector('[data-shape]')?.value || 'circle',
        dash: controls.querySelector('[data-dash]')?.value || 'solid',
      }
    }
    const min = number(controls.querySelector('[data-min]')?.value, 0)
    const max = number(controls.querySelector('[data-max]')?.value, 3000)
    return {
      section: currentSection,
      opacity: number(controls.querySelector('[data-opacity]')?.value, 1, 0, 1),
      gamma: number(controls.querySelector('[data-gamma]')?.value, 1, .2, 3),
      normalize: Boolean(controls.querySelector('[data-normalize]')?.checked),
      palette: controls.querySelector('[data-palette]')?.value || 'terrain',
      steps: Math.round(number(controls.querySelector('[data-steps]')?.value, DEFAULT_RASTER_STEPS, MIN_RASTER_STEPS, MAX_RASTER_STEPS)),
      min,
      max,
    }
  }

  function fillControls(state) {
    // Điền cấu hình đã lưu vào các ô nhập tương ứng.
    Object.entries(state || {}).forEach(([key, value]) => {
      // Khôi phục giá trị từng ô nhập từ cấu hình đã lưu.
      const input = controls.querySelector(`[data-${key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)}]`)
      if (!input) return
      if (input.tagName === 'SELECT' && !Array.from(input.options).some((option) => option.value === String(value))) return
      if (input.type === 'checkbox') input.checked = Boolean(value)
      else input.value = value
    })
    updateThematicMethod()
    renderPreview()
    if (currentDefinition.thematic && state.field && state.field === readState().field && state?.classificationVersion === THEMATIC_VERSION
      && state.method === readState().method && state.classes?.length) {
      classification = {
        state: readState(), layerName: layerSelect.value, classes: state.classes,
        totalCount: state.totalCount, missingCount: state.missingCount,
      }
      showClassification(classification)
    }
  }

  function renderPreview() {
    // Vẽ ký hiệu hoặc dải màu xem trước từ thông số hiện tại.
    const state = readState()
    preview.replaceChildren()
    preview.style.opacity = ''
    if (currentDefinition.thematic) {
      const colors = classification?.classes.length
        ? interpolatePalette(state.palette, classification.classes.length)
        : PALETTES[state.palette] || PALETTES.terrain
      const ramp = document.createElement('div')
      ramp.className = 'layer-style-ramp'
      ramp.style.background = classification ? steppedGradient(colors) : `linear-gradient(90deg, ${colors.join(', ')})`
      preview.append(ramp)
      return
    }
    if (currentDefinition.kind === 'raster') {
      const hasColorMap = COLOR_MAPPED_RASTER_TYPES.has(currentDefinition.rasterType)
      const visual = document.createElement('div')
      visual.className = `layer-style-raster-visual${hasColorMap ? '' : ' original'}`
      visual.style.opacity = state.opacity
      if (hasColorMap) {
        const colors = interpolatePalette(state.palette, state.steps)
        visual.style.background = steppedGradient(colors)
      } else {
        visual.textContent = 'Ảnh gốc'
      }
      const details = document.createElement('div')
      details.className = 'layer-style-preview-details'
      const range = hasColorMap
        ? `${state.min} – ${state.max}${state.max <= state.min ? ' (không hợp lệ)' : ''} · `
        : ''
      const contrast = hasColorMap
        ? `${state.steps} khoảng màu theo giá trị pixel gốc`
        : `Gamma ${state.gamma} · ${state.normalize ? 'Có' : 'Không'} chuẩn hóa`
      details.textContent = `${range}Hiển thị ${Math.round(state.opacity * 100)}% · ${contrast}`
      preview.append(visual, details)
      return
    }
    const svg = svgElement('svg', { class: 'layer-style-vector-preview', viewBox: '0 0 120 70', 'aria-hidden': 'true' })
    const common = {
      stroke: state.stroke,
      'stroke-width': state.width,
      'stroke-dasharray': state.dash === 'solid' ? '' : state.dash,
    }
    let symbol
    if (currentDefinition.geometry === 'Point') {
      const radius = state.radius
      const pointAttributes = { ...common, fill: state.fill, 'fill-opacity': state.fillOpacity }
      if (state.shape === 'square') {
        symbol = svgElement('rect', { x: 60 - radius, y: 35 - radius, width: radius * 2, height: radius * 2, ...pointAttributes })
      } else if (state.shape === 'triangle') {
        symbol = svgElement('polygon', { points: `60,${35 - radius} ${60 + radius},${35 + radius} ${60 - radius},${35 + radius}`, ...pointAttributes })
      } else if (state.shape === 'star') {
        symbol = svgElement('polygon', { points: starPoints(60, 35, radius, radius * .45), ...pointAttributes })
      } else {
        symbol = svgElement('circle', { cx: 60, cy: 35, r: radius, ...pointAttributes })
      }
    } else if (currentDefinition.geometry === 'LineString') {
      symbol = svgElement('line', { x1: 12, y1: 52, x2: 108, y2: 18, fill: 'none', ...common })
    } else {
      symbol = svgElement('polygon', {
        points: '24,52 35,18 88,13 103,45 75,58',
        fill: state.fill,
        'fill-opacity': state.fillOpacity,
        ...common,
      })
    }
    svg.append(symbol)
    preview.append(svg)
  }

  // 3. Lấy dữ liệu phân loại, dựng SLD và áp dụng lên WMS.
  async function thematicClasses(layer, state) {
    // Đọc thuộc tính WFS và lập nhóm phân loại theo phương pháp đã chọn.
    if (!state.field) throw new Error('Hãy chọn trường phân loại.')
    const url = new URL(GEOSERVER_CONFIG.wfsUrl, window.location.origin)
    url.searchParams.set('service', 'WFS')
    url.searchParams.set('version', '2.0.0')
    url.searchParams.set('request', 'GetFeature')
    url.searchParams.set('typeNames', getLayerName(layer))
    url.searchParams.set('propertyName', state.field)
    url.searchParams.set('count', '1000')
    url.searchParams.set('outputFormat', 'application/json')
    // Đọc đủ các trang thuộc tính, tính cả bản ghi trống để thống kê tổng đúng.
    const values = []
    let startIndex = 0
    while (true) {
      url.searchParams.set('startIndex', String(startIndex))
      const response = await fetch(url, { cache: 'no-store' })
      if (!response.ok) throw new Error(`Không đọc được dữ liệu phân loại (HTTP ${response.status}).`)
      const collection = await response.json()
      if (!Array.isArray(collection.features)) throw new Error('Dữ liệu phân loại không hợp lệ.')
      const page = collection.features
      for (const feature of page) {
        const value = feature.properties?.[state.field]
        values.push(value)
      }
      startIndex += page.length
      const matched = Number(collection.numberMatched ?? collection.totalFeatures)
      if (!page.length) {
        if (Number.isFinite(matched) && startIndex < matched) throw new Error('WFS chưa trả đủ đối tượng để phân loại. Hãy thử lại.')
        break
      }
      if (Number.isFinite(matched) && startIndex >= matched) break
    }
    return createThematicClasses(values, state)
  }

  function showClassification(result) {
    renderPreview()
    classificationSummary.hidden = false
    classificationSummary.textContent = `${result.totalCount.toLocaleString('vi-VN')} đối tượng · ${result.classes.length.toLocaleString('vi-VN')} nhóm màu · ${result.missingCount.toLocaleString('vi-VN')} chưa có giá trị.`
    classificationList.hidden = false
    classificationList.replaceChildren()
    const colors = interpolatePalette(result.state.palette, result.classes.length)
    const items = result.classes.map((item, index) => ({ ...item, color: colors[index] }))
    if (result.missingCount) items.push({ label: 'Chưa có giá trị', count: result.missingCount, color: '#94a3b8' })
    let shown = 0
    function showMore() {
      classificationList.querySelector('button')?.remove()
      for (const item of items.slice(shown, shown + 100)) {
        const row = document.createElement('div')
        row.className = 'data-result-item'
        const swatch = document.createElement('span')
        swatch.textContent = '■ '
        swatch.style.color = item.color
        row.append(swatch, document.createTextNode(`${item.label} — ${item.count.toLocaleString('vi-VN')} đối tượng`))
        classificationList.append(row)
      }
      shown += 100
      if (shown < items.length) {
        const more = document.createElement('button')
        more.type = 'button'
        more.textContent = `Xem thêm (${shown}/${items.length} nhóm)`
        more.addEventListener('click', showMore)
        classificationList.append(more)
      }
    }
    showMore()
  }

  async function classify() {
    const layer = currentLayer()
    if (!layer || applying) return
    const state = readState()
    const version = dataVersion
    setApplying(true)
    clearClassification()
    setStatus('Đang đọc toàn bộ dữ liệu để phân loại…')
    try {
      const result = await thematicClasses(layer, state)
      if (currentLayer() !== layer) throw new Error('Lớp đã tắt hoặc lựa chọn đã thay đổi.')
      if (version !== dataVersion) throw new Error('Dữ liệu vừa thay đổi. Hãy bấm Phân loại lại.')
      classification = { ...result, state, layerName: getLayerName(layer) }
      showClassification(classification)
      setStatus('Đã phân loại toàn bộ dữ liệu. Kiểm tra nhóm màu rồi chọn Áp dụng hoặc Lưu.')
    } catch (error) {
      setStatus(error.message, true)
    } finally {
      setApplying(false)
    }
  }

  function setLayerStyle(layer, sld, state) {
    // Áp dụng SLD và độ trong suốt, đồng thời ghi nhớ cấu hình WMS ban đầu.
    const source = layer.getSource()
    if (!layer.get('ptnDefaultWmsParams')) layer.set('ptnDefaultWmsParams', { ...source.getParams() })
    if (layer.get('ptnDefaultOpacity') === undefined) layer.set('ptnDefaultOpacity', layer.getOpacity())
    // Chỉ định đúng UserStyle; tránh GeoServer âm thầm dùng style mặc định.
    // Bỏ tile cache khi trình bày động và buộc tải lại kể cả khi bấm áp dụng lại.
    source.updateParams({ SLD_BODY: sld, STYLES: CUSTOM_STYLE_NAME, TILED: false })
    source.refresh()
    if (state.opacity !== undefined) layer.setOpacity(state.opacity)
  }

  function setApplying(isApplying) {
    // Khóa lựa chọn và nút thao tác trong lúc đang áp dụng style.
    layerSelect.disabled = isApplying
    applying = isApplying
    controls.querySelectorAll('input, select').forEach((input) => { input.disabled = isApplying })
    actionButtons.forEach((button) => {
      // Khóa nút khi đang áp dụng hoặc chưa chọn lớp.
      button.disabled = isApplying || !currentLayer()
    })
  }

  async function apply(save = false) {
    // Kiểm tra SLD rồi áp dụng; chỉ ghi localStorage khi yêu cầu lưu.
    const layer = currentLayer()
    if (!layer || applying) return
    const state = readState()
    const definition = currentDefinition
    const version = dataVersion
    setApplying(true)
    setStatus(currentDefinition.thematic ? 'Đang đọc dữ liệu để phân loại…' : 'Đang áp dụng style…')
    try {
      let sld
      let classes = []
      let result = null
      if (definition.thematic) {
        const config = configs.get(layer.get('configId'))
        result = classification?.layerName === getLayerName(layer) && JSON.stringify(classification.state) === JSON.stringify(state)
          ? classification
          : { ...await thematicClasses(layer, state), state, layerName: getLayerName(layer) }
        classes = result.classes
        classification = result
        showClassification(result)
        sld = buildThematicVectorSld(layer, config.type, state, classes)
      } else if (definition.kind === 'vector') {
        sld = buildSimpleVectorSld(layer, definition.geometry, state)
      } else {
        sld = buildRasterSld(layer, state, COLOR_MAPPED_RASTER_TYPES.has(definition.rasterType))
      }
      await validateSld(layer, sld)
      if (currentLayer() !== layer) throw new Error('Lớp đã tắt hoặc lựa chọn đã thay đổi.')
      if (version !== dataVersion) throw new Error('Dữ liệu hoặc trạng thái lớp vừa thay đổi. Hãy thử lại.')
      const appliedState = { ...state, classes, ...(result && {
        classificationVersion: THEMATIC_VERSION, totalCount: result.totalCount, missingCount: result.missingCount,
      }) }
      setLayerStyle(layer, sld, appliedState)
      sessionStyles.set(getLayerName(layer), appliedState)
      if (save) {
        const styles = readSavedStyles()
        styles[getLayerName(layer)] = appliedState
        if (!writeSavedStyles(styles)) throw new Error('Đã áp dụng style nhưng trình duyệt không cho phép lưu cấu hình.')
      }
      setStatus(save ? 'Đã lưu và áp dụng style trên trình duyệt này.' : 'Đã áp dụng style cho phiên làm việc hiện tại.')
    } catch (error) {
      setStatus(error.message, true)
    } finally {
      setApplying(false)
    }
  }

  // 4. Khôi phục mặc định hoặc nạp lại cấu hình đã lưu trong trình duyệt.
  function restoreLayer(layer) {
    // Gỡ style tùy chỉnh và khôi phục tham số WMS ban đầu.
    const source = layer.getSource()
    sessionStyles.delete(getLayerName(layer))
    const defaults = layer.get('ptnDefaultWmsParams')
    if (defaults) source.setParams(defaults)
    else {
      const params = { ...source.getParams() }
      delete params.SLD_BODY
      source.setParams(params)
    }
    layer.setOpacity(layer.get('ptnDefaultOpacity') ?? 1)
    const styles = readSavedStyles()
    delete styles[getLayerName(layer)]
    writeSavedStyles(styles)
  }

  function reset() {
    // Đưa lớp và biểu mẫu trình bày về cấu hình mặc định.
    const layer = currentLayer()
    if (!layer) return
    restoreLayer(layer)
    renderControls()
    setStatus('Đã khôi phục style mặc định của GeoServer.')
  }

  async function applyStoredStyle(layer) {
    // Khôi phục cách trình bày của lớp từ cấu hình đã lưu trong trình duyệt.
    if (!getEnabledMapLayers(map).includes(layer) || sessionStyles.has(getLayerName(layer))) return
    const version = dataVersion
    const saved = readSavedStyles()[getLayerName(layer)]
    if (!saved) return
    const definition = SECTION_CONFIG[saved.section]
    if (!definition) return
    try {
      const config = configs.get(layer.get('configId'))
      let restored = saved
      if (definition.thematic) {
        // Tính lại cả cấu hình cũ từng bị cắt nhóm, đồng thời nhận dữ liệu mới.
        await loadVectorLayerMetadata(config)
        const result = await thematicClasses(layer, saved)
        restored = { ...saved, ...result, classificationVersion: THEMATIC_VERSION }
        delete restored.classCount
        if (JSON.stringify(readSavedStyles()[getLayerName(layer)]) !== JSON.stringify(saved)
          || sessionStyles.has(getLayerName(layer))) return
      }
      const sld = definition.thematic
        ? buildThematicVectorSld(layer, config?.type || 'Polygon', restored, restored.classes)
        : definition.kind === 'vector'
          ? buildSimpleVectorSld(layer, definition.geometry, saved)
          : buildRasterSld(layer, saved, COLOR_MAPPED_RASTER_TYPES.has(definition.rasterType))
      if (version !== dataVersion || !getEnabledMapLayers(map).includes(layer)) return
      setLayerStyle(layer, sld, restored)
      sessionStyles.set(getLayerName(layer), restored)
      if (definition.thematic) {
        const styles = readSavedStyles()
        styles[getLayerName(layer)] = restored
        writeSavedStyles(styles)
        if (currentSection === restored.section && layerSelect.value === getLayerName(layer) && !applying) {
          const state = readState()
          if (state.field === restored.field && state.method === restored.method && state.palette === restored.palette) fillControls(restored)
        }
      }
    } catch (error) {
      // Lỗi mạng không được xóa cấu hình người dùng đã lưu.
      if (layerSelect.value === getLayerName(layer) && currentDefinition?.thematic) setStatus(error.message, true)
    }
  }

  async function open(sectionName) {
    // Mở chức năng trình bày và cấu hình ký hiệu lớp và chuẩn bị trạng thái cần thiết.
    if (applying) return
    currentSection = sectionName
    currentDefinition = SECTION_CONFIG[sectionName]
    if (!currentDefinition) return
    title.textContent = currentDefinition.title
    panel.dataset.sectionAction = sectionName
    panel.classList.add('shown')
    layerSelect.replaceChildren()
    controls.replaceChildren()
    preview.replaceChildren()
    actionButtons.forEach((button) => { button.disabled = true })
    clearClassification()
    let metadataFailures = []
    if (currentDefinition.kind === 'vector') {
      setStatus('Đang đọc cấu trúc các lớp dữ liệu…')
      const enabledIds = new Set(getEnabledMapLayers(map).map((layer) => layer.get('configId')))
      const results = await Promise.allSettled(MAP_LAYER_CONFIGS.filter((config) => enabledIds.has(config.id)).map(loadVectorLayerMetadata))
      if (currentSection !== sectionName || !panel.classList.contains('shown')) return
      metadataFailures = results.filter((result) => result.status === 'rejected')
    }
    currentLayers = availableLayers(currentDefinition)
    layerSelect.replaceChildren(...currentLayers.map((layer) => new Option(layer.get('title') || getLayerName(layer), getLayerName(layer))))
    panel.classList.add('shown')
    renderControls()
    const activeState = sessionStyles.get(layerSelect.value) || readSavedStyles()[layerSelect.value]
    if (activeState?.section === sectionName) fillControls(activeState)
    if (metadataFailures.length) setStatus(`Không đọc được cấu trúc ${metadataFailures.length} lớp. Hãy mở lại công cụ để thử lại.`, true)
  }

  function close() {
    // Đóng chức năng trình bày và cấu hình ký hiệu lớp và dọn trạng thái tạm liên quan.
    panel.classList.remove('shown')
  }

  function forget(layerName) {
    // Gỡ cấu hình trình bày cũ khi raster bị xóa hoặc thay tệp.
    const layer = rasterGroup.getLayers().getArray().find((item) => item.get('rasterName') === layerName)
    if (layer) restoreLayer(layer)
    else {
      sessionStyles.delete(`${GEOSERVER_CONFIG.workspace}:${layerName}`)
      const styles = readSavedStyles()
      delete styles[`${GEOSERVER_CONFIG.workspace}:${layerName}`]
      writeSavedStyles(styles)
    }
  }

  layerSelect.addEventListener('change', () => {
    // Khi thay đổi giá trị: dựng biểu mẫu trình bày theo kiểu vector, raster hoặc chuyên đề.
    renderControls()
    const activeState = sessionStyles.get(layerSelect.value) || readSavedStyles()[layerSelect.value]
    if (activeState?.section === currentSection) fillControls(activeState)
  })
  window.addEventListener('ptn-visible-layers-changed', () => {
    if (!currentDefinition) return
    dataVersion += 1
    clearClassification()
    const previous = layerSelect.value
    currentLayers = availableLayers(currentDefinition)
    layerSelect.replaceChildren(...currentLayers.map((layer) => new Option(layer.get('title') || getLayerName(layer), getLayerName(layer))))
    if (currentLayers.some((layer) => getLayerName(layer) === previous)) layerSelect.value = previous
    renderControls()
    const state = sessionStyles.get(layerSelect.value) || readSavedStyles()[layerSelect.value]
    if (state?.section === currentSection) fillControls(state)
    setApplying(applying)
    if (previous && previous !== layerSelect.value) setStatus('Lớp đã tắt. Hãy chọn một lớp đang bật.', true)
    else if (!currentLayers.length) setStatus('Hãy bật một lớp phù hợp để trình bày.', true)
  })
  // Gắn một listener duy nhất; nội dung controls được render lại nhiều lần.
  controls.addEventListener('input', (event) => {
    // Khi nhập dữ liệu: vẽ ký hiệu hoặc dải màu xem trước từ thông số hiện tại.
    clearClassification()
    if (event.target.matches('[data-field]')) updateThematicMethod(true)
    renderPreview()
    setStatus('Có thay đổi chưa được áp dụng.')
  })
  classifyButton.addEventListener('click', classify)
  function refreshThematicStyles() {
    wmsCapabilitiesRequests.clear()
    dataVersion += 1
    const version = dataVersion
    clearClassification()
    sessionStyles.forEach(async (state, name) => {
      if (!SECTION_CONFIG[state.section]?.thematic) return
      const layer = thematicGroups.flatMap((group) => group.getLayers().getArray())
        .find((item) => getLayerName(item) === name)
      if (!layer) return
      if (!getEnabledMapLayers(map).includes(layer)) return
      try {
        const result = await thematicClasses(layer, state)
        // Không ghi đè khi người dùng đổi style hoặc dữ liệu lại thay đổi trong lúc tải.
        if (version !== dataVersion || sessionStyles.get(name) !== state) return
        const config = configs.get(layer.get('configId'))
        const updated = { ...state, ...result, classificationVersion: THEMATIC_VERSION }
        setLayerStyle(layer, buildThematicVectorSld(layer, config.type, updated, updated.classes), updated)
        sessionStyles.set(name, updated)
        const saved = readSavedStyles()
        if (saved[name]) {
          saved[name] = updated
          writeSavedStyles(saved)
        }
        if (layerSelect.value === name && panel.classList.contains('shown')) {
          fillControls(updated)
          setStatus('Đã cập nhật phân loại theo dữ liệu mới.')
        }
      } catch (error) {
        if (version === dataVersion) setStatus(`Không thể cập nhật phân loại: ${error.message}`, true)
      }
    })
    if (currentDefinition?.thematic && panel.classList.contains('shown')
      && SECTION_CONFIG[sessionStyles.get(layerSelect.value)?.section]?.thematic) {
      setStatus('Đang cập nhật phân loại theo dữ liệu mới…')
    }
  }
  window.addEventListener('ptn-data-changed', refreshThematicStyles)
  window.addEventListener('ptn-visible-layers-changed', () => {
    refreshThematicStyles()
    getEnabledMapLayers(map).forEach(applyStoredStyle)
  })
  panel.querySelector('[data-style-apply]').addEventListener('click', () => apply(false))
  panel.querySelector('[data-style-save]').addEventListener('click', () => apply(true))
  panel.querySelector('[data-style-reset]').addEventListener('click', reset)

  allVectorLayers().forEach(applyStoredStyle)
  rasterGroup.getLayers().forEach(applyStoredStyle)
  rasterGroup.getLayers().on('add', (event) => applyStoredStyle(event.element))

  return { open, close, forget, supports: (sectionName) => Boolean(SECTION_CONFIG[sectionName]) }
}
