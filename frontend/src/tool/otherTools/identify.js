// Tra cứu đối tượng và pixel raster bằng nhấp bản đồ; không chọn nhiều đối tượng.
import GeoJSON from 'ol/format/GeoJSON.js'
import Overlay from 'ol/Overlay.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { toLonLat } from 'ol/proj.js'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style.js'
import { MAP_LAYER_CONFIGS, RASTER_PRESENTATION_TYPES, loadVectorFeatures, fetchWms } from '../../map/map.js'
import { createToolPanel } from './panelUtils.js'
import { formatDemPixel } from '../mapConfiguration/systemSettings.js'
import { inView } from 'ol/layer/Layer.js'

const RASTER_TYPE_LABELS = Object.fromEntries(RASTER_PRESENTATION_TYPES.map((item) => [item.id, item.title]))

// Raster đọc pixel qua WMS; vector đọc hình học và thuộc tính qua WFS.
export function createPopupTool({ map }) {
  // Tra cứu đối tượng hoặc pixel raster bằng nhấp bản đồ và hiển thị popup.
  const geoJsonFormat = new GeoJSON()
  const highlightSource = new VectorSource()
  const highlightLayer = new VectorLayer({
    source: highlightSource,
    zIndex: 10000,
    style: new Style({
      fill: new Fill({ color: 'rgba(255, 221, 0, .35)' }),
      stroke: new Stroke({ color: '#ef4444', width: 3 }),
      image: new CircleStyle({
        radius: 8,
        fill: new Fill({ color: '#ffdd00' }),
        stroke: new Stroke({ color: '#ef4444', width: 2 }),
      }),
    }),
  })
  map.addLayer(highlightLayer)

  const panel = createToolPanel({
    id: 'identify-panel',
    title: 'Tra cứu thông tin',
    content: `
      <div class="data-type-tabs" role="group" aria-label="Loại dữ liệu">
        <button type="button" class="active" data-popup-type="vector">Vector</button>
        <button type="button" data-popup-type="raster">Raster</button>
      </div>
      <label>Lớp dữ liệu<select data-popup-layer></select></label>
      <p class="tool-hint" data-popup-status>Chọn lớp rồi nhấp đối tượng trên bản đồ.</p>
    `,
  })
  const typeButtons = [...panel.querySelectorAll('[data-popup-type]')]
  const layerSelect = panel.querySelector('[data-popup-layer]')
  const status = panel.querySelector('[data-popup-status]')

  const popupElement = document.createElement('section')
  popupElement.className = 'feature-popup'
  popupElement.hidden = true
  const popupHeader = document.createElement('header')
  popupHeader.className = 'feature-popup-header'
  const popupTitle = document.createElement('h3')
  popupTitle.id = 'feature-popup-title'
  popupElement.setAttribute('aria-labelledby', popupTitle.id)
  const closeButton = document.createElement('button')
  closeButton.type = 'button'
  closeButton.className = 'feature-popup-close'
  closeButton.setAttribute('aria-label', 'Đóng thông tin')
  closeButton.textContent = '×'
  const popupContent = document.createElement('dl')
  popupContent.className = 'feature-popup-content'
  popupHeader.append(popupTitle, closeButton)
  popupElement.append(popupHeader, popupContent)
  const overlay = new Overlay({
    element: popupElement,
    positioning: 'bottom-left',
  })
  map.addOverlay(overlay)

  let active = false
  let requestId = 0
  let dataType = 'vector'

  function getMapLayerEntries() {
    // Duyệt cây lớp, kèm trạng thái hiển thị kế thừa từ nhóm cha.
    const entries = []
    function collect(layer, parentVisible = true) {
      // Duyệt lớp hiện tại và các lớp con để thu thập danh sách.
      const isVisible = parentVisible && inView(layer.getLayerState(), map.getView().getState())
      const children = layer.getLayers?.()
      if (children) children.forEach((child) => collect(child, isVisible))
      else entries.push({ layer, isVisible })
    }
    map.getLayers().forEach(collect)
    return entries
  }

  function getVisibleVectorItems() {
    // Lấy các lớp vector đang hiển thị cùng cấu hình của chúng.
    const entries = getMapLayerEntries()
    return MAP_LAYER_CONFIGS.map((config) => {
      // Lấy mã hoặc ánh xạ cấu hình của lớp.
      const entry = entries.find(({ layer, isVisible }) => isVisible && layer.get('configId') === config.id)
      return entry && { id: config.id, title: config.title, kind: 'vector', config, layer: entry.layer }
    }).filter(Boolean)
  }

  function getVisibleRasterItems() {
    // Lấy các lớp raster đang hiển thị cùng tên và tiêu đề.
    return getMapLayerEntries().flatMap(({ layer, isVisible }) => {
      // Tạo mục tra cứu cho raster đang hiển thị.
      const name = layer.get('rasterName')
      if (!isVisible || !name) return []
      return [{ id: name, title: layer.get('title') || name, kind: 'raster', layer }]
    })
  }

  function getVisibleItems() {
    // Lấy danh sách lớp theo loại vector hoặc raster đang chọn.
    return dataType === 'raster' ? getVisibleRasterItems() : getVisibleVectorItems()
  }

  function getCurrentItem() {
    // Tìm lớp tương ứng với lựa chọn tra cứu hiện tại.
    return getVisibleItems().find((item) => item.id === layerSelect.value)
  }

  function refreshLayerOptions() {
    // Cập nhật danh sách lớp có thể chọn và giữ lựa chọn hợp lệ.
    const previous = layerSelect.value
    const items = getVisibleItems()
    layerSelect.replaceChildren()
    if (!items.length) {
      const option = document.createElement('option')
      option.value = ''
      option.textContent = `Không có lớp ${dataType} đang bật`
      layerSelect.appendChild(option)
      layerSelect.disabled = true
      return
    }

    items.forEach((item) => {
      const option = document.createElement('option')
      option.value = item.id
      option.textContent = item.title
      layerSelect.appendChild(option)
    })
    layerSelect.disabled = false
    layerSelect.value = items.some((item) => item.id === previous) ? previous : items[0].id
  }

  function clearPopup() {
    // Hủy hiệu lực phản hồi cũ, xóa tô sáng và ẩn popup tra cứu.
    requestId += 1
    highlightSource.clear()
    overlay.setPosition(undefined)
    popupContent.replaceChildren()
    popupElement.hidden = true
  }

  function appendRow(label, value) {
    // Thêm một dòng nhãn/giá trị bằng văn bản thuần vào popup.
    const row = document.createElement('div')
    row.className = 'feature-popup-row'
    const name = document.createElement('dt')
    name.textContent = label
    const content = document.createElement('dd')
    content.textContent = value === null || value === undefined || value === '' ? '—' : String(value)
    row.append(name, content)
    popupContent.appendChild(row)
  }

  function positionPopup(coordinate) {
    const size = map.getSize()
    const pixel = map.getPixelFromCoordinate(coordinate)
    if (!size || !pixel) return

    const [mapWidth, mapHeight] = size
    const [x, y] = pixel
    const margin = 12
    const gap = 14
    let above = y - gap - margin
    let below = mapHeight - y - gap - margin

    // Hiện overlay trước khi đo. Giới hạn kích thước theo vùng bản đồ thực tế.
    popupElement.hidden = false
    popupElement.style.setProperty('--feature-popup-width', `${Math.max(1, mapWidth - 2 * margin)}px`)
    popupElement.style.setProperty('--feature-popup-height', `${Math.floor(mapHeight * 0.55)}px`)
    overlay.setPosition(coordinate)

    const width = popupElement.offsetWidth
    const height = popupElement.offsetHeight
    let left = Math.max(margin, Math.min(x - width / 2, mapWidth - width - margin))
    const prefersBelow = height > above && below > above
    const top = prefersBelow ? y + gap : y - gap - height

    // Nếu trùng bảng Tra cứu, ưu tiên đặt thẻ bên cạnh bảng.
    const mapRect = map.getViewport().getBoundingClientRect()
    const panelRect = panel.getBoundingClientRect()
    const panelLeft = panelRect.left - mapRect.left
    const panelRight = panelRect.right - mapRect.left
    const panelTop = panelRect.top - mapRect.top
    const panelBottom = panelRect.bottom - mapRect.top
    if (panelRect.width && left < panelRight && left + width > panelLeft &&
        top < panelBottom && top + height > panelTop) {
      if (panelLeft - margin - width >= margin) {
        left = panelLeft - margin - width
      } else if (panelRight + margin + width <= mapWidth - margin) {
        left = panelRight + margin
      } else {
        // Nếu bản đồ hẹp, dùng khoảng trống theo chiều dọc và cuộn nội dung.
        if (y >= panelBottom) above = Math.max(0, y - gap - panelBottom - margin)
        if (y <= panelTop) below = Math.max(0, panelTop - y - gap - margin)
      }
    }

    // Ưu tiên phía trên. Nếu thiếu chỗ, chọn phía thoáng hơn để nội dung có thể cuộn.
    const openBelow = height > above && below > above
    const availableHeight = openBelow ? below : above
    popupElement.style.setProperty('--feature-popup-height', `${Math.max(0, Math.min(mapHeight * 0.55, availableHeight))}px`)
    popupElement.classList.toggle('opens-below', openBelow)

    // Dịch thẻ vào trong mép bản đồ và giữ mũi chỉ hướng về điểm vừa nhấp.
    const arrowX = Math.max(10, Math.min(x - left, width - 10))
    popupElement.style.setProperty('--feature-popup-arrow-x', `${arrowX}px`)
    overlay.setPositioning(openBelow ? 'top-left' : 'bottom-left')
    overlay.setOffset([left - x, openBelow ? gap : -gap])
  }

  function formatBytes(bytes) {
    // Đổi dung lượng byte thành B, KB, MB hoặc GB để hiển thị.
    if (!Number.isFinite(bytes)) return null
    const units = ['B', 'KB', 'MB', 'GB']
    const index = bytes ? Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1) : 0
    return `${(bytes / 1024 ** index).toFixed(index ? 2 : 0)} ${units[index]}`
  }

  function getResolution(metadata) {
    // Tính độ phân giải raster từ phạm vi và kích thước ảnh.
    const { bbox, width, height } = metadata
    if (!bbox || bbox.length !== 4 || !width || !height) return null
    const [minX, minY, maxX, maxY] = bbox.map(Number)
    const x = Math.abs(maxX - minX) / width
    const y = Math.abs(maxY - minY) / height
    const geographic = /EPSG:(4326|4258|4269)/i.test(metadata.crs || '')
    if (!geographic) return `${x.toFixed(2)} × ${y.toFixed(2)} m/pixel`
    const latitude = (minY + maxY) / 2 * Math.PI / 180
    return `${(x * 111320 * Math.cos(latitude)).toFixed(2)} × ${(y * 110574).toFixed(2)} m/pixel`
  }

  function appendRasterMetadata(item) {
    // Bổ sung metadata và thông số kỹ thuật raster vào popup.
    const metadata = item.layer.get('rasterMetadata') || {}
    const technical = metadata.technical_metadata || {}
    const rows = [
      ['Loại dữ liệu', RASTER_TYPE_LABELS[metadata.presentation_type]],
      ['Tên file', metadata.source_filename],
      ['CRS', metadata.crs],
      ['Phạm vi', metadata.bbox?.length === 4 ? metadata.bbox.map((value) => Number(value).toFixed(3)).join(', ') : null],
      ['Kích thước', metadata.width && metadata.height ? `${metadata.width} × ${metadata.height} px` : null],
      ['Độ phân giải', getResolution(metadata)],
      ['Số band', technical.band_count],
      ['Bits / pixel', technical.bits_per_sample],
      ['Kiểu dữ liệu', technical.data_type],
      ['NoData', technical.no_data],
      ['Dung lượng', formatBytes(technical.file_size_bytes)],
      ['Cập nhật', metadata.updated_at ? new Date(metadata.updated_at).toLocaleString('vi-VN') : null],
    ]
    rows.forEach(([label, value]) => {
      // Chỉ thêm dòng metadata khi có giá trị.
      if (value !== null && value !== undefined && value !== '') appendRow(label, value)
    })
  }

  function showFeature(feature, config, coordinate) {
    // Tô sáng đối tượng và hiển thị thuộc tính tại vị trí nhấp.
    highlightSource.clear()
    highlightSource.addFeature(feature.clone())
    popupContent.replaceChildren()

    popupTitle.textContent = config.title
    // Hiển thị toàn bộ thuộc tính trả về, tận dụng nhãn có sẵn nếu có.
    const labels = new Map((config.fields || []).map((field) => [field.id, field.label]))
    const fields = Object.keys(feature.getProperties())
      .filter((name) => name !== feature.getGeometryName())
      .map((name) => ({ id: name, label: labels.get(name) || name }))
    fields.forEach((field) => appendRow(field.label, feature.get(field.id)))
    const [longitude, latitude] = toLonLat(coordinate)
    appendRow('Tọa độ', `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`)

    positionPopup(coordinate)
  }

  function showRaster(properties, item, coordinate) {
    // Hiển thị metadata và giá trị pixel raster tại vị trí nhấp.
    highlightSource.clear()
    popupContent.replaceChildren()
    popupTitle.textContent = item.title
    appendRow('Raster', item.id)
    appendRasterMetadata(item)
    Object.entries(properties).forEach(([name, value]) => appendRow(name, formatDemPixel(item.layer, value)))
    const [longitude, latitude] = toLonLat(coordinate)
    appendRow('Tọa độ', `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`)
    positionPopup(coordinate)
  }

  async function identify(event) {
    lastCoordinate = event.coordinate
    // Tra cứu lớp được chọn tại điểm nhấp, bỏ qua các phản hồi đã lỗi thời.
    const item = getCurrentItem()
    if (!item) {
      refreshLayerOptions()
      clearPopup()
      status.textContent = 'Lớp đã tắt hoặc không còn hiển thị trên bản đồ.'
      return
    }

    const url = item.layer.getSource()?.getFeatureInfoUrl(
      event.coordinate,
      map.getView().getResolution(),
      map.getView().getProjection(),
      { INFO_FORMAT: 'application/json', FEATURE_COUNT: 1, BUFFER: 8 },
    )
    if (!url) {
      clearPopup()
      status.textContent = 'Lớp này không hỗ trợ tra cứu thông tin.'
      return
    }

    const currentRequest = ++requestId
    status.textContent = `Đang tra cứu ${item.title}…`
    try {
      const response = await fetchWms(url)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      if (currentRequest !== requestId || getCurrentItem()?.layer !== item.layer) return

      if (item.kind === 'raster') {
        const properties = data.features?.[0]?.properties
        if (!properties || !Object.keys(properties).length) throw new Error('Không có giá trị pixel tại vị trí này.')
        showRaster(properties, item, event.coordinate)
        status.textContent = `Đang xem giá trị pixel lớp ${item.title}.`
        return
      }

      const collection = await loadVectorFeatures(item.config, data.features || [])
      if (currentRequest !== requestId || getCurrentItem()?.layer !== item.layer) return
      const feature = geoJsonFormat.readFeatures(collection, {
        dataProjection: 'EPSG:4326', featureProjection: map.getView().getProjection(),
      })[0]
      if (!feature?.getGeometry()) {
        clearPopup()
        status.textContent = `Không tìm thấy đối tượng thuộc lớp ${item.title}.`
        return
      }

      showFeature(feature, item.config, event.coordinate)
      status.textContent = `Đang xem thông tin lớp ${item.title}.`
    } catch (error) {
      if (currentRequest !== requestId) return
      clearPopup()
      status.textContent = `Không thể tra cứu thông tin: ${error.message}`
    }
  }

  function getAllMapLayerNodes() {
    // Lấy mọi lớp và nhóm lớp để theo dõi thay đổi hiển thị.
    const nodes = []
    function collect(layer) {
      // Duyệt lớp hiện tại và các lớp con để thu thập danh sách.
      nodes.push(layer)
      layer.getLayers?.().forEach(collect)
    }
    map.getLayers().forEach(collect)
    return nodes
  }

  let lastCoordinate = null
  window.addEventListener('ptn-data-changed', () => {
    clearPopup()
    refreshLayerOptions()
    if (active && lastCoordinate) identify({ coordinate: lastCoordinate })
  })
  closeButton.addEventListener('click', () => {
    lastCoordinate = null
    clearPopup()
  })
  map.on('change:size', () => {
    const coordinate = overlay.getPosition()
    if (coordinate) positionPopup(coordinate)
  })
  map.on('singleclick', (event) => {
    // Tra cứu tại điểm nhấp khi công cụ đang hoạt động.
    if (active) identify(event)
  })
  function updateVisibleLayers() {
    if (!active) return
    // Khi bật/tắt lớp: cập nhật danh sách lớp có thể chọn và giữ lựa chọn hợp lệ.
    const selectedLayerId = layerSelect.value
    const selectedLayerIsVisible = getVisibleItems().some((item) => item.id === selectedLayerId)
    refreshLayerOptions()
    if (!selectedLayerIsVisible) clearPopup()
  }
  getAllMapLayerNodes().forEach((layer) => layer.on(['change:visible', 'change:minResolution', 'change:maxResolution'], updateVisibleLayers))
  map.getView().on('change:resolution', updateVisibleLayers)
  window.addEventListener('ptn-layer-configuration-changed', updateVisibleLayers)
  window.addEventListener('ptn-visible-layers-changed', () => {
    const previous = layerSelect.value
    updateVisibleLayers()
    if (layerSelect.value !== previous || !getCurrentItem()) {
      lastCoordinate = null
      clearPopup()
    }
  })
  typeButtons.forEach((button) => button.addEventListener('click', () => {
    // Khi nhấp chuột: cập nhật danh sách lớp có thể chọn và giữ lựa chọn hợp lệ.
    dataType = button.dataset.popupType
    typeButtons.forEach((item) => item.classList.toggle('active', item === button))
    refreshLayerOptions()
    clearPopup()
    status.textContent = dataType === 'raster'
      ? 'Chọn raster đang bật rồi nhấp bản đồ để đọc giá trị pixel.'
      : 'Chọn lớp rồi nhấp đối tượng trên bản đồ.'
  }))
  refreshLayerOptions()

  return {
    open(kind = dataType) {
      // Mở chức năng tra cứu đối tượng và pixel raster và chuẩn bị trạng thái cần thiết.
      dataType = kind
      panel.dataset.sectionAction = kind + '-identify'
      typeButtons.forEach((button) => button.classList.toggle('active', button.dataset.popupType === kind))
      active = true
      refreshLayerOptions()
      clearPopup()
      status.textContent = kind === 'raster'
        ? 'Chọn raster đang bật rồi nhấp bản đồ để đọc giá trị pixel.'
        : 'Chọn lớp rồi nhấp đối tượng trên bản đồ.'
      panel.classList.add('shown')
      map.getTargetElement().style.cursor = 'help'
    },
    close() {
      lastCoordinate = null
      // Đóng chức năng tra cứu đối tượng và pixel raster và dọn trạng thái tạm liên quan.
      active = false
      requestId += 1
      map.getTargetElement().style.cursor = ''
      panel.classList.remove('shown')
      clearPopup()
    },
  }
}
