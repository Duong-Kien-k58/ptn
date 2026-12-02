// Nhóm 1: xem bảng vector và metadata/pixel raster.
import GeoJSON from 'ol/format/GeoJSON.js'
import { formatDemPixel } from '../mapConfiguration/systemSettings.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { transform, transformExtent } from 'ol/proj.js'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style.js'
import {
  GEOSERVER_CONFIG,
  MAP_LAYER_CONFIGS,
  RASTER_LAYER_CONFIGS,
  RASTER_PRESENTATION_TYPES,
  fetchWms,
  getEnabledMapLayers,
} from '../../map/map.js'
import { requestJson } from '../apiClient.js'
import { createToolPanel } from '../panelUtils.js'

const TABLE_FEATURE_LIMIT = 1000
const RASTER_API_URL = `${GEOSERVER_CONFIG.backendUrl.replace(/\/features$/, '')}/rasters`
const RASTER_TYPE_LABELS = Object.fromEntries(RASTER_PRESENTATION_TYPES.map((item) => [item.id, item.title]))

// Giới hạn 1.000 đối tượng để bảng thuộc tính vẫn phản hồi tốt trên trình duyệt.
function createWfsUrl(layer) {
  // Dựng URL GetFeature để lấy đối tượng của lớp qua WFS.
  const url = new URL(GEOSERVER_CONFIG.wfsUrl, window.location.origin)
  url.search = new URLSearchParams({
    service: 'WFS',
    version: '1.0.0',
    request: 'GetFeature',
    typeName: `${GEOSERVER_CONFIG.workspace}:${layer.id}`,
    outputFormat: 'application/json',
    maxFeatures: String(TABLE_FEATURE_LIMIT),
  })
  return url
}

function createHighlightStyle() {
  // Tạo ký hiệu tô sáng đối tượng khi xem từ bảng dữ liệu.
  return new Style({
    fill: new Fill({ color: 'rgba(0, 0, 0, 0)' }),
    stroke: new Stroke({ color: '#ef4444', width: 3 }),
    image: new CircleStyle({
      radius: 7,
      fill: new Fill({ color: '#ffdd00' }),
      stroke: new Stroke({ color: '#ef4444', width: 2 }),
    }),
  })
}

export function createDataTableTool({ map, crudManager, rasterGroup }) {
  // Quản lý bảng thuộc tính vector và trang thông tin/pixel raster.
  const panel = createToolPanel({
    id: 'data-table-panel',
    title: 'Xem dữ liệu',
    content: `
      <div class="data-type-tabs" role="group" aria-label="Loại dữ liệu">
        <button type="button" class="active" data-table-type="vector">Vector</button>
        <button type="button" data-table-type="raster">Raster</button>
      </div>
      <div data-vector-view>
      <label>
        Lớp dữ liệu
        <select data-table-layer></select>
      </label>
      <div class="table-toolbar">
        <input data-table-filter placeholder="Lọc nhanh thuộc tính...">
        <button type="button" data-table-load>Tải dữ liệu</button>
        <button type="button" data-table-add>+ Thêm</button>
      </div>
      <p class="tool-hint" data-table-status>
        Chọn lớp rồi tải bảng thuộc tính.
      </p>
      <div class="data-table-wrap" data-table-wrap></div>
      </div>
      <div data-raster-view hidden>
        <label>Lớp raster<select data-raster-layer></select></label>
        <div class="table-toolbar"><button type="button" data-raster-zoom>Zoom tới raster</button></div>
        <p class="tool-hint" data-raster-status>Chọn raster để xem thông tin. Bấm một điểm trên bản đồ để xem giá trị pixel.</p>
        <div class="raster-details" data-raster-details></div>
        <div class="raster-pixel" data-raster-pixel>Chưa chọn điểm trên raster.</div>
      </div>
    `,
  })
  const typeButtons = [...panel.querySelectorAll('[data-table-type]')]
  const vectorView = panel.querySelector('[data-vector-view]')
  const rasterView = panel.querySelector('[data-raster-view]')
  const layerSelect = panel.querySelector('[data-table-layer]')
  const filterInput = panel.querySelector('[data-table-filter]')
  const status = panel.querySelector('[data-table-status]')
  const tableWrap = panel.querySelector('[data-table-wrap]')
  const rasterSelect = panel.querySelector('[data-raster-layer]')
  const rasterStatus = panel.querySelector('[data-raster-status]')
  const rasterDetails = panel.querySelector('[data-raster-details]')
  const rasterPixel = panel.querySelector('[data-raster-pixel]')
  const geoJsonFormat = new GeoJSON()

  let loadedFeatures = []
  let tableVersion = 0
  let rasterVersion = 0
  let pixelVersion = 0
  let lastRasterPoint = null
  let highlightLayer = null
  let rasters = []
  let dataType = 'vector'

  function syncLayerOptions() {
    const selected = layerSelect.value
    const enabled = getEnabledMapLayers(map)
    const configs = MAP_LAYER_CONFIGS.filter((config) => enabled.some((layer) => layer.get('configId') === config.id))
    layerSelect.replaceChildren(...configs.map((config) => new Option(config.title, config.id)))
    if (configs.some((config) => config.id === selected)) layerSelect.value = selected
    layerSelect.disabled = !configs.length
    panel.querySelector('[data-table-add]').disabled = !configs.length
    panel.querySelector('[data-table-load]').disabled = !configs.length
    const rasterName = rasterSelect.value
    const availableRasters = rasters.filter((raster) => getRasterLayer(raster.name))
    rasterSelect.replaceChildren(...availableRasters.map((raster) => new Option(raster.title || raster.name, raster.name)))
    if (availableRasters.some((raster) => raster.name === rasterName)) rasterSelect.value = rasterName
    rasterSelect.disabled = !availableRasters.length
    panel.querySelector('[data-raster-zoom]').disabled = !availableRasters.length
  }
  syncLayerOptions()

  function getCurrentLayer() {
    // Lấy cấu hình lớp đang được chọn trong biểu mẫu.
    return MAP_LAYER_CONFIGS.find((config) => config.id === layerSelect.value
      && getEnabledMapLayers(map).some((layer) => layer.get('configId') === config.id))
  }

  function getCurrentRaster() {
    // Lấy metadata của raster đang được chọn.
    return rasters.find((raster) => raster.name === rasterSelect.value && getRasterLayer(raster.name))
  }

  function getRasterLayer(name) {
    // Tìm lớp OpenLayers theo tên raster.
    return getEnabledMapLayers(map).find((layer) => layer.get('rasterName') === name)
  }

  function setRasterStatus(message) {
    // Cập nhật thông báo trong vùng dữ liệu raster.
    rasterStatus.textContent = message
  }

  function formatValue(value) {
    // Chuyển giá trị thuộc tính sang văn bản và biểu thị trường thiếu dữ liệu.
    if (value === null || value === undefined || value === '') return 'Chưa có dữ liệu'
    if (Array.isArray(value)) return value.join(', ')
    return String(value)
  }

  function formatBytes(bytes) {
    // Đổi dung lượng byte thành B, KB, MB hoặc GB để hiển thị.
    if (!Number.isFinite(bytes)) return null
    const units = ['B', 'KB', 'MB', 'GB']
    const index = bytes ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0
    return `${(bytes / 1024 ** index).toFixed(index ? 2 : 0)} ${units[index]}`
  }

  function getRasterMetrics(raster) {
    // Tính độ phân giải và thông tin kích thước từ phạm vi raster.
    if (!raster.bbox || raster.bbox.length !== 4 || !raster.width || !raster.height) return {}
    const [minX, minY, maxX, maxY] = raster.bbox.map(Number)
    const resolutionX = Math.abs(maxX - minX) / raster.width
    const resolutionY = Math.abs(maxY - minY) / raster.height
    const isGeographic = /EPSG:(4326|4258|4269)/i.test(raster.crs || '')
    const formatResolution = (value) => value.toFixed(2)
    const latitude = (minY + maxY) / 2 * Math.PI / 180
    const resolutionMetersX = resolutionX * 111320 * Math.cos(latitude)
    const resolutionMetersY = resolutionY * 110574
    const result = {
      resolution: isGeographic
        ? `${formatResolution(resolutionMetersX)} × ${formatResolution(resolutionMetersY)} m/pixel`
        : `${formatResolution(resolutionX)} × ${formatResolution(resolutionY)} m/pixel`,
      coverageArea: isGeographic
        ? `~${(Math.abs((maxX - minX) * 111320 * Math.cos(latitude) * (maxY - minY) * 110574) / 1e6).toFixed(2)} km²`
        : `${(Math.abs((maxX - minX) * (maxY - minY)) / 1e6).toFixed(2)} km²`,
    }
    try {
      const extent = transformExtent(raster.bbox, raster.crs, 'EPSG:4326')
      result.wgs84Extent = `${extent[0].toFixed(5)}, ${extent[1].toFixed(5)} → ${extent[2].toFixed(5)}, ${extent[3].toFixed(5)}`
    } catch {
      result.wgs84Extent = null
    }
    return result
  }

  function renderRasterDetails() {
    // Hiển thị metadata và thông số kỹ thuật của raster được chọn.
    const raster = getCurrentRaster()
    rasterDetails.replaceChildren()
    rasterPixel.textContent = 'Chưa chọn điểm trên raster.'
    if (!raster) return
    const technical = raster.technical_metadata || {}
    const metrics = getRasterMetrics(raster)
    const rows = [
      ['Tên raster', raster.name],
      ['Tên hiển thị', raster.title],
      ['Loại dữ liệu', RASTER_TYPE_LABELS[raster.presentation_type]],
      ['Tên file', raster.source_filename],
      ['CRS', raster.crs],
      ['BBox / phạm vi', raster.bbox?.length === 4 ? raster.bbox.map((value) => Number(value).toFixed(3)).join(', ') : null],
      ['Phạm vi WGS84', metrics.wgs84Extent],
      ['Kích thước', raster.width && raster.height ? `${raster.width} × ${raster.height} px` : null],
      ['Độ phân giải', metrics.resolution],
      ['Diện tích phủ', metrics.coverageArea],
      ['Dung lượng file', formatBytes(technical.file_size_bytes)],
      ['Số band', technical.band_count],
      ['Bits / pixel', technical.bits_per_sample],
      ['Kiểu dữ liệu pixel', technical.data_type],
      ['Kiểu mẫu pixel', technical.sample_format],
      ['NoData', technical.no_data],
      ['Ngày tạo', raster.created_at ? new Date(raster.created_at).toLocaleString('vi-VN') : null],
      ['Ngày cập nhật', raster.updated_at ? new Date(raster.updated_at).toLocaleString('vi-VN') : null],
    ]
    rows.forEach(([label, value]) => {
      const row = document.createElement('div')
      const key = document.createElement('span')
      const content = document.createElement('strong')
      key.textContent = label
      content.textContent = formatValue(value)
      row.append(key, content)
      rasterDetails.appendChild(row)
    })
  }

  async function loadRasters() {
    // Đọc danh sách raster từ Django và cập nhật các lựa chọn liên quan.
    const version = ++rasterVersion
    const response = await requestJson(`${RASTER_API_URL}/`)
    if (version !== rasterVersion) return
    rasters = response.rasters.map((raster) => ({
      ...RASTER_LAYER_CONFIGS.find((config) => config.name === raster.name), ...raster,
    }))
    syncLayerOptions()
    renderRasterDetails()
    if (lastRasterPoint?.name === rasterSelect.value) {
      identifyRasterPixel({ coordinate: lastRasterPoint.coordinate })
    }
  }

  function zoomToRaster() {
    // Chuyển phạm vi raster sang hệ chiếu bản đồ rồi phóng tới phạm vi đó.
    const raster = getCurrentRaster()
    if (!raster?.bbox || raster.bbox.length !== 4 || !raster.crs) {
      setRasterStatus('Raster này chưa có CRS hoặc phạm vi để zoom.')
      return
    }
    try {
      const extent = transformExtent(raster.bbox, raster.crs, map.getView().getProjection())
      map.getView().fit(extent, { padding: [80, 80, 80, 80], maxZoom: 15, duration: 350 })
    } catch {
      setRasterStatus('Không thể chuyển đổi phạm vi raster sang hệ tọa độ bản đồ.')
    }
  }

  async function identifyRasterPixel(event) {
    // Đọc giá trị pixel tại điểm nhấp bằng WMS GetFeatureInfo.
    if (!panel.classList.contains('shown') || dataType !== 'raster') return
    const raster = getCurrentRaster()
    const layer = raster && getRasterLayer(raster.name)
    const source = layer?.getSource()
    if (!source) return
    const url = source.getFeatureInfoUrl(event.coordinate, map.getView().getResolution(), map.getView().getProjection(), {
      INFO_FORMAT: 'application/json',
      FEATURE_COUNT: 1,
    })
    if (!url) return
    lastRasterPoint = { name: raster.name, coordinate: event.coordinate }
    const version = ++pixelVersion
    rasterPixel.textContent = 'Đang đọc giá trị pixel…'
    try {
      const response = await fetchWms(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      if (version !== pixelVersion || getCurrentRaster()?.name !== raster.name) return
      const properties = data.features?.[0]?.properties
      if (!properties || !Object.keys(properties).length) throw new Error('Không có giá trị tại điểm này.')
      const coordinate = transform(event.coordinate, map.getView().getProjection(), 'EPSG:4326')
      rasterPixel.replaceChildren(...[
        `Tọa độ: ${coordinate[0].toFixed(6)}, ${coordinate[1].toFixed(6)}`,
        ...Object.entries(properties).map(([key, value]) => `${key}: ${formatValue(formatDemPixel(layer, value))}`),
      ].map((line) => {
        const row = document.createElement('div')
        row.textContent = line
        return row
      }))
    } catch (error) {
      if (version !== pixelVersion) return
      rasterPixel.textContent = `Không thể đọc pixel: ${error.message}`
    }
  }

  function clearHighlight() {
    // Gỡ lớp hoặc đối tượng tô sáng tạm của công cụ.
    if (highlightLayer) {
      map.removeLayer(highlightLayer)
    }
    highlightLayer = null
  }

  // Highlight nằm trên cùng và được xóa trước mỗi lần người dùng chọn dòng mới.
  function zoomToFeature(feature) {
    if (!getCurrentLayer()) return
    // Tô sáng đối tượng và đưa khung nhìn tới hình học của nó.
    const geometry = feature.getGeometry()
    if (!geometry) {
      return
    }

    clearHighlight()
    highlightLayer = new VectorLayer({
      source: new VectorSource({ features: [feature.clone()] }),
      zIndex: 9999,
      style: createHighlightStyle(),
    })
    map.addLayer(highlightLayer)

    if (geometry.getType().includes('Point')) {
      map.getView().animate({
        center: geometry.getFirstCoordinate(),
        zoom: 14,
        duration: 350,
      })
      return
    }

    map.getView().fit(geometry.getExtent(), {
      padding: [80, 80, 80, 80],
      maxZoom: 15,
      duration: 350,
    })
  }

  function getFilteredFeatures() {
    // Lọc các dòng thuộc tính theo từ khóa trong bảng dữ liệu.
    const keyword = filterInput.value.trim().toLocaleLowerCase('vi-VN')
    if (!keyword) {
      return loadedFeatures
    }

    return loadedFeatures.filter((feature) => {
      return Object.values(feature.getProperties()).some((value) => {
        // Kiểm tra có ít nhất một mục thỏa điều kiện.
        return String(value ?? '').toLocaleLowerCase('vi-VN').includes(keyword)
      })
    })
  }

  function getTableFields(features) {
    // Thu thập các trường thuộc tính, loại cột hình học khỏi bảng.
    const fields = new Set()
    features.forEach((feature) => {
      // Thu thập các trường thuộc tính có trong đối tượng.
      Object.keys(feature.getProperties())
        .filter((fieldName) => fieldName !== 'geometry')
        .forEach((fieldName) => fields.add(fieldName))
    })
    return [...fields]
  }

  function createActionButton(label, className, onClick) {
    // Tạo nút thao tác cho từng dòng và nối hàm xử lý nhấp chuột.
    const button = document.createElement('button')
    button.type = 'button'
    button.className = className
    button.textContent = label
    button.addEventListener('click', onClick)
    return button
  }

  function createFeatureRow(feature, fields) {
    // Dựng một dòng thuộc tính cùng các thao tác xem, sửa và xóa.
    const row = document.createElement('tr')
    const actionCell = document.createElement('td')
    actionCell.className = 'table-actions'

    const viewButton = createActionButton('Xem', '', () => zoomToFeature(feature))
    actionCell.appendChild(viewButton)

    if (getCurrentLayer()) {
      const layerId = getCurrentLayer().id
      const editButton = createActionButton('Sửa', '', () => {
        // Định vị đối tượng rồi mở phiên chỉnh sửa từ bảng.
        zoomToFeature(feature)
        crudManager.openFromTable('edit-vector', layerId, feature)
      })
      const deleteButton = createActionButton('Xóa', 'danger', () => {
        // Định vị đối tượng rồi mở phiên xác nhận xóa từ bảng.
        zoomToFeature(feature)
        crudManager.openFromTable('delete-vector', layerId, feature)
      })
      actionCell.append(editButton, deleteButton)
    }

    row.appendChild(actionCell)
    fields.forEach((fieldName) => {
      const cell = document.createElement('td')
      cell.textContent = feature.get(fieldName) ?? ''
      row.appendChild(cell)
    })

    // Nhấp đúp vào bất kỳ ô nào cũng đưa bản đồ đến đối tượng tương ứng.
    row.addEventListener('dblclick', () => zoomToFeature(feature))
    return row
  }

  function renderTable() {
    // Dựng bảng thuộc tính từ các đối tượng khớp bộ lọc.
    tableWrap.replaceChildren()
    const visibleFeatures = getFilteredFeatures()

    if (!visibleFeatures.length) {
      tableWrap.textContent = loadedFeatures.length
        ? 'Không có dòng khớp bộ lọc.'
        : 'Lớp này chưa có dữ liệu.'
      return
    }

    const fields = getTableFields(visibleFeatures)
    const table = document.createElement('table')
    const header = document.createElement('thead')
    const headerRow = document.createElement('tr')
    const actionHeader = document.createElement('th')
    actionHeader.textContent = 'Thao tác'
    headerRow.appendChild(actionHeader)

    fields.forEach((fieldName) => {
      const cell = document.createElement('th')
      cell.textContent = fieldName
      headerRow.appendChild(cell)
    })

    header.appendChild(headerRow)
    table.appendChild(header)

    const body = document.createElement('tbody')
    visibleFeatures.forEach((feature) => {
      // Thêm một dòng đối tượng vào phần thân bảng.
      body.appendChild(createFeatureRow(feature, fields))
    })
    table.appendChild(body)
    tableWrap.appendChild(table)
  }

  async function loadTableData() {
    // Tải đối tượng WFS của lớp, cập nhật bảng và trạng thái tải.
    const layer = getCurrentLayer()
    const version = ++tableVersion
    loadedFeatures = []
    status.textContent = 'Đang tải dữ liệu…'
    tableWrap.replaceChildren()
    clearHighlight()
    if (!layer) {
      status.textContent = 'Hãy bật một lớp vector trước khi xem dữ liệu.'
      return
    }

    try {
      const response = await fetch(createWfsUrl(layer), { cache: 'no-store' })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const featureCollection = await response.json()
      if (version !== tableVersion || getCurrentLayer() !== layer) return
      loadedFeatures = geoJsonFormat.readFeatures(featureCollection, {
        dataProjection: 'EPSG:4326',
        featureProjection: map.getView().getProjection(),
      })
      renderTable()
      status.textContent = `Đã tải ${loadedFeatures.length} đối tượng. Dùng Xem, Sửa hoặc Xóa ngay trên từng dòng.`
    } catch (error) {
      if (version !== tableVersion) return
      status.textContent = `Không thể lấy dữ liệu WFS: ${error.message}`
    }
  }

  panel.querySelector('[data-table-load]').addEventListener('click', loadTableData)
  panel.querySelector('[data-table-add]').addEventListener('click', () => {
    // Khi nhấp chuột: mở phiên sửa/xóa từ bảng dữ liệu và giữ bảng đang xem.
    const layer = getCurrentLayer()
    if (layer) crudManager.openFromTable('add-vector', layer.id)
  })

  filterInput.addEventListener('input', renderTable)
  layerSelect.addEventListener('change', () => {
    tableVersion += 1
    // Xóa dữ liệu lớp cũ và chờ tải lớp vừa chọn.
    loadedFeatures = []
    filterInput.value = ''
    tableWrap.replaceChildren()
    status.textContent = 'Chọn “Tải dữ liệu” để xem lớp mới.'
  })

  async function selectDataType(type) {
    // Chuyển trang dữ liệu vector/raster và tải nội dung tương ứng.
    dataType = type
    typeButtons.forEach((button) => button.classList.toggle('active', button.dataset.tableType === type))
    const isRaster = type === 'raster'
    vectorView.hidden = isRaster
    rasterView.hidden = !isRaster
    clearHighlight()
    if (!isRaster) return loadTableData()
    try {
      await loadRasters()
      setRasterStatus('Chọn raster để xem metadata. Bấm bản đồ để đọc giá trị pixel.')
    } catch (error) {
      setRasterStatus(`Không thể tải danh sách raster: ${error.message}`)
    }
  }

  typeButtons.forEach((button) => button.addEventListener('click', () => selectDataType(button.dataset.tableType)))

  rasterSelect.addEventListener('change', () => {
    pixelVersion += 1
    lastRasterPoint = null
    // Khi thay đổi giá trị: hiển thị metadata và thông số kỹ thuật của raster được chọn.
    renderRasterDetails()
    setRasterStatus('Bấm bản đồ để đọc giá trị pixel hoặc dùng “Zoom tới raster”.')
  })
  panel.querySelector('[data-raster-zoom]').addEventListener('click', zoomToRaster)
  map.on('singleclick', identifyRasterPixel)

  // Sau CRUD, bảng đang mở sẽ tự tải lại để hiển thị dữ liệu mới nhất.
  window.addEventListener('ptn-data-changed', () => {
    // Hủy dữ liệu cũ kể cả khi panel đang đóng, tránh mở lại thấy thông tin cũ.
    tableVersion += 1
    rasterVersion += 1
    pixelVersion += 1
    loadedFeatures = []
    rasters = []
    clearHighlight()
    tableWrap.replaceChildren()
    rasterDetails.replaceChildren()
    rasterPixel.textContent = 'Dữ liệu đã thay đổi. Bấm bản đồ để đọc giá trị mới.'
    if (panel.classList.contains('shown')) {
      if (dataType === 'vector') loadTableData()
      else loadRasters().catch((error) => setRasterStatus(error.message))
    }
  })
  window.addEventListener('ptn-visible-layers-changed', () => {
    tableVersion += 1
    rasterVersion += 1
    pixelVersion += 1
    loadedFeatures = []
    clearHighlight()
    tableWrap.replaceChildren()
    syncLayerOptions()
    renderRasterDetails()
    if (!getCurrentRaster()) setRasterStatus('Hãy bật một lớp raster để xem dữ liệu.')
    if (panel.classList.contains('shown')) {
      if (dataType === 'vector') loadTableData()
      else loadRasters().catch((error) => setRasterStatus(error.message))
    }
  })

  return {
    open() {
      // Mở chức năng xem bảng dữ liệu và metadata raster và chuẩn bị trạng thái cần thiết.
      panel.classList.add('shown')
      syncLayerOptions()
      if (dataType === 'vector') loadTableData()
      if (dataType === 'raster') {
        loadRasters()
          .then(() => setRasterStatus('Chọn raster để xem metadata. Bấm bản đồ để đọc giá trị pixel.'))
          .catch((error) => setRasterStatus(`Không thể tải danh sách raster: ${error.message}`))
      }
    },
    close() {
      pixelVersion += 1
      lastRasterPoint = null
      // Đóng chức năng xem bảng dữ liệu và metadata raster và dọn trạng thái tạm liên quan.
      panel.classList.remove('shown')
      clearHighlight()
    },
  }
}
