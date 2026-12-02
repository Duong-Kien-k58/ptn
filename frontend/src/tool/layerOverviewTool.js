// Xem lớp đang bật bằng WMS và đồng bộ zoom, di chuyển hai chiều.
import Map from 'ol/Map.js'
import View from 'ol/View.js'
import Control from 'ol/control/Control.js'
import { defaults as defaultInteractions } from 'ol/interaction/defaults.js'
import { unByKey } from 'ol/Observable.js'
import TileLayer from 'ol/layer/Tile.js'
import TileWMS from 'ol/source/TileWMS.js'
import { transformExtent } from 'ol/proj.js'
import { loadWmsTile, getEnabledMapLayers } from '../map/map.js'

function validExtent(extent) {
  return Array.isArray(extent) && extent.length === 4 && extent.every(Number.isFinite)
    && extent[0] <= extent[2] && extent[1] <= extent[3]
}

function getLayerExtentFromCapabilities(capabilities, layerName) {
  const names = [layerName, layerName.split(':').at(-1)]
  const child = (element, name) => Array.from(element.children).find((item) => item.localName === name)
  const entry = Array.from(capabilities.getElementsByTagName('*')).find((element) =>
    element.localName === 'Layer' && names.includes(child(element, 'Name')?.textContent.trim()),
  )
  const bounds = entry && child(entry, 'EX_GeographicBoundingBox')
  if (!bounds) return null
  const values = ['westBoundLongitude', 'southBoundLatitude', 'eastBoundLongitude', 'northBoundLatitude']
    .map((name) => child(bounds, name)?.textContent.trim())
  if (values.some((value) => !value)) return null
  const extent = values.map(Number)
  // Mercator không biểu diễn được hai cực; chỉ giới hạn phần chiếu của preview.
  extent[1] = Math.max(-85.05112878, extent[1])
  extent[3] = Math.min(85.05112878, extent[3])
  return validExtent(extent) ? extent : null
}

function copyWmsLayer(layer, revision) {
  const source = layer.getSource()
  const url = source?.getUrls?.()[0] || source?.getUrl?.()
  if (!url || !source.getParams) throw new Error('Lớp không có nguồn WMS để xem tổng quan.')
  return new TileLayer({
    opacity: layer.getOpacity(),
    source: new TileWMS({
      tileLoadFunction: loadWmsTile,
      url,
      // Giữ nguyên style, bộ lọc và cách lấy mẫu; bỏ cache ảnh sau mỗi lần cập nhật.
      params: { ...source.getParams(), TILED: false, _reload: revision },
      serverType: 'geoserver',
      interpolate: source.getInterpolate?.() ?? true,
      transition: 0,
    }),
  })
}

export function createLayerOverviewTool({ map }) {
  const element = document.createElement('section')
  element.className = 'layer-overview-control ol-unselectable ol-control'
  element.setAttribute('aria-label', 'Tổng quan lớp dữ liệu')
  element.innerHTML = `
    <header class="layer-overview-header">
      <div><strong data-overview-title>Tổng quan lớp dữ liệu</strong><small>CHỈ CÁC LỚP ĐANG BẬT</small></div>
      <button type="button" data-overview-close aria-label="Đóng tổng quan" title="Đóng tổng quan">×</button>
    </header>
    <label class="layer-overview-select">Lớp dữ liệu<select data-overview-layer></select></label>
    <div class="layer-overview-viewport">
      <div class="layer-overview-map" data-overview-map></div>
      <div class="layer-overview-empty" data-overview-empty></div>
    </div>
    <div class="layer-overview-actions" role="group" aria-label="Điều khiển tổng quan">
      <button type="button" data-overview-fit title="Căn toàn bộ lớp vừa khung tổng quan">Vừa khung</button>
      <button type="button" data-overview-main title="Đưa bản đồ chính tới toàn bộ lớp">Tới lớp ↗</button>
      <button type="button" data-overview-refresh>Làm mới</button>
    </div>
    <p class="layer-overview-status" data-overview-status role="status" aria-live="polite"></p>
  `
  map.addControl(new Control({ element }))
  const title = element.querySelector('[data-overview-title]')
  const select = element.querySelector('[data-overview-layer]')
  const viewport = element.querySelector('[data-overview-map]')
  const empty = element.querySelector('[data-overview-empty]')
  const status = element.querySelector('[data-overview-status]')
  const fitButton = element.querySelector('[data-overview-fit]')
  const mainButton = element.querySelector('[data-overview-main]')
  const refreshButton = element.querySelector('[data-overview-refresh]')
  const previewMap = new Map({
    target: viewport,
    controls: [],
    interactions: defaultInteractions(),
    view: new View({ projection: map.getView().getProjection(), center: [0, 0], zoom: 2 }),
  })
  const capabilitiesCache = new globalThis.Map()
  const watchedLayers = new WeakSet()
  let activeKind = null
  let selectedLayer = null
  let renderedLayer = null
  let selectedExtent = null
  let updateVersion = 0
  let requestController = null
  let refreshFrame = null
  let needsFit = false
  let revision = Date.now()
  let zoomOffset = 0
  let syncingViews = false
  let zoomReady = false

  function syncZoom(fromOverview) {
    if (syncingViews || !zoomReady || !activeKind || !getActiveLayers().includes(selectedLayer)) return
    const mainView = map.getView()
    const overviewView = previewMap.getView()
    const source = fromOverview ? overviewView : mainView
    const target = fromOverview ? mainView : overviewView
    const sourceZoom = source.getZoom()
    if (!Number.isFinite(sourceZoom)) return
    // Giữ độ chênh zoom sau khi căn lớp, để overview vẫn có phạm vi rộng hơn.
    const targetZoom = target.getConstrainedZoom(sourceZoom + (fromOverview ? zoomOffset : -zoomOffset))
    if (Math.abs(target.getZoom() - targetZoom) < 1e-9) return
    syncingViews = true
    try {
      target.cancelAnimations()
      target.setZoom(targetZoom)
      // Tính lại độ chênh khi một bản đồ đã chạm giới hạn zoom.
      zoomOffset = mainView.getZoom() - overviewView.getZoom()
    } finally {
      syncingViews = false
    }
  }

  function syncCenter(fromOverview) {
    if (syncingViews || !zoomReady || !activeKind || !getActiveLayers().includes(selectedLayer)) return
    const source = fromOverview ? previewMap.getView() : map.getView()
    const target = fromOverview ? map.getView() : previewMap.getView()
    const center = source.getCenter()
    if (!center || !center.every(Number.isFinite)) return
    const targetCenter = target.getCenter()
    if (targetCenter && center.every((value, index) => Math.abs(value - targetCenter[index]) < 1e-7)) return
    // Dùng chung khóa với zoom vì zoom theo con trỏ cũng làm thay đổi tâm bản đồ.
    syncingViews = true
    try {
      target.cancelAnimations()
      target.setCenter(center.slice())
    } finally {
      syncingViews = false
    }
  }

  map.getView().on('change:resolution', () => syncZoom(false))
  previewMap.getView().on('change:resolution', () => syncZoom(true))
  map.getView().on('change:center', () => syncCenter(false))
  previewMap.getView().on('change:center', () => syncCenter(true))

  function setStatus(message, error = false) {
    status.textContent = message
    status.classList.toggle('error', error)
  }

  function getActiveLayers() {
    return getEnabledMapLayers(map).filter((layer) => layer.get('layerKind') === activeKind)
  }

  function isCurrent(layer, version) {
    return activeKind && version === updateVersion && selectedLayer === layer && getActiveLayers().includes(layer)
  }

  function setButtons() {
    const enabled = selectedLayer && getActiveLayers().includes(selectedLayer)
    fitButton.disabled = mainButton.disabled = !enabled || !selectedExtent
    refreshButton.disabled = !enabled
  }

  function fitOverview() {
    if (!selectedExtent || !getActiveLayers().includes(selectedLayer)) return
    previewMap.updateSize()
    const size = previewMap.getSize()
    if (!size || size.some((value) => value <= 0)) return
    // Căn overview riêng, không di chuyển hay zoom bản đồ chính khi mở/đổi lớp.
    syncingViews = true
    try {
      const view = previewMap.getView()
      view.cancelAnimations()
      view.fit(selectedExtent, { size, padding: [14, 14, 14, 14], maxZoom: 14 })
      zoomOffset = map.getView().getZoom() - view.getZoom()
      zoomReady = true
    } finally {
      syncingViews = false
    }
  }

  async function loadExtent(layer, signal) {
    const projection = map.getView().getProjection()
    const metadata = layer.get('rasterMetadata')
    if (layer.get('layerKind') === 'raster' && metadata?.crs && validExtent(metadata.bbox)) {
      try {
        const extent = transformExtent(metadata.bbox, metadata.crs, projection)
        if (validExtent(extent)) return extent
      } catch { /* CRS chưa được đăng ký thì dùng phạm vi WMS do GeoServer công bố. */ }
    }
    const source = layer.getSource()
    const sourceUrl = source?.getUrls?.()[0] || source?.getUrl?.()
    const layerName = source?.getParams?.().LAYERS
    if (!sourceUrl || !layerName) throw new Error('Lớp chưa có thông tin WMS.')
    if (!capabilitiesCache.has(sourceUrl)) {
      const url = new URL(sourceUrl, window.location.origin)
      url.search = new URLSearchParams({ service: 'WMS', version: '1.3.0', request: 'GetCapabilities' })
      const response = await fetch(url, { signal, cache: 'no-store' })
      if (!response.ok) throw new Error(`Không đọc được phạm vi lớp (HTTP ${response.status}).`)
      const xml = new DOMParser().parseFromString(await response.text(), 'text/xml')
      if (xml.getElementsByTagName('parsererror').length) throw new Error('Thông tin phạm vi WMS không hợp lệ.')
      if (signal.aborted) throw new DOMException('Đã hủy', 'AbortError')
      capabilitiesCache.set(sourceUrl, xml)
    }
    const geographic = getLayerExtentFromCapabilities(capabilitiesCache.get(sourceUrl), layerName)
    const extent = geographic && transformExtent(geographic, 'EPSG:4326', projection)
    if (!validExtent(extent)) throw new Error('GeoServer chưa công bố phạm vi hợp lệ của lớp.')
    return extent
  }

  async function updateMap(fit) {
    const version = ++updateVersion
    requestController?.abort()
    const controller = new AbortController()
    requestController = controller
    const layer = selectedLayer
    const previousExtent = selectedExtent
    selectedExtent = null
    previewMap.getLayers().clear()
    setButtons()
    empty.hidden = false
    if (!layer) {
      zoomReady = false
      renderedLayer = null
      empty.textContent = 'Bật một lớp dữ liệu để xem tổng quan.'
      setStatus('Không có lớp phù hợp đang bật.')
      return
    }
    empty.textContent = 'Đang tải tổng quan…'
    setStatus('Đang đọc phạm vi lớp…')
    try {
      const extent = await loadExtent(layer, controller.signal)
      if (!isCurrent(layer, version)) return
      const copied = copyWmsLayer(layer, revision = Math.max(Date.now(), revision + 1))
      let pending = 0
      let failed = false
      let loaded = 0
      const source = copied.getSource()
      source.on('tileloadstart', () => {
        if (!isCurrent(layer, version)) return
        pending += 1
        setStatus('Đang tải ảnh tổng quan…')
      })
      source.on(['tileloadend', 'tileloaderror'], (event) => {
        if (!isCurrent(layer, version)) return
        pending = Math.max(0, pending - 1)
        if (event.type === 'tileloaderror') failed = true
        else loaded += 1
        if (loaded) empty.hidden = true
        if (!pending) {
          if (failed && !loaded) {
            empty.hidden = false
            empty.textContent = 'Không tải được ảnh lớp. Hãy kiểm tra nguồn dữ liệu trên GeoServer.'
          }
          setStatus(failed ? 'Ảnh chưa tải đầy đủ. Bấm Làm mới để thử lại.' : 'Kéo và zoom · Đồng bộ hai chiều.', failed)
        }
      })
      selectedExtent = extent
      renderedLayer = layer
      empty.hidden = true
      previewMap.updateSize()
      if (fit || !previousExtent || extent.some((value, index) => value !== previousExtent[index])) fitOverview()
      previewMap.getLayers().push(copied)
      setButtons()
      setStatus('Đang tải ảnh tổng quan…')
    } catch (error) {
      if (!isCurrent(layer, version) || controller.signal.aborted) return
      empty.textContent = 'Chưa thể hiển thị lớp này.'
      setStatus(error.message, true)
      setButtons()
    }
  }

  function refresh(fit = false) {
    if (!activeKind) return
    const layers = getActiveLayers()
    const previous = selectedLayer
    if (!layers.includes(selectedLayer)) selectedLayer = layers[0] || null
    if (previous !== selectedLayer || renderedLayer !== selectedLayer) zoomReady = false
    title.textContent = activeKind === 'vector' ? 'Tổng quan vector' : 'Tổng quan raster'
    select.replaceChildren(...layers.map((layer, index) => new Option(layer.get('title') || 'Lớp dữ liệu', String(index))))
    if (selectedLayer) select.value = String(layers.indexOf(selectedLayer))
    else select.appendChild(new Option('Không có lớp đang bật', ''))
    select.disabled = !layers.length
    updateMap(fit || previous !== selectedLayer || renderedLayer !== selectedLayer)
  }

  function scheduleRefresh(fit = false) {
    if (!activeKind) return
    needsFit ||= fit
    if (refreshFrame !== null) return
    refreshFrame = requestAnimationFrame(() => {
      refreshFrame = null
      const fit = needsFit
      needsFit = false
      refresh(fit)
    })
  }

  function watchLayer(layer) {
    if (watchedLayers.has(layer)) return
    watchedLayers.add(layer)
    let sourceListener
    function watchSource() {
      if (sourceListener) unByKey(sourceListener)
      sourceListener = layer.getSource()?.on('change', () => {
        if (selectedLayer === layer) scheduleRefresh()
      })
    }
    watchSource()
    layer.on('change:source', () => { watchSource(); if (selectedLayer === layer) scheduleRefresh() })
    layer.on(['change:opacity', 'change:rasterMetadata', 'change:title'], () => {
      if (selectedLayer === layer) scheduleRefresh()
    })
  }

  function close() {
    activeKind = null
    zoomReady = false
    updateVersion += 1
    requestController?.abort()
    if (refreshFrame !== null) cancelAnimationFrame(refreshFrame)
    refreshFrame = null
    needsFit = false
    selectedLayer = renderedLayer = selectedExtent = null
    previewMap.getLayers().clear()
    element.classList.remove('shown')
    document.querySelectorAll('[data-section="vector-overview"], [data-section="raster-overview"]')
      .forEach((button) => button.classList.remove('active', 'opened'))
  }

  function open(kind) {
    if (activeKind === kind && element.classList.contains('shown')) return close()
    activeKind = kind
    element.classList.add('shown')
    previewMap.updateSize()
    getActiveLayers().forEach(watchLayer)
    scheduleRefresh(true)
    document.querySelectorAll('[data-section="vector-overview"], [data-section="raster-overview"]')
      .forEach((button) => button.classList.remove('active', 'opened'))
    document.querySelector(`[data-section="${kind}-overview"]`)?.classList.add('active', 'opened')
  }

  select.addEventListener('change', () => {
    selectedLayer = getActiveLayers()[Number(select.value)] || null
    refresh(true)
  })
  fitButton.addEventListener('click', fitOverview)
  mainButton.addEventListener('click', () => {
    if (!selectedExtent || !getActiveLayers().includes(selectedLayer)) return
    map.updateSize()
    map.getView().fit(selectedExtent, { padding: [48, 48, 48, 48], maxZoom: 16, duration: 300 })
  })
  refreshButton.addEventListener('click', () => { capabilitiesCache.clear(); scheduleRefresh(true) })
  element.querySelector('[data-overview-close]').addEventListener('click', close)
  window.addEventListener('ptn-data-changed', () => { capabilitiesCache.clear(); scheduleRefresh(true) })
  window.addEventListener('ptn-visible-layers-changed', () => {
    getActiveLayers().forEach(watchLayer)
    // Hủy ngay phản hồi cũ khi lớp bị tắt, không đợi đến frame tiếp theo.
    if (activeKind && selectedLayer && !getActiveLayers().includes(selectedLayer)) {
      updateVersion += 1
      requestController?.abort()
      selectedExtent = null
      zoomReady = false
      previewMap.getLayers().clear()
      setButtons()
    }
    scheduleRefresh(true)
  })
  new ResizeObserver(() => {
    previewMap.updateSize()
    if (activeKind) fitOverview()
  }).observe(viewport)
  return { open, close, refresh: () => scheduleRefresh() }
}
