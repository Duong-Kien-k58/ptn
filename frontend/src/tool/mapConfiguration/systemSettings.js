// Cấu hình hành vi trên trình duyệt; không sửa dữ liệu hoặc style GeoServer.
import { fromLonLat } from 'ol/proj.js'
import MouseWheelZoom from 'ol/interaction/MouseWheelZoom.js'
import DoubleClickZoom from 'ol/interaction/DoubleClickZoom.js'
import TileWMS from 'ol/source/TileWMS.js'
import { MAP_LAYER_CONFIGS, loadVectorLayerMetadata, getEnabledMapLayers } from '../../map/map.js'
import { createToolPanel, showToolPanel } from '../panelUtils.js'

export const LAYER_CONFIGURATION_DEFINITIONS = {
  'style-dem': {
    kind: 'dem', title: 'Cấu hình DEM',
    description: 'Thiết lập khoảng zoom để lớp DEM tự hiện hoặc ẩn khi phóng, thu bản đồ.',
  },
  'style-line': {
    kind: 'line', title: 'Cấu hình lớp đường',
    description: 'Thiết lập khoảng zoom để lớp đường tự hiện hoặc ẩn khi phóng, thu bản đồ.',
  },
  'style-point': {
    kind: 'point', title: 'Cấu hình lớp điểm',
    description: 'Thiết lập khoảng zoom để lớp điểm tự hiện hoặc ẩn khi phóng, thu bản đồ.',
  },
  'style-polygon': {
    kind: 'polygon', title: 'Cấu hình lớp vùng',
    description: 'Thiết lập khoảng zoom để lớp vùng tự hiện hoặc ẩn khi phóng, thu bản đồ.',
  },
  'style-satellite': {
    kind: 'satellite', title: 'Cấu hình ảnh vệ tinh',
    description: 'Thiết lập khoảng zoom để ảnh vệ tinh tự hiện hoặc ẩn khi phóng, thu bản đồ.',
  },
  'style-thematic': {
    kind: 'thematic', title: 'Cấu hình lớp chuyên đề',
    description: 'Thiết lập khoảng zoom để lớp chuyên đề tự hiện hoặc ẩn khi phóng, thu bản đồ.',
  },
}

const STORAGE_KEY = 'ptn_configuration_v2'
const DEFAULTS = {
  system: { longitude: 106.2, latitude: 16.2, zoom: 7, minZoom: 1, maxZoom: 30, wheel: true, doubleClick: true, refresh: '0' },
  point: { enabled: false, minZoom: 1, maxZoom: 30 },
  line: { enabled: false, minZoom: 1, maxZoom: 30 },
  polygon: { enabled: false, minZoom: 1, maxZoom: 30 },
  thematic: { enabled: false, minZoom: 1, maxZoom: 30 },
  satellite: { interpolation: 'linear', transition: '0' },
  dem: { sourceUnit: 'm', displayUnit: 'm', precision: 2, noData: '' },
}
const ZOOM_KINDS = ['point', 'line', 'polygon', 'thematic', 'satellite', 'dem']
const runtimes = new WeakMap()
const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
const plain = (value) => value && typeof value === 'object' && !Array.isArray(value)

function normalize(kind, value) {
  const defaults = DEFAULTS[kind]
  const result = structuredClone(defaults)
  if (!plain(value)) return result
  for (const [key, fallback] of Object.entries(defaults)) {
    const item = value[key]
    if (typeof fallback === 'number' && typeof item === 'number' && Number.isFinite(item)) result[key] = item
    else if (typeof fallback === 'boolean' && typeof item === 'boolean') result[key] = item
    else if (typeof fallback === 'string' && typeof item === 'string') result[key] = item
  }
  if (own(result, 'precision')) result.precision = Math.max(0, Math.min(8, Math.round(result.precision)))
  const choices = { order: ['latlon', 'lonlat'], interpolation: ['linear', 'nearest'], transition: ['0', '150', '300', '500'], refresh: ['0', '30', '60', '300'], sourceUnit: ['m', 'ft'], displayUnit: ['m', 'ft'] }
  if (kind === 'line') choices.unit = ['m', 'km']
  if (kind === 'polygon') choices.unit = ['m2', 'ha', 'km2']
  for (const [key, options] of Object.entries(choices)) {
    if (own(result, key) && !options.includes(result[key])) result[key] = defaults[key]
  }
  if (kind === 'system') {
    result.longitude = Math.max(-180, Math.min(180, result.longitude))
    result.latitude = Math.max(-85, Math.min(85, result.latitude))
    result.minZoom = Math.max(1, Math.min(30, result.minZoom))
    result.maxZoom = Math.max(result.minZoom, Math.min(30, result.maxZoom))
    result.zoom = Math.max(result.minZoom, Math.min(result.maxZoom, result.zoom))
  }
  if (kind === 'dem' && result.noData.trim() && !Number.isFinite(Number(result.noData))) result.noData = ''
  if (['point', 'line', 'polygon', 'thematic'].includes(kind)) {
    result.minZoom = Math.max(0, Math.min(30, result.minZoom))
    result.maxZoom = Math.max(result.minZoom, Math.min(30, result.maxZoom))
  }
  return result
}

function layerKey(layer) {
  return layer.get('configId') ? 'vector:' + layer.get('configId') : 'raster:' + layer.get('rasterName')
}
function layersIn(context) {
  return [...context.thematicGroups, context.rasterGroup].flatMap((group) => group.getLayers().getArray())
}
function matches(layer, kind) {
  const config = MAP_LAYER_CONFIGS.find((item) => item.id === layer.get('configId'))
  if (kind === 'thematic') return Boolean(config)
  if (['point', 'line', 'polygon'].includes(kind)) return config?.type === { point: 'Point', line: 'LineString', polygon: 'Polygon' }[kind]
  return layer.get('rasterMetadata')?.presentation_type === kind
}
function applySampling(layer, value) {
  const source = layer.getSource()
  if (!(source instanceof TileWMS)) return
  const marker = value.interpolation + ':' + value.transition
  if (layer.get('ptnSampling') === marker && layer.get('ptnSamplingSource') === source) return
  layer.setSource(new TileWMS({
    urls: source.getUrls(), params: { ...source.getParams() },
    projection: source.getProjection(), tileGrid: source.getTileGrid(),
    tileLoadFunction: source.getTileLoadFunction(), serverType: 'geoserver',
    crossOrigin: source.crossOrigin, interpolate: value.interpolation === 'linear',
    transition: Number(value.transition),
  }))
  layer.set('ptnSampling', marker)
  layer.set('ptnSamplingSource', layer.getSource())
}
// Tính cả hai đầu khoảng; bù sai số số thực rất nhỏ ở đầu thu nhỏ.
export function applyLayerZoomRange(layer, view, value) {
  layer.setMinResolution(value.enabled ? view.getResolutionForZoom(value.maxZoom) : 0)
  layer.setMaxResolution(value.enabled ? view.getResolutionForZoom(value.minZoom) * (1 + 1e-12) : Infinity)
}
function runtime(context) {
  if (runtimes.has(context.map)) return runtimes.get(context.map)
  let saved = {}
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY))
    if (plain(parsed)) saved = parsed
  } catch { }
  let session = structuredClone(saved)
  let refreshTimer
  const get = (kind, layer) => normalize(ZOOM_KINDS.includes(kind) ? 'point' : kind,
    kind === 'system' ? session.system : session.layers?.[layerKey(layer)]?.[ZOOM_KINDS.includes(kind) ? 'visibility' : kind])
  function restoreLayers() {
    for (const layer of layersIn(context)) {
      const profiles = {}
      if (layer.get('configId') || layer.get('rasterName')) {
        profiles.visibility = get('thematic', layer)
        applyLayerZoomRange(layer, context.map.getView(), profiles.visibility)
      }
      for (const kind of ['satellite', 'dem']) {
        // Giữ các thiết lập đọc pixel/nội suy đã lưu trước khi chuyển giao diện sang khoảng zoom.
        if (matches(layer, kind)) profiles[kind] = normalize(kind, session.layers?.[layerKey(layer)]?.[kind])
      }
      layer.set('ptnConfiguration', profiles)
      if (profiles.satellite) applySampling(layer, profiles.satellite)
      else if (layer.get('ptnSampling')) applySampling(layer, DEFAULTS.satellite)
    }
  }
  function applySystem() {
    const value = get('system')
    const view = context.map.getView()
    view.cancelAnimations()
    view.setMinZoom(1)
    view.setMaxZoom(value.maxZoom)
    view.setMinZoom(value.minZoom)
    const center = fromLonLat([value.longitude, value.latitude], view.getProjection())
    context.map.set('ptnDefaultView', { center, zoom: value.zoom })
    view.setCenter(center)
    view.setZoom(value.zoom)
    context.map.getInteractions().forEach((interaction) => {
      if (interaction instanceof MouseWheelZoom) interaction.setActive(value.wheel)
      if (interaction instanceof DoubleClickZoom) interaction.setActive(value.doubleClick)
    })
    clearInterval(refreshTimer)
    if (Number(value.refresh)) refreshTimer = setInterval(() => {
      if (document.hidden) return
      for (const group of [...context.thematicGroups, context.rasterGroup]) {
        if (!group.getVisible()) continue
        group.getLayers().forEach((layer) => {
          if (layer.getVisible()) layer.getSource()?.refresh()
        })
      }
    }, Number(value.refresh) * 1000)
  }
  function update(kind, layer, value, persist) {
    const put = (state) => {
      if (kind === 'system') return { ...state, system: value }
      const key = layerKey(layer)
      return { ...state, layers: { ...state.layers, [key]: { ...state.layers?.[key], [ZOOM_KINDS.includes(kind) ? 'visibility' : kind]: value } } }
    }
    // Chỉ lưu mục đang sửa, không lưu ké thay đổi Áp dụng ở panel khác.
    if (persist) {
      const next = put(saved)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      saved = next
    }
    session = put(session)
    if (kind === 'system') applySystem()
    else restoreLayers()
    window.dispatchEvent(new CustomEvent('ptn-layer-configuration-changed', { detail: { kind, layer } }))
  }
  const result = { get, update, restoreLayers }
  runtimes.set(context.map, result)
  applySystem()
  restoreLayers()
  window.addEventListener('pagehide', () => clearInterval(refreshTimer), { once: true })
  return result
}
function addControl(container, labelText, name, value, options = {}) {
  const label = document.createElement('label')
  const input = document.createElement(options.choices ? 'select' : 'input')
  input.name = name
  if (options.choices) {
    for (const [id, title] of options.choices) input.add(new Option(title, id))
    input.value = value
  } else {
    input.type = options.type || 'text'
    if (input.type === 'checkbox') {
      input.checked = Boolean(value)
      label.className = 'tool-option'
    } else input.value = value ?? ''
    for (const key of ['min', 'max', 'step', 'maxLength']) if (options[key] !== undefined) input[key] = options[key]
    input.required = Boolean(options.required)
  }
  if (input.type === 'checkbox') label.append(input, document.createTextNode(labelText))
  else label.append(document.createTextNode(labelText), input)
  container.append(label)
  return input
}

export function createLayerConfigurationTool(context, definition) {
  const { kind, title, description } = definition
  const section = kind === 'system' ? 'system-config' : 'style-' + kind
  const state = runtime(context)
  const panel = createToolPanel({
    id: section + '-panel', title,
    content: `<p class="tool-hint" data-purpose></p>
      <form><div data-layer></div><div class="settings-grid" data-fields></div>
        <div class="configuration-footer">
          <p class="tool-hint">Áp dụng cho phiên hiện tại. Lưu để dùng lại trên trình duyệt này.</p>
          <p role="status" class="tool-hint" data-status></p>
          <div class="settings-actions">
            <button type="button" data-apply>Áp dụng</button>
            <button type="submit">Lưu cấu hình</button>
            <button type="button" data-reset>Mặc định</button>
          </div>
        </div>
      </form>`,
  })
  panel.dataset.sectionAction = section
  if (ZOOM_KINDS.includes(kind)) panel.classList.add('zoom-configuration-panel')
  if (kind !== 'system') panel.style.width = 'min(430px, calc(100vw - 88px))'
  else panel.querySelector('.settings-actions').prepend(panel.querySelector('[data-reset]'))
  panel.querySelector('[data-purpose]').textContent = description
  const form = panel.querySelector('form')
  const fields = panel.querySelector('[data-fields]')
  const status = panel.querySelector('[data-status]')
  let selected = ''
  let available = []
  let generation = 0
  const controls = {}
  const currentLayer = () => available.find((layer) => layerKey(layer) === selected && getEnabledMapLayers(context.map).includes(layer) && matches(layer, kind))
  function renderFields() {
    fields.replaceChildren()
    for (const key of Object.keys(controls)) delete controls[key]
    const layer = currentLayer()
    form.querySelectorAll('button').forEach((button) => button.disabled = kind !== 'system' && !layer)
    if (kind !== 'system' && !layer) return
    const value = state.get(kind, layer)
    let target = fields
    const add = (label, key, options) => controls[key] = addControl(target, label, key, value[key], options)
    if (kind === 'system') {
      // Gom các trường liên quan, giữ nguyên tên điều khiển và luồng lưu cấu hình.
      function group(title) {
        const fieldset = document.createElement('fieldset')
        fieldset.className = 'system-settings-group'
        const legend = document.createElement('legend')
        legend.textContent = title
        fieldset.append(legend)
        fields.append(fieldset)
        return fieldset
      }
      const viewGroup = group('Khung nhìn khởi động')
      target = document.createElement('div')
      target.className = 'system-settings-coordinates'
      viewGroup.append(target)
      add('Kinh độ khởi động (°)', 'longitude', { type: 'number', min: -180, max: 180, step: 'any', required: true })
      add('Vĩ độ khởi động (°)', 'latitude', { type: 'number', min: -85, max: 85, step: 'any', required: true })
      target = document.createElement('div')
      target.className = 'system-settings-zoom'
      viewGroup.append(target)
      for (const [key, label] of [['minZoom', 'Zoom nhỏ nhất'], ['zoom', 'Zoom khởi động'], ['maxZoom', 'Zoom lớn nhất']]) add(label, key, { type: 'number', min: 1, max: 30, step: 1, required: true })
      target = group('Thao tác bản đồ')
      add('Cho phép zoom bằng con lăn', 'wheel', { type: 'checkbox' })
      add('Cho phép zoom bằng nhấp đúp', 'doubleClick', { type: 'checkbox' })
      target = group('Làm mới dữ liệu')
      add('Tự làm mới WMS đang bật', 'refresh', { choices: [['0', 'Tắt'], ['30', '30 giây'], ['60', '1 phút'], ['300', '5 phút']] })
    } else if (ZOOM_KINDS.includes(kind)) {
      const mode = addControl(fields, 'Phạm vi hiển thị', 'mode', value.enabled ? 'range' : 'all', {
        choices: [['all', 'Hiện ở mọi mức zoom'], ['range', 'Chỉ hiện trong khoảng zoom']],
      })
      mode.closest('label').className = 'zoom-configuration-wide'
      controls.enabled = mode
      const range = document.createElement('div')
      range.className = 'zoom-configuration-range zoom-configuration-wide'
      fields.append(range)
      target = range
      add('Hiện từ mức zoom', 'minZoom', { type: 'number', min: 0, max: 30, step: 'any', required: true })
      add('Ẩn khi vượt mức zoom', 'maxZoom', { type: 'number', min: 0, max: 30, step: 'any', required: true })
      for (const [key, label] of [['minZoom', 'Lấy zoom hiện tại làm mức bắt đầu'], ['maxZoom', 'Lấy zoom hiện tại làm mức kết thúc']]) {
        const button = document.createElement('button')
        button.type = 'button'
        button.className = 'zoom-configuration-pick'
        button.textContent = 'Lấy zoom hiện tại'
        button.setAttribute('aria-label', label)
        const labelElement = controls[key].closest('label')
        const cell = document.createElement('div')
        cell.className = 'zoom-configuration-field'
        labelElement.replaceWith(cell)
        cell.append(labelElement, button)
        button.addEventListener('click', () => {
          controls[key].value = Number(context.map.getView().getZoom().toFixed(2))
          status.textContent = 'Đã lấy zoom hiện tại. Bấm Áp dụng hoặc Lưu cấu hình.'
        })
      }
      const hint = document.createElement('p')
      hint.className = 'tool-hint zoom-configuration-wide'
      hint.textContent = 'Zoom tăng khi phóng lớn. Lớp hiện ở cả hai mức giới hạn và tự ẩn ngoài khoảng; trạng thái bật/tắt lớp vẫn được giữ.'
      fields.append(hint)
      const live = document.createElement('p')
      live.className = 'zoom-configuration-live zoom-configuration-wide'
      live.dataset.zoomLive = ''
      live.setAttribute('aria-live', 'polite')
      fields.append(live)
      const zoomTo = document.createElement('button')
      zoomTo.type = 'button'
      zoomTo.className = 'zoom-configuration-wide'
      zoomTo.textContent = 'Đưa bản đồ tới mức zoom hiển thị'
      fields.append(zoomTo)
      zoomTo.addEventListener('click', () => {
        const applied = state.get(kind, layer)
        const view = context.map.getView()
        const lower = Math.max(view.getMinZoom(), applied.enabled ? applied.minZoom : view.getMinZoom())
        const upper = Math.min(view.getMaxZoom(), applied.enabled ? applied.maxZoom : view.getMaxZoom())
        if (lower > upper) {
          status.textContent = 'Khoảng zoom của lớp nằm ngoài giới hạn zoom hệ thống.'
          return
        }
        view.animate({ zoom: Math.max(lower, Math.min(upper, view.getZoom())), duration: 250 })
      })
      const updateMode = () => {
        const limited = mode.value === 'range'
        controls.minZoom.disabled = !limited
        controls.maxZoom.disabled = !limited
        range.querySelectorAll('button').forEach((button) => button.disabled = !limited)
        range.hidden = !limited
      }
      mode.addEventListener('change', updateMode)
      updateMode()
      updateZoomStatus()
    }
  }
  function updateZoomStatus() {
    const live = fields.querySelector('[data-zoom-live]')
    const layer = currentLayer()
    if (!live || !layer) return
    const zoom = context.map.getView().getZoom()
    const applied = state.get(kind, layer)
    const inside = !applied.enabled || (zoom >= applied.minZoom - 1e-10 && zoom <= applied.maxZoom + 1e-10)
    const group = [...context.thematicGroups, context.rasterGroup].find((item) => item.getLayers().getArray().includes(layer))
    live.textContent = 'Zoom hiện tại: ' + zoom.toFixed(2) + ' · ' + (!layer.getVisible() || !group?.getVisible()
      ? 'Lớp hoặc nhóm lớp đang tắt.'
      : inside ? 'Trong khoảng hiển thị.' : 'Đang ẩn do ngoài khoảng zoom.')
  }
  context.map.getView().on('change:resolution', () => { if (panel.classList.contains('shown')) updateZoomStatus() })
  context.map.on('rendercomplete', () => { if (panel.classList.contains('shown')) updateZoomStatus() })
  async function open() {
    const token = ++generation
    status.textContent = 'Đang đọc cấu hình…'
    form.querySelectorAll('button').forEach((button) => button.disabled = true)
    showToolPanel(panel)
    try {
      let failedMetadata = 0
      if (['point', 'line', 'polygon', 'thematic'].includes(kind)) {
        const ids = new Set(getEnabledMapLayers(context.map).map((layer) => layer.get('configId')))
        const results = await Promise.allSettled(MAP_LAYER_CONFIGS.filter((config) => ids.has(config.id)).map(loadVectorLayerMetadata))
        failedMetadata = results.filter((result) => result.status === 'rejected').length
      }
      if (token !== generation || !panel.classList.contains('shown')) return
      state.restoreLayers()
      available = getEnabledMapLayers(context.map).filter((layer) => matches(layer, kind))
      const holder = panel.querySelector('[data-layer]')
      holder.replaceChildren()
      if (kind !== 'system') {
        const select = addControl(holder, 'Lớp dữ liệu', 'layer', selected, { choices: available.length ? available.map((layer) => [layerKey(layer), layer.get('title') || layerKey(layer)]) : [['', 'Hãy bật lớp phù hợp']] })
        if (!available.some((layer) => layerKey(layer) === selected)) selected = available[0] ? layerKey(available[0]) : ''
        select.value = selected
        select.disabled = !available.length
        select.addEventListener('change', () => { selected = select.value; status.textContent = ''; renderFields() })
      }
      renderFields()
      status.textContent = kind === 'system' ? '' : available.length ? 'Sẵn sàng cấu hình.' : 'Chưa có lớp dữ liệu thuộc loại này.'
      if (failedMetadata) status.textContent += ' Chưa đọc được cấu trúc ' + failedMetadata + ' lớp; đang dùng thông tin có sẵn. Mở lại để thử lại.'
    } catch (error) { status.textContent = 'Không thể đọc cấu hình: ' + error.message }
  }
  function submit(persist) {
    if (!form.reportValidity()) return
    try {
      const layer = currentLayer()
      if (kind !== 'system' && !layer) throw new Error('Chọn lớp dữ liệu trước.')
      let value
      value = Object.fromEntries(Object.entries(controls).map(([key, input]) => [
        key, key === 'enabled' && ZOOM_KINDS.includes(kind) ? input.value === 'range'
          : input.type === 'checkbox' ? input.checked
          : input.type === 'number' && key !== 'noData' ? Number(input.value) : input.value,
      ]))
      if (ZOOM_KINDS.includes(kind) && value.enabled && value.minZoom > value.maxZoom) throw new Error('Mức zoom bắt đầu phải nhỏ hơn hoặc bằng mức zoom kết thúc.')
      if (kind === 'system' && (value.minZoom > value.maxZoom || value.zoom < value.minZoom || value.zoom > value.maxZoom)) throw new Error('Zoom khởi động phải nằm giữa zoom nhỏ nhất và lớn nhất.')
      state.update(kind, layer, normalize(ZOOM_KINDS.includes(kind) ? 'point' : kind, value), persist)
      updateZoomStatus()
      status.textContent = persist ? 'Đã áp dụng và lưu cấu hình trên trình duyệt này.' : 'Đã áp dụng cho phiên hiện tại.'
    } catch (error) { status.textContent = 'Chưa áp dụng: ' + error.message }
  }
  form.addEventListener('submit', (event) => { event.preventDefault(); submit(true) })
  panel.querySelector('[data-apply]').addEventListener('click', () => submit(false))
  panel.querySelector('[data-reset]').addEventListener('click', () => {
    try {
      if (kind !== 'system' && !currentLayer()) return
      state.update(kind, currentLayer(), structuredClone(DEFAULTS[ZOOM_KINDS.includes(kind) ? 'point' : kind]), false)
      renderFields()
      status.textContent = 'Đã áp dụng mặc định. Bấm Lưu cấu hình nếu muốn giữ cho lần sau.'
    } catch (error) { status.textContent = error.message }
  })
  function close() { generation += 1; panel.classList.remove('shown') }
  window.addEventListener('ptn-visible-layers-changed', () => {
    if (kind !== 'system' && panel.classList.contains('shown')) open()
  })
  document.addEventListener('ptn-tool-activate', (event) => { if (event.detail?.name !== section) close() })
  return { open, close, restoreLayers: state.restoreLayers }
}
export function createSystemSettings(context) {
  return createLayerConfigurationTool(context, {
    kind: 'system', title: 'Cấu hình hệ thống',
    description: 'Thiết lập khung nhìn, thao tác bản đồ và chu kỳ làm mới dữ liệu.',
  })
}
export function formatDemPixel(layer, raw) {
  if (layer?.get('rasterMetadata')?.presentation_type !== 'dem') return raw
  const value = normalize('dem', layer.get('ptnConfiguration')?.dem)
  const metadataNoData = layer.get('rasterMetadata')?.technical_metadata?.no_data
  const noData = value.noData.trim() ? Number(value.noData) : metadataNoData
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(Number(raw))
    || (noData !== null && noData !== undefined && noData !== '' && Number(raw) === Number(noData))) return 'Không có dữ liệu (NoData)'
  const metres = Number(raw) * (value.sourceUnit === 'ft' ? 0.3048 : 1)
  return (metres / (value.displayUnit === 'ft' ? 0.3048 : 1)).toFixed(value.precision) + ' ' + value.displayUnit
}
