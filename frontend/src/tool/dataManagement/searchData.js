// Nhóm 1: tìm thông tin thuộc tính qua WFS; không ghi dữ liệu.
import GeoJSON from 'ol/format/GeoJSON.js'
import VectorLayer from 'ol/layer/Vector.js'
import VectorSource from 'ol/source/Vector.js'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style.js'
import { GEOSERVER_CONFIG, MAP_LAYER_CONFIGS, getEnabledMapLayers } from '../../map/map.js'

// So khớp không phân biệt chữ hoa/thường và dấu tiếng Việt.
function normalizeSearchText(value) {
  // Chuẩn hóa văn bản để tìm kiếm không phân biệt dấu và chữ hoa/thường.
  return String(value ?? '')
    .toLocaleLowerCase('vi-VN')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
}

const SEARCH_PAGE_SIZE = 30

function getWfsUrl(layer) {
  // Dựng URL WFS để tra cứu thuộc tính của lớp được chọn.
  const url = new URL(GEOSERVER_CONFIG.wfsUrl, window.location.origin)
  url.search = new URLSearchParams({
    service: 'WFS', version: '1.0.0', request: 'GetFeature',
    typeName: `${GEOSERVER_CONFIG.workspace}:${layer.id}`,
    outputFormat: 'application/json',
  })
  return url
}

export function createDataSearchTool({ map }) {
  const panel = document.querySelector('[data-header-search]')
  const input = panel.querySelector('[data-search-input]')
  const searchButton = panel.querySelector('[data-search-button]')
  const result = panel.querySelector('[data-search-result]')
  const format = new GeoJSON()
  const schemaCache = new Map()
  let pages = []
  let currentKeyword = ''
  let highlight = null
  let requestController = null
  let searchTimer
  let selectedIndex = -1

  function availableLayers() {
    const ids = new Set(getEnabledMapLayers(map).map((layer) => layer.get('configId')))
    return MAP_LAYER_CONFIGS.filter((layer) => ids.has(layer.id))
  }

  function showResults() {
    result.hidden = false
    input.setAttribute('aria-expanded', 'true')
  }

  function hideResults() {
    result.hidden = true
    input.setAttribute('aria-expanded', 'false')
  }

  function cancelSearch() {
    clearTimeout(searchTimer)
    requestController?.abort()
    requestController = null
    searchButton.disabled = false
  }

  function clearHighlight() {
    // Gỡ lớp hoặc đối tượng tô sáng tạm của công cụ.
    if (highlight) map.removeLayer(highlight)
    highlight = null
  }

  async function loadFields(layer, signal) {
    if (schemaCache.has(layer.id)) return schemaCache.get(layer.id)
    const url = getWfsUrl(layer)
    url.searchParams.set('request', 'DescribeFeatureType')
    const response = await fetch(url, { signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`${layer.title}: HTTP ${response.status}`)
    const schema = await response.json()
    const fields = schema.featureTypes?.[0]?.properties
      ?.filter(field => !field.type?.startsWith('gml:'))
      .map(field => field.name)
    if (!fields?.length) throw new Error(`Không đọc được thuộc tính lớp ${layer.title}.`)
    schemaCache.set(layer.id, fields)
    return fields
  }

  async function loadPage(page, keyword, signal) {
    const fields = await loadFields(page.layer, signal)
    // Chỉ tên trường từ schema được dùng làm định danh; từ khóa là literal ECQL.
    const attributes = fields.map(name => `"${name.replaceAll('"', '""')}"`)
    const text = `Concatenate(${attributes.join(", ' ', ")})`
    const normalized = `strReplace(strToLowerCase(strStripAccents(${text})), 'đ', 'd', true)`
    const value = normalizeSearchText(keyword).replaceAll("'", "''")
    const filter = normalizeSearchText(page.layer.title).includes(normalizeSearchText(keyword))
      ? 'INCLUDE' : `strIndexOf(${normalized}, '${value}') >= 0`
    const url = getWfsUrl(page.layer)
    url.searchParams.set('version', '2.0.0')
    url.searchParams.set('propertyName', fields.join(','))
    url.searchParams.set('CQL_FILTER', filter)
    url.searchParams.set('startIndex', String(page.offset))
    // Một đối tượng dư để biết còn trang tiếp; lọc được áp dụng trước phân trang.
    url.searchParams.set('count', String(SEARCH_PAGE_SIZE + 1))
    const response = await fetch(url, { signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`${page.layer.title}: HTTP ${response.status}`)
    const collection = await response.json()
    if (!Array.isArray(collection.features)) throw new Error(`${page.layer.title}: WFS không trả danh sách đối tượng.`)
    const features = format.readFeatures(collection, {
      featureProjection: map.getView().getProjection(), dataProjection: 'EPSG:4326',
    })
    return {
      items: features.slice(0, SEARCH_PAGE_SIZE).map(feature => ({ feature, layer: page.layer })),
      offset: page.offset + Math.min(features.length, SEARCH_PAGE_SIZE),
      hasMore: features.length > SEARCH_PAGE_SIZE,
    }
  }

  async function zoomTo(item, signal) {
    if (!availableLayers().includes(item.layer)) throw new Error('Lớp đã tắt. Hãy bật lớp trước khi thao tác.')
    // Đọc hình học khi cần, tô sáng và đưa bản đồ tới kết quả tìm kiếm.
    if (!item.feature.getGeometry()) {
      const url = getWfsUrl(item.layer)
      url.searchParams.set('featureID', item.feature.getId())
      url.searchParams.set('maxFeatures', '1')
      url.searchParams.set('srsName', 'EPSG:4326')
      const response = await fetch(url, { signal, cache: 'no-store' })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const collection = await response.json()
      const features = format.readFeatures(collection, {
        dataProjection: 'EPSG:4326',
        featureProjection: map.getView().getProjection(),
      })
      if (!features.length) throw new Error('Đối tượng không còn tồn tại. Hãy tìm kiếm lại.')
      item.feature = features[0]
    }
    if (signal?.aborted || !availableLayers().includes(item.layer)) return
    const geometry = item.feature.getGeometry()
    if (!geometry) return
    clearHighlight()
    highlight = new VectorLayer({
      source: new VectorSource({ features: [item.feature.clone()] }), zIndex: 9999,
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
    map.addLayer(highlight)
    if (geometry.getType().includes('Point')) {
      map.getView().animate({ center: geometry.getFirstCoordinate(), zoom: 14, duration: 350 })
    } else {
      map.getView().fit(geometry.getExtent(), { padding: [80, 80, 80, 80], maxZoom: 15, duration: 350 })
    }
  }

  function render(items, append = false) {
    // Dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
    if (!append) result.replaceChildren()
    selectedIndex = -1
    if (!items.length && !append) {
      result.textContent = 'Không tìm thấy đối tượng phù hợp.'
      return
    }
    items.forEach((item) => {
      const properties = item.feature.getProperties()
      delete properties.geometry
      // Ưu tiên tên và mã thay vì các cột kỹ thuật đứng đầu schema.
      const displayFields = Object.keys(properties)
        .filter(name => /^(ten|name|title|ma_|code|tinhly|td$)/i.test(name))
        .sort((left, right) => Number(right === 'ten25k') - Number(left === 'ten25k'))
      const previewValues = (displayFields.length ? displayFields.map(name => properties[name]) : Object.values(properties))
        .filter(value => value !== null && value !== '')
        .slice(0, 3)
      const text = previewValues.join(' · ') || item.layer.title
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'data-result-item'
      const title = document.createElement('strong')
      title.textContent = text
      const description = document.createElement('small')
      description.textContent = item.layer.title
      button.append(title, description)
      button.addEventListener('click', () => {
        // Định vị kết quả được chọn và thông báo nếu yêu cầu lỗi.
        cancelSearch()
        const controller = new AbortController()
        requestController = controller
        zoomTo(item, controller.signal).then(() => {
          if (controller.signal.aborted) return
          input.value = text
          hideResults()
        }).catch((error) => {
          if (controller.signal.aborted) return
          showResults()
          result.textContent = `Không thể định vị: ${error.message}`
        })
      })
      result.appendChild(button)
    })
  }

  function activateSearch() {
    document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: 'data-search' } }))
  }

  async function search(append = false) {
    cancelSearch()
    const keyword = append ? currentKeyword : input.value.trim()
    showResults()
    if (keyword.length < 2) {
      result.textContent = 'Nhập ít nhất 2 ký tự để tìm kiếm trên các lớp đang bật.'
      return
    }
    activateSearch()
    const controller = new AbortController()
    requestController = controller
    searchButton.disabled = true
    if (!append) {
      currentKeyword = keyword
      pages = availableLayers().map(layer => ({ layer, offset: 0, hasMore: true }))
      if (!pages.length) {
        result.textContent = 'Hãy bật ít nhất một lớp vector để tìm kiếm.'
        searchButton.disabled = false
        return
      }
      result.textContent = 'Đang tìm kiếm trên các lớp đang bật…'
    }
    result.querySelectorAll('[data-search-more], [data-search-note]').forEach(element => element.remove())
    const pending = pages.filter(page => page.hasMore)
    try {
      const loaded = await Promise.allSettled(pending.map(page => loadPage(page, keyword, controller.signal)))
      if (controller.signal.aborted) return
      const items = []
      const failures = []
      loaded.forEach((entry, index) => {
        if (entry.status === 'fulfilled') {
          Object.assign(pending[index], { offset: entry.value.offset, hasMore: entry.value.hasMore })
          items.push(...entry.value.items)
        } else failures.push(pending[index].layer.title)
      })
      render(items, append)
      const note = document.createElement('p')
      note.dataset.searchNote = ''
      note.textContent = failures.length
        ? `Chưa tra cứu được: ${failures.join(', ')}. Bấm Xem thêm / Thử lại để tải lại các lớp này.`
        : 'Đã tìm trên các lớp vector đang bật.'
      result.append(note)
      if (pages.some(page => page.hasMore)) {
        const more = document.createElement('button')
        more.type = 'button'
        more.dataset.searchMore = ''
        more.textContent = failures.length ? 'Xem thêm / Thử lại' : 'Xem thêm kết quả'
        more.addEventListener('click', () => search(true))
        result.append(more)
      }
    } catch (error) {
      if (!controller.signal.aborted) result.textContent = `Không thể lấy dữ liệu WFS: ${error.message}`
    } finally {
      if (requestController === controller) searchButton.disabled = false
    }
  }

  panel.addEventListener('submit', event => {
    event.preventDefault()
    search()
  })
  input.addEventListener('input', () => {
    cancelSearch()
    clearHighlight()
    if (input.value.trim().length < 2) {
      hideResults()
      return
    }
    result.textContent = 'Đang tìm kiếm…'
    showResults()
    searchTimer = setTimeout(() => search(), 350)
  })
  document.addEventListener('pointerdown', event => {
    if (!panel.contains(event.target)) {
      cancelSearch()
      hideResults()
    }
  })

  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      cancelSearch()
      hideResults()
      return
    }
    const buttons = [...result.querySelectorAll('button')]
    if (!result.hidden && buttons.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      selectedIndex = (selectedIndex + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons.forEach((button, index) => button.classList.toggle('selected', index === selectedIndex))
      buttons[selectedIndex].focus()
    }
  })
  result.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      cancelSearch()
      hideResults()
      input.focus()
    }
    const buttons = [...result.querySelectorAll('button')]
    if (buttons.length && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      selectedIndex = (buttons.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons[selectedIndex].focus()
    }
  })
  window.addEventListener('ptn-data-changed', () => {
    const wasVisible = !result.hidden
    cancelSearch()
    schemaCache.clear()
    pages = []
    hideResults()
    clearHighlight()
    if (wasVisible && input.value.trim().length >= 2) search()
  })
  window.addEventListener('ptn-visible-layers-changed', () => {
    const wasVisible = !result.hidden
    cancelSearch()
    pages = []
    clearHighlight()
    result.replaceChildren()
    if (wasVisible && input.value.trim().length >= 2) search()
    else hideResults()
  })
  return {
    open() {
      // Mở chức năng tìm kiếm thông tin thuộc tính và chuẩn bị trạng thái cần thiết.
      activateSearch()
      input.focus()
      input.select()
      if (input.value.trim().length >= 2) search()
      else {
        result.textContent = 'Nhập ít nhất 2 ký tự để tìm kiếm trên các lớp đang bật.'
        showResults()
      }
    },
    close() {
      // Đóng chức năng tìm kiếm thông tin thuộc tính và dọn trạng thái tạm liên quan.
      // Không để yêu cầu cũ tiếp tục tải dữ liệu khi người dùng chuyển công cụ.
      cancelSearch()
      hideResults()
      clearHighlight()
    },
    refresh() {
      // Làm mới dữ liệu hoặc giao diện của công cụ theo trạng thái hiện tại.
      schemaCache.clear()
    },
  }
}
