// Nhóm thông tin bản đồ: tọa độ, tỷ lệ và thống kê các lớp.
import { toLonLat, getPointResolution } from 'ol/proj.js'
import { inView } from 'ol/layer/Layer.js'
import ScaleLine from 'ol/control/ScaleLine.js'

// Công thức chiếu phẳng đang dùng trong PTN; tọa độ đầu vào là WGS84.
export function toVn2000(longitude, latitude, zoneWidth) {
  // Chiếu kinh/vĩ độ sang tọa độ Bắc/Đông theo múi hiện tại, không chuyển datum.
  // Đây là phép chiếu phẳng đang dùng trong PTN, không áp dụng chuyển datum.
  // Đầu vào: kinh/vĩ độ theo độ. Đầu ra: X Bắc và Y Đông theo mét.
  const semiMajorAxis = 6378137
  const eccentricitySquared = 0.00669438
  const scaleFactor = zoneWidth === 3 ? 0.9999 : 0.9996
  const degreesToRadians = Math.PI / 180
  const falseEasting = 500000

  let centralMeridian
  if (zoneWidth === 3) {
    centralMeridian = Math.round(longitude / 3) * 3
  } else {
    const zoneNumber = Math.floor((longitude + 180) / 6) + 1
    centralMeridian = zoneNumber * 6 - 183
  }

  const longitudeRadians = longitude * degreesToRadians
  const latitudeRadians = latitude * degreesToRadians
  const meridianRadians = centralMeridian * degreesToRadians
  const sinLatitude = Math.sin(latitudeRadians)
  const cosLatitude = Math.cos(latitudeRadians)
  const tanLatitude = Math.tan(latitudeRadians)
  const secondEccentricitySquared = eccentricitySquared / (1 - eccentricitySquared)
  const primeVerticalRadius = semiMajorAxis / Math.sqrt(1 - eccentricitySquared * sinLatitude ** 2)
  const tangentSquared = tanLatitude ** 2
  const curvatureTerm = secondEccentricitySquared * cosLatitude ** 2
  const longitudeOffset = cosLatitude * (longitudeRadians - meridianRadians)

  // Khai triển cung kinh tuyến thành bốn thành phần để dễ đối chiếu công thức.
  const meridianTerm1 = (
    1 - eccentricitySquared / 4 - 3 * eccentricitySquared ** 2 / 64
    - 5 * eccentricitySquared ** 3 / 256
  ) * latitudeRadians
  const meridianTerm2 = (
    3 * eccentricitySquared / 8 + 3 * eccentricitySquared ** 2 / 32
    + 45 * eccentricitySquared ** 3 / 1024
  ) * Math.sin(2 * latitudeRadians)
  const meridianTerm3 = (
    15 * eccentricitySquared ** 2 / 256 + 45 * eccentricitySquared ** 3 / 1024
  ) * Math.sin(4 * latitudeRadians)
  const meridianTerm4 = 35 * eccentricitySquared ** 3 / 3072 * Math.sin(6 * latitudeRadians)
  const meridianArc = semiMajorAxis * (meridianTerm1 - meridianTerm2 + meridianTerm3 - meridianTerm4)

  const eastingTerm3 = (1 - tangentSquared + curvatureTerm) * longitudeOffset ** 3 / 6
  const eastingTerm5 = (
    5 - 18 * tangentSquared + tangentSquared ** 2 + 72 * curvatureTerm
    - 58 * secondEccentricitySquared
  ) * longitudeOffset ** 5 / 120
  const easting = scaleFactor * primeVerticalRadius * (
    longitudeOffset + eastingTerm3 + eastingTerm5
  ) + falseEasting

  const northingTerm2 = longitudeOffset ** 2 / 2
  const northingTerm4 = (
    5 - tangentSquared + 9 * curvatureTerm + 4 * curvatureTerm ** 2
  ) * longitudeOffset ** 4 / 24
  const northingTerm6 = (
    61 - 58 * tangentSquared + tangentSquared ** 2 + 600 * curvatureTerm
    - 330 * secondEccentricitySquared
  ) * longitudeOffset ** 6 / 720
  const northing = scaleFactor * (
    meridianArc + primeVerticalRadius * tanLatitude * (northingTerm2 + northingTerm4 + northingTerm6)
  )
  return { northing, easting }
}

// Cập nhật WGS84/VN2000 trên header khi rê chuột hoặc đổi múi chiếu.
export function createCoordinateReadout(map) {
  // Hiển thị tọa độ WGS84 và tọa độ phẳng khi chuột di chuyển.
  const latitudeValue = document.querySelector('#latitude-value') // Vĩ độ
  const longitudeValue = document.querySelector('#longitude-value') // Kinh độ
  const vn2000XValue = document.querySelector('#vn2000-x-value') // X VN2000
  const vn2000YValue = document.querySelector('#vn2000-y-value') // Y VN2000
  const projectionInputs = document.querySelectorAll('input[name="projection-zone"]') // Nút chọn múi
  let latestCoordinate = map.getView().getCenter() // Dùng tâm bản đồ trước khi rê chuột

  function getZoneWidth() {
    // Đọc múi chiếu đang chọn; mặc định dùng múi 6°.
    return Number(document.querySelector('input[name="projection-zone"]:checked')?.value || 6) // Lấy múi 3° hoặc 6°
  }

  function updateCoordinates(coordinate) {
    // Đổi tọa độ chuột và cập nhật các ô WGS84/VN2000 trên header.
    if (!coordinate) return
    const [longitude, latitude] = toLonLat(coordinate) // OpenLayers → WGS84
    const vn2000 = toVn2000(longitude, latitude, getZoneWidth()) // WGS84 → VN2000
    latitudeValue.textContent = latitude.toFixed(6) // Hiển thị vĩ độ
    longitudeValue.textContent = longitude.toFixed(6) // Hiển thị kinh độ
    vn2000XValue.textContent = vn2000.northing.toFixed(2) // Hiển thị X
    vn2000YValue.textContent = vn2000.easting.toFixed(2) // Hiển thị Y
  }

  map.on('pointermove', event => {
    // Khi di chuyển con trỏ: đổi tọa độ chuột và cập nhật các ô wgs84/vn2000 trên header.
    if (event.dragging) return
    latestCoordinate = event.coordinate // Lấy tọa độ chuột
    updateCoordinates(latestCoordinate) // Cập nhật tọa độ
  })

  projectionInputs.forEach(input => input.addEventListener('change', () => updateCoordinates(latestCoordinate))) // Đổi múi thì tính lại
  updateCoordinates(latestCoordinate)

}

// Đổi độ phân giải bản đồ sang mẫu số tỷ lệ đang hiển thị.
export function createScaleReadout(map) {
  // Hiển thị tỷ lệ bản đồ và cập nhật khi mức zoom thay đổi.
  const mapScaleValue = document.querySelector('#map-scale-value')
  map.addControl(new ScaleLine({
    target: 'header-scale-ruler', units: 'metric', minWidth: 80, maxWidth: 110,
  }))
  function updateScale() {
    // Quy đổi độ phân giải tại tâm bản đồ thành mẫu số tỷ lệ.
    const view = map.getView()
    const resolution = view.getResolution()
    if (!resolution) return
    const metersPerPixel = getPointResolution(view.getProjection(), resolution, view.getCenter(), 'm') // Tính mét/pixel
    const scale = metersPerPixel / 0.00028 // Tính mẫu số tỷ lệ
    mapScaleValue.textContent = Math.round(scale).toLocaleString('vi-VN') // Hiển thị 1:n
  }

  map.getView().on(['change:resolution', 'change:center'], updateScale) // Zoom thay đổi thì tính lại tỷ lệ
  updateScale() // Tính tỷ lệ khi vừa mở bản đồ
}

// Đếm tổng lớp và lớp đang bật; quan sát các collection OpenLayers.
export function createLayerStatistics(map) {
  // Theo dõi cây lớp và hiển thị tổng số lớp, số lớp vector/raster đang bật.
  const statistics = {
    total: document.querySelector('[data-stat-total]'),
    visible: document.querySelector('[data-stat-visible]'),
    vector: document.querySelector('[data-stat-vector]'),
    raster: document.querySelector('[data-stat-raster]'),
  }
  const observedLayers = new WeakSet()
  const observedCollections = new WeakSet()
  function updateStatistics() {
    // Đếm lớp dữ liệu và trạng thái hiển thị kế thừa từ nhóm cha.
    const dataLayers = []
    function collectLayer(layer, parentVisible = true) {
      // Duyệt cây nhóm để thu thập lớp dữ liệu và trạng thái đang hiển thị.
      const isVisible = parentVisible && inView(layer.getLayerState(), map.getView().getState())
      const children = layer.getLayers?.()
      if (children) {
        children.forEach((child) => collectLayer(child, isVisible))
      } else if (['vector', 'raster'].includes(layer.get('layerKind'))) {
        dataLayers.push({ layer, isVisible })
      }
    }
    map.getLayers().forEach((layer) => collectLayer(layer))
    const visibleLayers = dataLayers.filter(({ isVisible }) => isVisible)
    statistics.total.textContent = String(dataLayers.length)
    statistics.visible.textContent = String(visibleLayers.length)
    statistics.vector.textContent = String(visibleLayers.filter(({ layer }) => layer.get('layerKind') === 'vector').length)
    statistics.raster.textContent = String(visibleLayers.filter(({ layer }) => layer.get('layerKind') === 'raster').length)
  }

  function observeCollection(collection) {
    // Đăng ký theo dõi thêm/xóa phần tử một lần cho mỗi tập hợp lớp.
    if (observedCollections.has(collection)) return
    observedCollections.add(collection)
    collection.on(['add', 'remove'], () => {
      // Khi trạng thái lớp thay đổi: đăng ký theo dõi các nhóm và lớp hiện có trong bản đồ.
      observeMapLayers()
      updateStatistics()
    })
  }

  function observeMapLayers() {
    // Đăng ký theo dõi các nhóm và lớp hiện có trong bản đồ.
    observeCollection(map.getLayers())
    function observeLayer(layer) {
      // Theo dõi bật/tắt lớp và tiếp tục theo dõi các nhóm con.
      if (!observedLayers.has(layer)) {
        observedLayers.add(layer)
        layer.on(['change:visible', 'change:minResolution', 'change:maxResolution'], updateStatistics)
      }
      // Luôn duyệt nhóm đã theo dõi để đăng ký cả lớp được thêm sau khi tải API.
      const collection = layer.getLayers?.()
      if (collection) {
        observeCollection(collection)
        collection.forEach(observeLayer)
      }
    }
    map.getLayers().forEach(observeLayer)
  }

  observeMapLayers()
  map.getView().on('change:resolution', updateStatistics)
  updateStatistics()
}
