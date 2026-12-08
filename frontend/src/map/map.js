// Cấu hình và khởi tạo các lớp bản đồ.
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import { fromLonLat } from 'ol/proj.js'

import LayerGroup from 'ol/layer/Group.js'
import TileLayer from 'ol/layer/Tile.js'
import OSM from 'ol/source/OSM.js'
import TileWMS from 'ol/source/TileWMS.js'
import XYZ from 'ol/source/XYZ.js'
import TileState from 'ol/TileState.js'

// 1. Cấu hình dịch vụ và danh sách lớp: sửa tại đây khi đổi dữ liệu.
export const GEOSERVER_CONFIG = {
  workspace: 'ptn',
  wmsUrl: '/geoserver/ptn/wms',
  wfsUrl: '/geoserver/ptn/ows',
  backendUrl: '/api/features',
}

export const LAYER_GROUP_CONFIGS = [
  {
    id: 'DuLieuNen',
    title: 'Dữ liệu nền',
    kind: 'vector',
    fold: 'close',
  },
  {
    id: 'ThuyVan',
    title: 'Thủy văn',
    kind: 'vector',
    fold: 'close',
    visible: false,
  },
  {
    id: 'DanCu',
    title: 'Dân cư',
    kind: 'vector',
    fold: 'close',
    visible: false,
  },
  {
    id: 'GiaoThong',
    title: 'Giao thông',
    kind: 'vector',
    visible: false,
    fold: 'close',
  },
  {
    id: 'BienGioiDiaGioi',
    title: 'Địa giới hành chính',
    kind: 'vector',
    fold: 'close',
  },

  // Nhóm dữ liệu raster và bản đồ nền
  {
    id: 'raster',
    title: 'Dữ liệu Raster',
    kind: 'raster',
    fold: 'close',
  },
  {
    id: 'base',
    title: 'Bản đồ nền địa lý',
    kind: 'base',
    fold: 'close',
  },
]

export const BASE_LAYER_CONFIGS = [
  {
    id: 'osm',
    title: 'OpenStreetMap',
    sourceType: 'OSM',
    visible: false,
  },
  {
    id: 'topo',
    title: 'Counter Map',
    sourceType: 'XYZ',
    visible: false,
    url: 'https://{a-c}.tile.opentopomap.org/{z}/{x}/{y}.png',
  },
  {
    id: 'satellite',
    title: 'Google Satellite',
    sourceType: 'XYZ',
    visible: true,
    hideWhenPrinting: true,
    url: 'http://mt0.google.com/vt/lyrs=s&hl=en&x={x}&y={y}&z={z}',
  },
]

export const RASTER_PRESENTATION_TYPES = [
  {
    id: 'satellite',
    title: 'Ảnh vệ tinh',
  },
  {
    id: 'aerial',
    title: 'Ảnh hàng không',
  },
  {
    id: 'dem',
    title: 'Dữ liệu DEM',
  },
  {
    id: 'thematic',
    title: 'Raster chuyên đề',
  },
]

export const MAP_LAYER_CONFIGS = [
  {
    id: 'nenbien', title: 'Nền biển',
    group: 'DuLieuNen', type: 'Polygon', visible: true,
    fields: [
      { id: 'dosau', label: 'Độ sâu' },
    ],
  },
  {
    id: 'nuocngoai', title: 'Nước ngoài',
    group: 'DuLieuNen', type: 'Polygon', visible: true,
    fields: [
      { id: 'ten', label: 'Tên nước' },
    ],
  },
  {
    id: 'vn_tinh', title: 'Địa giới tỉnh',
    group: 'BienGioiDiaGioi', type: 'Polygon', visible: true,
    fields: [
      { id: 'ma_tinh', label: 'Mã tỉnh' },
      { id: 'ten_tinh', label: 'Tên tỉnh' },
      { id: 'sap_nhap', label: 'Sáp nhập' },
      { id: 'quy_mo', label: 'Quy mô' },
      { id: 'tru_so', label: 'Trụ sở' },
      { id: 'loai', label: 'Loại' },
      { id: 'dan_so', label: 'Dân số' },
      { id: 'dtich_km2', label: 'Diện tích (km²)' },
    ],
  },
  {
    id: 'vn_xa', title: 'Địa giới xã',
    group: 'BienGioiDiaGioi', type: 'Polygon', visible: false,
    fields: [
      { id: 'ma_xa', label: 'Mã xã' },
      { id: 'ten_xa', label: 'Tên xã' },
      { id: 'ma_tinh', label: 'Mã tỉnh' },
      { id: 'ten_tinh', label: 'Tên tỉnh' },
      { id: 'sap_nhap', label: 'Sáp nhập' },
      { id: 'tru_so', label: 'Trụ sở' },
      { id: 'loai', label: 'Loại' },
    ],
  },
  {
    id: 'dao', title: 'Đảo',
    group: 'BienGioiDiaGioi', type: 'LineString', visible: false,
    fields: [
      { id: 'ma_tinh', label: 'Mã tỉnh' },
      { id: 'ten_tinh', label: 'Tên tỉnh' },
      { id: 'ghtg', label: 'GHTG' },
    ],
  },
  {
    id: 'tthc', title: 'Trung tâm hành chính',
    group: 'DanCu', type: 'Point', visible: true,
    fields: [
      { id: 'tentinh', label: 'Tên tỉnh' },
      { id: 'tinhly', label: 'Tỉnh lỵ' },
      { id: 'nguontd', label: 'Nguồn tọa độ' },
      { id: 'loaidiem', label: 'Loại điểm' },
      { id: 'kinhdo', label: 'Kinh độ' },
      { id: 'vido', label: 'Vĩ độ' },
    ],
  },
  {
    id: 'qlo', title: 'Quốc lộ',
    group: 'GiaoThong', type: 'LineString', visible: true,
    fields: [
      { id: 'td', label: 'Tuyến đường' },
      { id: 'bientap', label: 'Biên tập' },
    ],
  },
  {
    id: 'tinhlo', title: 'Tỉnh lộ',
    group: 'GiaoThong', type: 'LineString', visible: true,
    fields: [
      { id: 'tenduong', label: 'Tên đường' },
      { id: 'loaiduong', label: 'Loại đường' },
      { id: 'tdg', label: 'Tên địa giới' },
    ],
  },
  {
    id: 'duongsat', title: 'Đường sắt',
    group: 'GiaoThong', type: 'LineString', visible: true,
    fields: [
      { id: 'name', label: 'Tên đường sắt' },
      { id: 'fclass', label: 'Phân loại' },
      { id: 'osm_id', label: 'Mã OSM' },
      { id: 'bridge', label: 'Cầu' },
      { id: 'tunnel', label: 'Hầm' },
    ],
  },
  {
    id: 'song1net', title: 'Sông một nét',
    group: 'ThuyVan', type: 'LineString', visible: true,
    fields: [
      { id: 'name', label: 'Tên sông' },
      { id: 'fclass', label: 'Phân loại' },
      { id: 'code', label: 'Mã loại' },
      { id: 'width', label: 'Chiều rộng' },
      { id: 'osm_id', label: 'Mã OSM' },
    ],
  },
  {
    id: 'song2net', title: 'Sông hai nét',
    group: 'ThuyVan', type: 'Polygon', visible: true,
    fields: [
      { id: 'name', label: 'Tên mặt nước' },
      { id: 'fclass', label: 'Phân loại' },
      { id: 'code', label: 'Mã loại' },
      { id: 'osm_id', label: 'Mã OSM' },
    ],
  },
  {
    id: 'duongbobien', title: 'Đường bờ biển',
    group: 'ThuyVan', type: 'LineString', visible: true,
    fields: [
      { id: 'left_fid', label: 'Mã vùng trái' },
      { id: 'right_fid', label: 'Mã vùng phải' },
    ],
  },
]

// Raster lớn (trên 1 GB) hoặc raster có sẵn: publish thủ công trên GeoServer,
// sau đó khai báo tên WMS tại đây để OpenLayers hiển thị.
export const RASTER_LAYER_CONFIGS = [
  {
    id: 'vn25k',
    name: 'fast_alpha',
    store_name: 'anh25k',
    title: 'Dữ liệu nền VN25K',
    presentation_type: 'satellite',
    visible: false,
  },
  {
    id: 'dem_vietnam',
    name: 'SRTM_30_VN_UTM',
    store_name: 'demvn',
    title: 'DEM Việt Nam (SRTM 30 m)',
    presentation_type: 'dem',
    value_min: 2,
    value_max: 2993,
    visible: false,
  },
]

function tagLayer(layer, configId, kind) {
  // Gắn mã cấu hình và loại dữ liệu vào lớp OpenLayers.
  layer.set('configId', configId)
  layer.set('layerKind', kind)
  return layer
}

export function getEnabledMapLayers(map) {
  // Lớp chỉ tham gia công cụ khi chính nó và toàn bộ nhóm cha đều bật.
  const enabled = []
  function collect(layer, parentEnabled) {
    if (!parentEnabled || !layer.getVisible()) return
    if (layer.getLayers) layer.getLayers().forEach((child) => collect(child, true))
    else if (['vector', 'raster'].includes(layer.get('layerKind'))) enabled.push(layer)
  }
  collect(map.getLayerGroup(), true)
  return enabled
}

function createBaseLayer(config) {
  // Tạo lớp bản đồ nền theo nguồn OSM hoặc XYZ đã cấu hình.
  const source = config.sourceType === 'OSM' ? new OSM() : new XYZ({ url: config.url })
  const layer = new TileLayer({ title: config.title, visible: config.visible, source })
  if (config.hideWhenPrinting) layer.set('hideWhenPrinting', true)
  return tagLayer(layer, config.id, 'base')
}

// Các công cụ dùng chung metadata WFS, không cần khai báo quyền cho từng lớp.
const vectorMetadataRequests = new globalThis.Map()

export async function loadVectorLayerMetadata(config) {
  if (!vectorMetadataRequests.has(config.id)) {
    const request = (async () => {
      const url = new URL(GEOSERVER_CONFIG.wfsUrl, window.location.origin)
      url.search = new URLSearchParams({
        service: 'WFS', version: '1.0.0', request: 'DescribeFeatureType',
        typeName: `${GEOSERVER_CONFIG.workspace}:${config.id}`, outputFormat: 'application/json',
      })
      const response = await fetch(url, { cache: 'no-store' })
      if (!response.ok) throw new Error(`${config.title}: HTTP ${response.status}`)
      const schema = await response.json()
      const properties = schema.featureTypes?.[0]?.properties
      if (!properties?.length) throw new Error(`Không đọc được cấu trúc lớp “${config.title}”.`)
      const geometry = properties.find((field) => field.type?.startsWith('gml:'))
      const geometryType = (geometry?.localType || geometry?.type?.split(':').pop() || '')
        .replace(/PropertyType$/, '')
      const drawTypes = {
        Point: 'Point', MultiPoint: 'Point',
        LineString: 'LineString', MultiLineString: 'LineString', MultiCurve: 'LineString',
        Polygon: 'Polygon', MultiPolygon: 'Polygon', MultiSurface: 'Polygon',
      }
      const labels = new globalThis.Map((config.fields || []).map((field) => [field.id, field.label]))
      const fields = properties.filter((field) => !field.type?.startsWith('gml:'))
        .map((field) => ({
          id: field.name, label: labels.get(field.name) || field.name,
          type: field.localType || field.type?.split(':').at(-1),
        }))
      Object.assign(config, { type: drawTypes[geometryType] || config.type, fields })
      return config
    })()
    vectorMetadataRequests.set(config.id, request)
    request.catch(() => vectorMetadataRequests.delete(config.id))
  }
  return vectorMetadataRequests.get(config.id)
}

// Mỗi công cụ tự chọn giới hạn. Bỏ qua maxFeatures nếu công cụ không đặt giới hạn.
export function createWfsFeatureUrl(layerId, maxFeatures) {
  const url = new URL(GEOSERVER_CONFIG.wfsUrl, window.location.origin)
  url.search = new URLSearchParams({
    service: 'WFS', version: '1.0.0', request: 'GetFeature',
    typeName: `${GEOSERVER_CONFIG.workspace}:${layerId}`,
    outputFormat: 'application/json',
  })
  if (maxFeatures !== undefined) {
    url.searchParams.set('maxFeatures', String(maxFeatures))
  }
  return url
}

export async function loadVectorFeatures(config, hits) {
  // WMS chỉ xác định mã tại điểm nhấp; hình học và thuộc tính đọc lại từ WFS.
  if (!hits.length) return { type: 'FeatureCollection', features: [] }
  const featureIds = hits.map((feature) => feature.id)
  if (featureIds.some((id) => typeof id !== 'string' || !id)) {
    throw new Error('GeoServer chưa cung cấp mã định danh để đọc đối tượng qua WFS.')
  }
  const url = createWfsFeatureUrl(config.id, featureIds.length)
  url.searchParams.set('featureID', featureIds.join(','))
  url.searchParams.set('srsName', 'EPSG:4326')
  const response = await fetch(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`WFS ${config.title}: HTTP ${response.status}`)
  const collection = await response.json()
  if (!Array.isArray(collection.features)) throw new Error('WFS không trả về danh sách đối tượng hợp lệ.')
  return collection
}

export function fetchWms(url) {
  // SLD có thể dài hàng chục KB: gửi qua body thay vì URL để tránh 414/431.
  const requestUrl = new URL(url, window.location.origin)
  const hasSld = [...requestUrl.searchParams.keys()].some((key) => key.toUpperCase() === 'SLD_BODY')
  if (!hasSld) return fetch(requestUrl, { cache: 'no-store' })
  const body = new URLSearchParams(requestUrl.searchParams)
  if (body.toString().length > 150000) {
    const params = Object.fromEntries([...body].map(([key, value]) => [key.toUpperCase(), value]))
    if (params.REQUEST?.toUpperCase() === 'GETFEATUREINFO') {
      // Tra cứu thuộc tính không cần gửi lại hàng nghìn quy tắc màu.
      for (const key of [...requestUrl.searchParams.keys()]) {
        if (['SLD_BODY', 'STYLES'].includes(key.toUpperCase())) requestUrl.searchParams.delete(key)
      }
      return fetch(requestUrl, { cache: 'no-store' })
    }
    if (params.REQUEST?.toUpperCase() === 'GETMAP') {
      // POST dạng form vẫn bị giới hạn dung lượng; XML GetMap mang SLD trực tiếp.
      const escape = (value) => String(value).replace(/[<>&"']/g, (character) => ({
        '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;',
      })[character])
      const crs = params.SRS || params.CRS
      let bounds = (params.BBOX || '').split(',').map(Number)
      if (!crs || bounds.length !== 4 || !bounds.every(Number.isFinite)) throw new Error('Thiếu phạm vi hoặc hệ tọa độ WMS.')
      if (params.VERSION === '1.3.0' && crs.toUpperCase() === 'EPSG:4326') {
        bounds = [bounds[1], bounds[0], bounds[3], bounds[2]]
      }
      const code = crs.toUpperCase() === 'CRS:84' ? '4326' : crs.match(/^EPSG:(\d+)$/i)?.[1]
      if (!code) throw new Error(`Không hỗ trợ hệ tọa độ WMS ${crs} khi trình bày dữ liệu lớn.`)
      const sld = params.SLD_BODY.replace(/^\s*<\?xml[^>]*\?>\s*/, '')
      const xml = `<wms:GetMap xmlns:wms="http://www.opengis.net/ows" xmlns:gml="http://www.opengis.net/gml" service="WMS" version="1.1.1">${sld}
<BoundingBox srsName="http://www.opengis.net/gml/srs/epsg.xml#${code}"><gml:coord><gml:X>${bounds[0]}</gml:X><gml:Y>${bounds[1]}</gml:Y></gml:coord><gml:coord><gml:X>${bounds[2]}</gml:X><gml:Y>${bounds[3]}</gml:Y></gml:coord></BoundingBox>
<Output><Format>${escape(params.FORMAT || 'image/png')}</Format><Size><Width>${escape(params.WIDTH)}</Width><Height>${escape(params.HEIGHT)}</Height></Size><Transparent>${escape(params.TRANSPARENT || 'true')}</Transparent></Output></wms:GetMap>`
      const standard = new Set(['SERVICE', 'VERSION', 'REQUEST', 'LAYERS', 'STYLES', 'SLD_BODY', 'BBOX', 'SRS', 'CRS', 'FORMAT', 'WIDTH', 'HEIGHT', 'TRANSPARENT', 'TILED'])
      requestUrl.search = new URLSearchParams([...body].filter(([key]) => !standard.has(key.toUpperCase()))).toString()
      return fetch(requestUrl, { method: 'POST', headers: { 'Content-Type': 'text/xml' }, body: xml })
    }
  }
  requestUrl.search = ''
  return fetch(requestUrl, { method: 'POST', body })
}

export async function loadWmsTile(tile, src) {
  const image = tile.getImage()
  if (!new URL(src, window.location.origin).searchParams.has('SLD_BODY')) {
    image.src = src
    return
  }
  try {
    const response = await fetchWms(src)
    if (!response.ok || !response.headers.get('content-type')?.startsWith('image/')) {
      throw new Error(`Không tải được ảnh WMS (HTTP ${response.status}).`)
    }
    const objectUrl = URL.createObjectURL(await response.blob())
    const release = () => {
      URL.revokeObjectURL(objectUrl)
      image.removeEventListener('load', release)
      image.removeEventListener('error', release)
    }
    image.addEventListener('load', release, { once: true })
    image.addEventListener('error', release, { once: true })
    image.src = objectUrl
  } catch {
    tile.setState(TileState.ERROR)
  }
}

function createWmsLayer(config) {
  // Tạo lớp WMS vector từ workspace và tên lớp GeoServer.
  return tagLayer(new TileLayer({
    title: config.title, // Tên hiển thị layer
    visible: config.visible, // Bật/tắt mặc định
    source: new TileWMS({
      tileLoadFunction: loadWmsTile,
      url: GEOSERVER_CONFIG.wmsUrl, // Địa chỉ WMS GeoServer
      params: {
        LAYERS: `${GEOSERVER_CONFIG.workspace}:${config.id}`, // Tên layer trên GeoServer
        STYLES: `${GEOSERVER_CONFIG.workspace}:bdcd_${config.id}`, // Style riêng của bộ DL_BDCD
        TILED: false, // Lấy ảnh WMS mới, tránh tile GeoWebCache cũ sau CRUD.
      },
      serverType: 'geoserver', // Server là GeoServer
      transition: 0, // Không hiệu ứng chuyển tile
    }),
  }), config.id, 'vector') // Gắn ID và loại vector
}

export function createPublishedRasterLayer(raster) {
  // Tạo lớp WMS raster và gắn metadata để các công cụ dùng chung.
  const layer = new TileLayer({
    title: raster.title,
    visible: Boolean(raster.visible),
    source: new TileWMS({
      tileLoadFunction: loadWmsTile,
      url: GEOSERVER_CONFIG.wmsUrl, // URL GeoServer WMS
      params: {
        LAYERS: `${GEOSERVER_CONFIG.workspace}:${raster.name}`,
        TILED: false
      },
      serverType: 'geoserver',
      transition: 0,
    }),
  })
  layer.set('rasterName', raster.name)
  layer.set('rasterMetadata', raster)
  return tagLayer(layer, `raster-${raster.name}`, 'raster')
}
// Tạo LayerGroup từ các khai báo phía trên. Khi có GeoServer, chỉ cần thay
// source của từng lớp tại đây; mã giao diện và catalog không cần sửa.
export function createMapLayers() {
  // Tạo các nhóm lớp theo danh sách cấu hình và thứ tự hiển thị.
  const baseLayers = Object.fromEntries(BASE_LAYER_CONFIGS.map(config => [config.id, createBaseLayer(config)])) // Tạo các lớp bản đồ nền
  const vectorLayers = Object.fromEntries(MAP_LAYER_CONFIGS.map(config => [config.id, createWmsLayer(config)])) // Tạo các lớp vector
  const configuredRasterLayers = RASTER_LAYER_CONFIGS.map(createPublishedRasterLayer)

  function getGroupLayers(group) {
    // Lấy các lớp nền, raster hoặc vector thuộc nhóm đang dựng.
    if (group.kind === 'base') return BASE_LAYER_CONFIGS.map(config => baseLayers[config.id]) // Lấy các lớp nền
    if (group.kind === 'raster') return configuredRasterLayers
    return MAP_LAYER_CONFIGS.filter(config => config.group === group.id).map(config => vectorLayers[config.id]) // Lấy vector thuộc nhóm
  }

  const groups = LAYER_GROUP_CONFIGS.map(config => {
    // Tạo nhóm lớp và gắn metadata cho mục lục.
    const group = new LayerGroup({
      title: config.title,
      visible: config.visible ?? true,
      layers: getGroupLayers(config).reverse(),
    })
    group.set('tocGroupId', config.id) // ID nhóm
    group.set('layerGroupKind', config.kind) // Loại nhóm
    group.set('tocCollapsed', config.fold === 'close') // Trạng thái đóng/mở
    return group
  })

  return {
    mapLayers: [...groups].reverse(), // Toàn bộ nhóm đưa lên bản đồ
    baseGroup: groups.find(group => group.get('layerGroupKind') === 'base'), // Nhóm bản đồ nền
    thematicGroups: groups.filter(group => group.get('layerGroupKind') === 'vector'), // Các nhóm vector
    rasterGroup: groups.find(group => group.get('layerGroupKind') === 'raster'), // Nhóm raster
  }
}

// 2. Khởi tạo bản đồ: tâm, zoom và các nhóm lớp ban đầu.
const vietnamCenter = fromLonLat([106.2, 16.2]) // Tâm gần giữa Việt Nam
const defaultZoom = 7 // Mức zoom khi mở bản đồ

export function createMap() {
  try {
    const revision = 'ptn-vector-bdcd-12-v2'
    if (!localStorage.getItem(revision)) {
      const vectorNames = new Set([...MAP_LAYER_CONFIGS.map(layer => layer.id), 'khung25k', 'ranhgioi'])
      const stylesKey = 'ptn-layer-presentation-v1'
      const styles = JSON.parse(localStorage.getItem(stylesKey) || '{}')
      for (const key of Object.keys(styles)) {
        if (vectorNames.has(key.split(':').at(-1))) delete styles[key]
      }
      localStorage.setItem(stylesKey, JSON.stringify(styles))
      const catalogKey = 'ptn_layer_catalog_v4'
      const catalog = JSON.parse(localStorage.getItem(catalogKey) || '{}')
      for (const [group, ids] of Object.entries(catalog.groups || {})) {
        catalog.groups[group] = ids.filter(id => !vectorNames.has(id))
      }
      for (const name of vectorNames) delete catalog.visibility?.layers?.[name]
      for (const group of LAYER_GROUP_CONFIGS.filter(group => group.kind === 'vector')) {
        delete catalog.visibility?.groups?.[group.id]
      }
      localStorage.setItem(catalogKey, JSON.stringify(catalog))
      const configurationKey = 'ptn_configuration_v2'
      const configuration = JSON.parse(localStorage.getItem(configurationKey) || '{}')
      for (const name of vectorNames) delete configuration.layers?.[`vector:${name}`]
      localStorage.setItem(configurationKey, JSON.stringify(configuration))
      localStorage.setItem(revision, '1')
    }
  } catch { /* Trình duyệt chặn lưu trữ vẫn dùng style mặc định. */ }

  try {
    const revision = 'ptn-vector-old-style-v1'
    if (!localStorage.getItem(revision)) {
      const key = 'ptn-layer-presentation-v1'
      const saved = JSON.parse(localStorage.getItem(key) || '{}')
      for (const layer of MAP_LAYER_CONFIGS) delete saved[`${GEOSERVER_CONFIG.workspace}:${layer.id}`]
      localStorage.setItem(key, JSON.stringify(saved))
      localStorage.setItem(revision, '1')
    }
  } catch { /* Không lưu trữ được vẫn hiển thị style mặc định. */ }

  // Khởi tạo bản đồ OpenLayers, khung nhìn và các nhóm lớp PTN.
  const catalogLayers = createMapLayers()
  const map = new Map({
    target: 'map',
    controls: [],
    layers: catalogLayers.mapLayers,
    view: new View({
      center: vietnamCenter,
      zoom: defaultZoom,
      minZoom: 1,
      maxZoom: 30,
    }),
  })
  let dataRevision = Date.now()
  let enabledLayers = getEnabledMapLayers(map)
  map.getLayerGroup().on('change', () => {
    const next = getEnabledMapLayers(map)
    if (next.length === enabledLayers.length && next.every((layer, index) => layer === enabledLayers[index])) return
    enabledLayers = next
    window.dispatchEvent(new Event('ptn-visible-layers-changed'))
  })
  window.addEventListener('ptn-data-changed', () => {
    // Đồng bộ mọi lớp GIS, kể cả lớp đang tắt để lần bật sau lấy dữ liệu mới.
    vectorMetadataRequests.clear()
    dataRevision = Math.max(Date.now(), dataRevision + 1)
    function refresh(layer) {
      if (layer.getLayers) return layer.getLayers().forEach(refresh)
      const source = layer.getSource?.()
      if (!source?.getParams || !['vector', 'raster'].includes(layer.get('layerKind'))) return
      source.updateParams({ TILED: false, _reload: dataRevision })
      source.refresh()
    }
    map.getLayers().forEach(refresh)
  })
  return { map, catalogLayers, vietnamCenter, defaultZoom }
}
