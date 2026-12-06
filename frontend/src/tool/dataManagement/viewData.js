// Nhóm 1: xem bảng vector và metadata/pixel raster.
import GeoJSON from 'ol/format/GeoJSON.js'
import { formatDemPixel } from '../mapConfiguration/systemSettings.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { transform, transformExtent } from 'ol/proj.js'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style.js'
import {
  GEOSERVER_CONFIG,
  createWfsFeatureUrl,
  MAP_LAYER_CONFIGS,
  RASTER_LAYER_CONFIGS,
  RASTER_PRESENTATION_TYPES,
  fetchWms,
  getEnabledMapLayers,
  loadVectorFeatures,
  loadVectorLayerMetadata,
} from '../../map/map.js'
import { requestJson } from '../otherTools/apiClient.js'
import { createToolPanel } from '../otherTools/panelUtils.js'

const WFS_PAGE_SIZE = 500
const TABLE_PAGE_SIZE = 100
const RASTER_API_URL = `${GEOSERVER_CONFIG.backendUrl.replace(/\/features$/, '')}/rasters`
const RASTER_TYPE_LABELS = Object.fromEntries(RASTER_PRESENTATION_TYPES.map((item) => [item.id, item.title]))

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
      <p class="tool-hint" data-table-status role="status">
        Chọn lớp rồi tải bảng thuộc tính.
      </p>
      <div class="data-table-wrap" data-table-wrap></div>
      <div class="table-pagination" data-table-pages hidden>
        <button type="button" data-table-previous>Trang trước</button>
        <span data-table-page></span>
        <button type="button" data-table-next>Trang sau</button>
      </div>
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
  panel.dataset.sectionAction = 'data-view'
  const typeButtons = [...panel.querySelectorAll('[data-table-type]')]
  const vectorView = panel.querySelector('[data-vector-view]')
  const rasterView = panel.querySelector('[data-raster-view]')
  const layerSelect = panel.querySelector('[data-table-layer]')
  const filterInput = panel.querySelector('[data-table-filter]')
  const status = panel.querySelector('[data-table-status]')
  const tableWrap = panel.querySelector('[data-table-wrap]')
  const pagination = panel.querySelector('[data-table-pages]')
  const pageLabel = panel.querySelector('[data-table-page]')
  const previousPage = panel.querySelector('[data-table-previous]')
  const nextPage = panel.querySelector('[data-table-next]')
  const rasterSelect = panel.querySelector('[data-raster-layer]')
  const rasterStatus = panel.querySelector('[data-raster-status]')
  const rasterDetails = panel.querySelector('[data-raster-details]')
  const rasterPixel = panel.querySelector('[data-raster-pixel]')
  const geoJsonFormat = new GeoJSON()

  const vectorTables = new Map()
  let tablePage = 0
  let lastPaint = null
  let rowRequest = 0
  let preloading = false
  let rasterVersion = 0
  let pixelVersion = 0
  let lastRasterPoint = null
  let highlightLayer = null
  let rasters = []
  let dataType = 'vector'

  function getEnabledVectorConfigs() {
    const ids = new Set(getEnabledMapLayers(map).map((layer) => layer.get('configId')))
    return MAP_LAYER_CONFIGS.filter((config) => ids.has(config.id))
  }

  function syncLayerOptions() {
    const selected = layerSelect.value
    const configs = getEnabledVectorConfigs()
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
    return getEnabledVectorConfigs().find((config) => config.id === layerSelect.value)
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

  function getFilteredRows(entry) {
    const keyword = filterInput.value.trim().toLocaleLowerCase('vi-VN')
    if (!keyword) return entry.rows
    if (entry.filter?.keyword !== keyword) {
      entry.filter = { keyword, rows: [], checked: 0 }
    }
    // Chỉ so khớp những dòng mới nạp, kể cả khi WFS còn đang tải trang sau.
    const filter = entry.filter
    for (let index = filter.checked; index < entry.rows.length; index += 1) {
      const row = entry.rows[index]
      if (Object.values(row.properties).some((value) => String(value ?? '').toLocaleLowerCase('vi-VN').includes(keyword))) {
        filter.rows.push(row)
      }
    }
    filter.checked = entry.rows.length
    return filter.rows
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

  async function runRowAction(record, entry, action) {
    const request = ++rowRequest
    const isCurrent = () => request === rowRequest
      && isVectorTableVisible()
      && layerSelect.value === entry.layer.id
      && vectorTables.get(entry.layer.id) === entry
    try {
      // Bảng chỉ giữ thuộc tính. Lấy hình học của đúng một dòng khi cần thao tác.
      const collection = await loadVectorFeatures(entry.layer, [record])
      if (!isCurrent()) return
      const [feature] = geoJsonFormat.readFeatures(collection, {
        dataProjection: 'EPSG:4326',
        featureProjection: map.getView().getProjection(),
      })
      if (!feature) throw new Error('Đối tượng không còn trong lớp dữ liệu.')
      zoomToFeature(feature)
      if (action) crudManager.openFromTable(action, entry.layer.id, feature)
    } catch (error) {
      if (isCurrent()) status.textContent = 'Không thể mở đối tượng: ' + error.message
    }
  }

  function createFeatureRow(record, entry) {
    const row = document.createElement('tr')
    const actionCell = document.createElement('td')
    actionCell.className = 'table-actions'
    actionCell.append(
      createActionButton('Xem', '', () => runRowAction(record, entry)),
      createActionButton('Sửa', '', () => runRowAction(record, entry, 'edit-vector')),
      createActionButton('Xóa', 'danger', () => runRowAction(record, entry, 'delete-vector')),
    )
    row.appendChild(actionCell)
    for (const field of entry.fields) {
      const cell = document.createElement('td')
      cell.textContent = record.properties[field] ?? ''
      row.appendChild(cell)
    }
    row.addEventListener('dblclick', () => runRowAction(record, entry))
    return row
  }

  function isVectorTableVisible() {
    return dataType === 'vector' && panel.classList.contains('shown')
  }

  function renderTable() {
    if (!isVectorTableVisible()) return
    const entry = vectorTables.get(layerSelect.value)
    const rows = entry ? getFilteredRows(entry) : []
    const pageCount = Math.ceil(rows.length / TABLE_PAGE_SIZE)
    if (entry && !entry.loading) tablePage = Math.min(tablePage, Math.max(0, pageCount - 1))
    pagination.hidden = pageCount < 2 || tablePage >= pageCount
    pageLabel.textContent = pageCount ? 'Trang ' + (tablePage + 1) + ' / ' + pageCount : ''
    previousPage.disabled = tablePage === 0
    nextPage.disabled = tablePage + 1 >= pageCount

    if (!layerSelect.value) status.textContent = 'Hãy bật một lớp vector trước khi xem dữ liệu.'
    else if (!entry) status.textContent = 'Đang chuẩn bị dữ liệu…'
    else if (entry.error) status.textContent = 'Chưa tải đủ dữ liệu: ' + entry.error + ' Bấm Tải dữ liệu để thử lại.'
    else if (entry.loading) status.textContent = 'Đang tải dữ liệu nền… Đã nhận ' + entry.rows.length + ' đối tượng.'
    else status.textContent = 'Đã tải ' + entry.rows.length + ' đối tượng.'

    const start = tablePage * TABLE_PAGE_SIZE
    const visibleRows = rows.slice(start, start + TABLE_PAGE_SIZE)
    if (!visibleRows.length) {
      lastPaint = null
      tableWrap.textContent = entry?.loading ? 'Đang chờ dữ liệu…'
        : entry?.rows.length ? 'Không có dòng khớp bộ lọc.'
        : entry && !entry.error ? 'Lớp này chưa có dữ liệu.' : ''
      return
    }

    // Khi tải thêm trang WFS, giữ nguyên bảng nếu 100 dòng đang xem không đổi.
    if (lastPaint?.entry === entry && lastPaint.firstRow === visibleRows[0] && lastPaint.count === visibleRows.length) return
    lastPaint = { entry, firstRow: visibleRows[0], count: visibleRows.length }
    const table = document.createElement('table')
    const header = table.createTHead().insertRow()
    for (const field of ['Thao tác', ...entry.fields]) {
      const cell = document.createElement('th')
      cell.textContent = field
      header.appendChild(cell)
    }
    const body = table.createTBody()
    for (const record of visibleRows) body.appendChild(createFeatureRow(record, entry))
    tableWrap.replaceChildren(table)
    tableWrap.scrollTop = 0
  }

  async function readVectorPages(entry) {
    const { layer, controller } = entry
    try {
      const config = await loadVectorLayerMetadata(layer)
      if (controller.signal.aborted) return
      entry.fields = config.fields.map((field) => field.id)
      const url = createWfsFeatureUrl(layer.id)
      url.searchParams.set('version', '2.0.0')
      url.searchParams.set('count', String(WFS_PAGE_SIZE))
      if (entry.fields.length) url.searchParams.set('propertyName', entry.fields.join(','))
      const seen = new Set()
      let offset = 0

      // Cộng số dòng thực tế, vì GeoServer có thể trả ít hơn kích thước yêu cầu.
      while (!controller.signal.aborted) {
        url.searchParams.set('startIndex', String(offset))
        const response = await fetch(url, { cache: 'no-store', signal: controller.signal })
        if (!response.ok) throw new Error('WFS HTTP ' + response.status)
        const data = await response.json()
        if (controller.signal.aborted) return
        const page = data.features
        if (!Array.isArray(page)) throw new Error('WFS không trả về danh sách đối tượng.')
        const total = Number(data.numberMatched ?? data.totalFeatures ?? 'unknown')
        if (!page.length) {
          if (Number.isFinite(total) && offset < total) throw new Error('GeoServer chưa trả đủ số dòng.')
          break
        }

        for (const record of page) {
          // Dừng nếu máy chủ lặp trang, tránh nạp trùng hoặc chạy mãi.
          if (record.id && seen.has(record.id)) throw new Error('GeoServer trả về đối tượng trùng giữa các trang.')
          if (record.id) seen.add(record.id)
          entry.rows.push({ id: record.id, properties: record.properties || {} })
        }
        offset += page.length
        if (layerSelect.value === layer.id) renderTable()
        if (Number.isFinite(total) && offset >= total) break
      }
    } catch (error) {
      if (!controller.signal.aborted) entry.error = error.message
    } finally {
      entry.loading = false
      if (!controller.signal.aborted && layerSelect.value === layer.id) renderTable()
    }
  }

  function loadVectorTable(layer, retry = false) {
    const cached = vectorTables.get(layer.id)
    if (cached && !(retry && cached.error)) return cached
    const entry = { layer, rows: [], fields: [], loading: true, error: '', controller: new AbortController() }
    vectorTables.set(layer.id, entry)
    entry.done = readVectorPages(entry)
    return entry
  }

  async function preloadVectorTables() {
    if (preloading) return
    preloading = true
    try {
      // Nạp lần lượt các lớp đang bật để dành tài nguyên cho việc mở bản đồ.
      // Khi người dùng chọn lớp khác, lớp đó có thể bắt đầu tải ngay.
      let layer = getEnabledVectorConfigs().find((config) => !vectorTables.has(config.id))
      while (layer) {
        await loadVectorTable(layer).done
        layer = getEnabledVectorConfigs().find((config) => !vectorTables.has(config.id))
      }
    } finally {
      preloading = false
    }
  }

  function loadTableData(retry = false) {
    const layer = getCurrentLayer()
    if (layer) loadVectorTable(layer, retry)
    renderTable()
  }

  panel.querySelector('[data-table-load]').addEventListener('click', () => loadTableData(true))
  previousPage.addEventListener('click', () => {
    tablePage -= 1
    renderTable()
  })
  nextPage.addEventListener('click', () => {
    tablePage += 1
    renderTable()
  })
  panel.querySelector('[data-table-add]').addEventListener('click', () => {
    // Khi nhấp chuột: mở phiên sửa/xóa từ bảng dữ liệu và giữ bảng đang xem.
    const layer = getCurrentLayer()
    if (layer) crudManager.openFromTable('add-vector', layer.id)
  })

  filterInput.addEventListener('input', () => {
    tablePage = 0
    lastPaint = null
    renderTable()
  })
  layerSelect.addEventListener('change', () => {
    rowRequest += 1
    tablePage = 0
    filterInput.value = ''
    clearHighlight()
    loadTableData()
  })

  async function selectDataType(type) {
    // Chuyển trang dữ liệu vector/raster và tải nội dung tương ứng.
    rowRequest += 1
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

  window.addEventListener('ptn-data-changed', (event) => {
    if (event.detail?.kind === 'vector') {
      const layer = MAP_LAYER_CONFIGS.find((config) => config.id === event.detail.layerId)
      if (!layer) return
      // Hủy lần nạp cũ và đọc lại lớp vừa sửa ngay cả khi bảng đang đóng.
      vectorTables.get(layer.id)?.controller.abort()
      vectorTables.delete(layer.id)
      if (layerSelect.value === layer.id) {
        rowRequest += 1
        clearHighlight()
      }
      loadVectorTable(layer)
      if (layerSelect.value === layer.id) renderTable()
      return
    }

    rasterVersion += 1
    pixelVersion += 1
    rasters = []
    rasterDetails.replaceChildren()
    rasterPixel.textContent = 'Dữ liệu đã thay đổi. Bấm bản đồ để đọc giá trị mới.'
    if (panel.classList.contains('shown') && dataType === 'raster') {
      loadRasters().catch((error) => setRasterStatus(error.message))
    }
  })
  window.addEventListener('ptn-visible-layers-changed', () => {
    const previous = layerSelect.value
    pixelVersion += 1
    syncLayerOptions()
    if (previous !== layerSelect.value) {
      tablePage = 0
      rowRequest += 1
      clearHighlight()
      if (isVectorTableVisible()) loadTableData()
    }
    renderRasterDetails()
    if (!getCurrentRaster()) setRasterStatus('Hãy bật một lớp raster để xem dữ liệu.')
    if (panel.classList.contains('shown') && dataType === 'raster') {
      loadRasters().catch((error) => setRasterStatus(error.message))
    }
    preloadVectorTables()
  })

  preloadVectorTables()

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
      rowRequest += 1
      pixelVersion += 1
      lastRasterPoint = null
      // Đóng chức năng xem bảng dữ liệu và metadata raster và dọn trạng thái tạm liên quan.
      panel.classList.remove('shown')
      clearHighlight()
    },
  }
}
