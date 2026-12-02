// Bật/tắt, sắp xếp và lưu mục lục lớp trong trình duyệt.
import { createToolPanel } from '../panelUtils.js'
import { transformExtent } from 'ol/proj.js'
import { inView } from 'ol/layer/Layer.js'
import { MAP_LAYER_CONFIGS, loadVectorLayerMetadata, getEnabledMapLayers } from '../../map/map.js'

export const LAYER_VISIBILITY_DEFINITIONS = [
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
  {
    id: 'raster-show-aerial', title: 'Hiển thị ảnh hàng không', kind: 'raster', rasterType: 'aerial',
  },
  {
    id: 'raster-show-dem', title: 'Hiển thị dữ liệu DEM', kind: 'raster', rasterType: 'dem',
  },
  {
    id: 'raster-show-satellite', title: 'Hiển thị ảnh vệ tinh', kind: 'raster', rasterType: 'satellite',
  },
  {
    id: 'raster-show-thematic', title: 'Hiển thị raster chuyên đề', kind: 'raster', rasterType: 'thematic',
  },
]

const STORAGE_KEY = 'ptn_layer_catalog_v4'

// OpenLayers lưu lớp từ dưới lên trên, còn catalog hiển thị từ trên xuống dưới.
function getUiOrder(collection) {
  // Đảo thứ tự lớp OpenLayers để hiển thị từ trên xuống trong mục lục.
  return collection.getArray().slice().reverse()
}

function setUiOrder(collection, layers) {
  // Chuyển thứ tự mục lục về thứ tự lớp OpenLayers.
  collection.clear()
  collection.extend([...layers].reverse())
}

function getSavedState() {
  // Đọc trạng thái mục lục đã lưu; dùng mặc định khi không đọc được.
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
  } catch {
    return {}
  }
}

function childByName(element, name) {
  // Tìm phần tử XML con trực tiếp theo tên cục bộ.
  return Array.from(element.children).find((child) => child.localName === name)
}

function childNumber(element, name) {
  // Đọc giá trị số từ phần tử XML con.
  return Number(childByName(element, name)?.textContent)
}

function getGeographicExtent(capabilities, layerName) {
  // Tìm phạm vi địa lý của lớp trong tài liệu WMS GetCapabilities.
  const shortLayerName = layerName.split(':').at(-1)
  const layer = Array.from(capabilities.getElementsByTagName('*')).find((element) => (
    element.localName === 'Layer'
      && [layerName, shortLayerName].includes(childByName(element, 'Name')?.textContent)
  ))
  const bounds = layer && childByName(layer, 'EX_GeographicBoundingBox')
  if (!bounds) return null

  const extent = [
    childNumber(bounds, 'westBoundLongitude'),
    childNumber(bounds, 'southBoundLatitude'),
    childNumber(bounds, 'eastBoundLongitude'),
    childNumber(bounds, 'northBoundLatitude'),
  ]
  return extent.every(Number.isFinite) ? extent : null
}

// Catalog hoạt động như LapTrinhGis: chọn dòng để đánh dấu lớp, checkbox để
// bật/tắt, kéo layer để đổi vị trí hoặc đổi nhóm, kéo tiêu đề để đổi nhóm.
export function createLayerCatalogTool({ map, baseGroup, thematicGroups, rasterGroup }) {
  // Quản lý mục lục, thứ tự, nhóm và trạng thái hiển thị các lớp.
  const movableGroups = [...thematicGroups, rasterGroup]
  const allGroups = [...movableGroups, baseGroup]
  const defaultGroupOrder = getUiOrder(map.getLayers()).filter((layer) => movableGroups.includes(layer))
  const defaultLayers = new Map(allGroups.map((group) => [group, getUiOrder(group.getLayers())]))
  const defaultCollapsed = new Map(allGroups.map((group) => [group, Boolean(group.get('tocCollapsed'))]))
  const defaultGroupVisibility = new Map(allGroups.map((group) => [group, group.getVisible()]))
  const defaultLayerVisibility = new Map(
    allGroups.flatMap((group) => group.getLayers().getArray().map((layer) => [layer, layer.getVisible()])),
  )
  const defaultGroupByLayerId = new Map(
    movableGroups.flatMap((group) => getUiOrder(group.getLayers()).map((layer) => [layer.get('configId'), group])),
  )

  const panel = createToolPanel({
    id: 'layer-catalog-panel',
    title: 'Mục lục bản đồ',
    content: `
      <div class="catalog-toolbar">
        <span>Chọn để thao tác, kéo để sắp xếp.</span>
        <div><button type="button" data-save>Lưu</button><button type="button" class="secondary" data-reset>Khôi phục</button></div>
      </div>
      <div class="catalog-content" aria-label="Danh sách các lớp bản đồ"></div>
    `,
  })
  const content = panel.querySelector('.catalog-content')
  let selectedLayer = null
  let dragged = null
  const capabilitiesCache = new Map()
  window.addEventListener('ptn-data-changed', () => capabilitiesCache.clear())

  function clearDropTargets() {
    // Xóa đánh dấu các vị trí thả sau thao tác kéo lớp hoặc nhóm.
    panel.querySelectorAll('.toc-drop-target').forEach((element) => element.classList.remove('toc-drop-target'))
  }

  function isBaseLayer(layer) {
    // Kiểm tra lớp có thuộc nhóm bản đồ nền hay không.
    return layer.get('layerKind') === 'base'
  }

  async function getWmsExtent(layer) {
    // Đọc và lưu đệm GetCapabilities để lấy phạm vi lớp WMS.
    const source = layer.getSource()
    const layerName = source?.getParams?.().LAYERS
    const sourceUrl = source?.getUrls?.()[0]
    if (!layerName || !sourceUrl) return null

    if (!capabilitiesCache.has(sourceUrl)) {
      const url = new URL(sourceUrl, window.location.origin)
      url.search = ''
      url.searchParams.set('service', 'WMS')
      url.searchParams.set('request', 'GetCapabilities')
      capabilitiesCache.set(sourceUrl, fetch(url, { cache: 'no-store' }).then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        return new DOMParser().parseFromString(await response.text(), 'text/xml')
      }))
    }

    const capabilities = await capabilitiesCache.get(sourceUrl)
    return getGeographicExtent(capabilities, layerName)
  }

  async function zoomToLayer(layer, button) {
    if (!isBaseLayer(layer) && !getEnabledMapLayers(map).includes(layer)) {
      button.title = 'Hãy bật lớp trước khi xem tổng quan'
      return
    }
    // Đưa bản đồ tới phạm vi của lớp hoặc toàn phạm vi bản đồ nền.
    button.disabled = true
    button.title = 'Đang tải phạm vi lớp'
    try {
      const view = map.getView()
      const geographicExtent = isBaseLayer(layer) ? null : await getWmsExtent(layer)
      if (!isBaseLayer(layer) && !getEnabledMapLayers(map).includes(layer)) return
      const extent = isBaseLayer(layer)
        ? view.getProjection().getExtent()
        : geographicExtent && transformExtent(geographicExtent, 'EPSG:4326', view.getProjection())
      if (!extent) throw new Error('Không tìm thấy phạm vi lớp')
      map.updateSize()
      view.fit(extent, { padding: [0, 0, 0, 0], duration: 350 })
      button.title = 'Xem tổng quan lớp'
    } catch {
      button.title = 'Không thể xác định phạm vi lớp'
    } finally {
      button.disabled = false
    }
  }

  function saveState() {
    // Lưu thứ tự, trạng thái thu gọn và bật/tắt lớp vào trình duyệt.
    const state = {
      groupOrder: getUiOrder(map.getLayers())
        .filter((group) => movableGroups.includes(group))
        .map((group) => group.get('tocGroupId')),
      groups: Object.fromEntries(
        movableGroups.map((group) => [group.get('tocGroupId'), getUiOrder(group.getLayers()).map((layer) => layer.get('configId'))]),
      ),
      collapsed: Object.fromEntries(allGroups.map((group) => [group.get('tocGroupId'), Boolean(group.get('tocCollapsed'))])),
      visibility: {
        groups: Object.fromEntries(allGroups.map((group) => [group.get('tocGroupId'), group.getVisible()])),
        layers: Object.fromEntries(allGroups.flatMap((group) => group.getLayers().getArray().map((layer) => [layer.get('configId'), layer.getVisible()]))),
      },
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  }

  function applyVisibility(state) {
    // Khôi phục trạng thái bật/tắt nhóm và lớp từ cấu hình đã lưu.
    const savedGroups = state.visibility?.groups || {}
    const savedLayers = state.visibility?.layers || {}
    allGroups.forEach((group) => {
      // Cập nhật trạng thái bật/tắt của từng lớp.
      const id = group.get('tocGroupId')
      if (Object.hasOwn(savedGroups, id)) group.setVisible(Boolean(savedGroups[id]))
      group.getLayers().forEach((layer) => {
        // Cập nhật trạng thái bật/tắt của từng lớp.
        const layerId = layer.get('configId')
        if (Object.hasOwn(savedLayers, layerId)) layer.setVisible(Boolean(savedLayers[layerId]))
      })
    })
  }

  function applySavedState() {
    // Khôi phục thứ tự, nhóm và trạng thái hiển thị của mục lục.
    const state = getSavedState()
    const groupById = new Map(movableGroups.map((group) => [group.get('tocGroupId'), group]))
    const orderedGroups = (state.groupOrder || []).map((id) => groupById.get(id)).filter(Boolean)
    movableGroups.forEach((group) => {
      // Bổ sung nhóm mới chưa có trong thứ tự đã lưu.
      if (!orderedGroups.includes(group)) orderedGroups.push(group)
    })

    const fixedGroups = map.getLayers().getArray().filter((group) => !movableGroups.includes(group))
    map.getLayers().clear()
    map.getLayers().extend([...fixedGroups, ...orderedGroups.reverse()])

    const layersById = new Map(
      movableGroups.flatMap((group) => getUiOrder(group.getLayers()).map((layer) => [layer.get('configId'), layer])),
    )
    const desiredByGroup = new Map(movableGroups.map((group) => [group, []]))

    movableGroups.forEach((group) => {
      // Phân lớp về nhóm theo thứ tự cấu hình đã lưu.
      const savedIds = state.groups?.[group.get('tocGroupId')] || []
      savedIds.forEach((id) => {
        // Đặt lớp vào nhóm đích nếu lớp tồn tại và chưa được thêm.
        const layer = layersById.get(id)
        const compatible = layer?.get('layerKind') === group.get('layerGroupKind')
        const placed = [...desiredByGroup.values()].some((layers) => layers.includes(layer))
        if (compatible && !placed) desiredByGroup.get(group).push(layer)
      })
    })

    layersById.forEach((layer, id) => {
      // Đặt lớp chưa có trong cấu hình về nhóm mặc định.
      const alreadyPlaced = [...desiredByGroup.values()].some((layers) => layers.includes(layer))
      if (!alreadyPlaced) desiredByGroup.get(defaultGroupByLayerId.get(id)).push(layer)
    })

    movableGroups.forEach((group) => setUiOrder(group.getLayers(), desiredByGroup.get(group)))
    allGroups.forEach((group) => group.set('tocCollapsed', Boolean(state.collapsed?.[group.get('tocGroupId')])))
    applyVisibility(state)
  }

  function restoreDefaults() {
    // Bỏ cấu hình đã lưu và khôi phục mục lục về trạng thái ban đầu.
    localStorage.removeItem(STORAGE_KEY)
    const fixedGroups = map.getLayers().getArray().filter((group) => !movableGroups.includes(group))
    map.getLayers().clear()
    map.getLayers().extend([...fixedGroups, ...defaultGroupOrder.slice().reverse()])
    // Giữ raster được tải thêm sau khi khởi tạo; khôi phục mục lục không gỡ dữ liệu.
    const currentLayers = allGroups.flatMap((group) => getUiOrder(group.getLayers()))
    allGroups.forEach((group) => {
      // Cập nhật trạng thái bật/tắt của từng lớp.
      const defaults = defaultLayers.get(group).filter((layer) => currentLayers.includes(layer))
      const added = currentLayers.filter((layer) => !defaultGroupByLayerId.has(layer.get('configId'))
        && layer.get('layerKind') === group.get('layerGroupKind') && group === rasterGroup)
      setUiOrder(group.getLayers(), [...defaults, ...added])
      group.set('tocCollapsed', defaultCollapsed.get(group))
      group.setVisible(defaultGroupVisibility.get(group))
      group.getLayers().forEach((layer) => {
        if (defaultLayerVisibility.has(layer)) layer.setVisible(defaultLayerVisibility.get(layer))
      })
    })
    selectedLayer = null
    render()
  }

  function moveLayer(layer, sourceGroup, targetGroup, targetLayer, placeAfter) {
    if (layer.get('layerKind') !== targetGroup.get('layerGroupKind')) return
    // Di chuyển lớp trong cùng nhóm hoặc sang nhóm phù hợp.
    const targetOrder = getUiOrder(targetGroup.getLayers()).filter((item) => item !== layer)
    const targetIndex = targetLayer ? targetOrder.indexOf(targetLayer) : targetOrder.length
    targetOrder.splice(targetIndex + (targetLayer && placeAfter ? 1 : 0), 0, layer)

    if (sourceGroup !== targetGroup) {
      setUiOrder(sourceGroup.getLayers(), getUiOrder(sourceGroup.getLayers()).filter((item) => item !== layer))
    }
    setUiOrder(targetGroup.getLayers(), targetOrder)
  }

  function createLayerRow(layer, group, canDrag) {
    // Dựng dòng lớp với ô bật/tắt, nút xem phạm vi và kéo thả.
    const row = document.createElement('div')
    const layerId = layer.get('configId') || layer.get('title')
    row.className = 'toc-layer-row'
    row.dataset.layerId = layerId
    row.draggable = canDrag
    row.classList.toggle('selected', layer === selectedLayer)

    const checkbox = document.createElement('input')
    checkbox.type = isBaseLayer(layer) ? 'radio' : 'checkbox'
    checkbox.name = isBaseLayer(layer) ? 'toc-base-layer' : `toc-${group.get('tocGroupId')}`
    checkbox.checked = layer.getVisible()
    checkbox.title = 'Bật hoặc tắt lớp'
    checkbox.setAttribute('aria-label', `Bật hoặc tắt ${layer.get('title')}`)
    checkbox.addEventListener('change', () => {
      // Khi thay đổi giá trị: dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
      if (isBaseLayer(layer) && checkbox.checked) baseGroup.getLayers().forEach((item) => item.setVisible(item === layer))
      else layer.setVisible(checkbox.checked)
      render()
    })

    const title = document.createElement('span')
    title.className = 'toc-layer-title'
    title.textContent = layer.get('title') || layerId
    if (layer.getVisible() && !inView(layer.getLayerState(), map.getView().getState())) {
      title.textContent += ' · Ngoài khoảng zoom'
      title.title = title.textContent
      row.classList.add('toc-out-of-range')
    }

    const overviewButton = document.createElement('button')
    overviewButton.type = 'button'
    overviewButton.className = 'toc-layer-overview'
    overviewButton.title = 'Xem tổng quan lớp'
    overviewButton.setAttribute('aria-label', `Xem tổng quan ${layer.get('title') || layerId}`)
    overviewButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.8"/></svg>'
    overviewButton.addEventListener('click', (event) => {
      // Khi nhấp chuột: đưa bản đồ tới phạm vi của lớp hoặc toàn phạm vi bản đồ nền.
      event.stopPropagation()
      zoomToLayer(layer, overviewButton)
    })

    row.append(checkbox, title, overviewButton)
    row.addEventListener('click', (event) => {
      // Khi nhấp chuột: dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
      if (event.target === checkbox || event.target.closest('.toc-layer-overview')) return
      selectedLayer = layer
      render()
    })

    if (!canDrag) return row
    row.addEventListener('dragstart', (event) => {
      // Ghi nhận lớp nguồn khi bắt đầu kéo một dòng lớp.
      dragged = { type: 'layer', layer, sourceGroup: group }
      row.classList.add('dragging')
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', layerId)
    })
    row.addEventListener('dragend', () => {
      // Khi kết thúc kéo: xóa đánh dấu các vị trí thả sau thao tác kéo lớp hoặc nhóm.
      dragged = null; clearDropTargets()
    })
    row.addEventListener('dragover', (event) => {
      // Khi kéo qua mục: xóa đánh dấu các vị trí thả sau thao tác kéo lớp hoặc nhóm.
      if (dragged?.type !== 'layer') return
      event.preventDefault()
      event.stopPropagation()
      clearDropTargets()
      row.classList.add('toc-drop-target')
    })
    row.addEventListener('dragleave', () => row.classList.remove('toc-drop-target'))
    row.addEventListener('drop', (event) => {
      // Khi thả mục: di chuyển lớp trong cùng nhóm hoặc sang nhóm phù hợp.
      event.preventDefault()
      event.stopPropagation()
      if (dragged?.type !== 'layer' || dragged.layer === layer) return
      const rect = row.getBoundingClientRect()
      moveLayer(dragged.layer, dragged.sourceGroup, group, layer, event.clientY > rect.top + rect.height / 2)
      selectedLayer = dragged.layer
      dragged = null
      render()
    })
    return row
  }

  function createGroup(group, canDrag) {
    // Dựng nhóm mục lục, danh sách lớp và thao tác thu gọn/kéo nhóm.
    const node = document.createElement('section')
    node.className = 'toc-group'
    const header = document.createElement('div')
    header.className = 'toc-group-header'
    header.draggable = canDrag

    const toggle = document.createElement('button')
    toggle.type = 'button'
    toggle.className = 'toc-collapse'
    toggle.textContent = group.get('tocCollapsed') ? '▸' : '▾'
    toggle.title = 'Thu gọn hoặc mở rộng nhóm'
    toggle.addEventListener('click', () => {
      // Khi nhấp chuột: dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
      group.set('tocCollapsed', !group.get('tocCollapsed')); render()
    })

    const checkbox = document.createElement('input')
    checkbox.type = 'checkbox'
    checkbox.checked = group.getVisible()
    checkbox.title = 'Bật hoặc tắt cả nhóm'
    checkbox.setAttribute('aria-label', `Bật hoặc tắt nhóm ${group.get('title')}`)
    checkbox.addEventListener('change', () => {
      // Khi thay đổi giá trị: dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
      group.setVisible(checkbox.checked); render()
    })

    const title = document.createElement('span')
    title.className = 'toc-group-title'
    title.textContent = group.get('title')
    header.append(toggle, checkbox, title)
    node.append(header)

    const children = document.createElement('div')
    children.className = 'toc-group-children'
    children.hidden = Boolean(group.get('tocCollapsed'))
    getUiOrder(group.getLayers()).forEach((layer) => children.append(createLayerRow(layer, group, group !== baseGroup)))
    node.append(children)

    if (group !== baseGroup) {
      children.addEventListener('dragover', (event) => {
        // Đánh dấu nhóm có thể nhận lớp đang kéo.
        if (dragged?.type !== 'layer' || event.target.closest('.toc-layer-row')) return
        event.preventDefault()
        children.classList.add('toc-drop-target')
      })
      children.addEventListener('dragleave', (event) => {
        // Bỏ đánh dấu khi con trỏ rời vùng thả của nhóm.
        if (!event.relatedTarget || !children.contains(event.relatedTarget)) children.classList.remove('toc-drop-target')
      })
      children.addEventListener('drop', (event) => {
        // Khi thả mục: di chuyển lớp trong cùng nhóm hoặc sang nhóm phù hợp.
        if (event.target.closest('.toc-layer-row')) return
        event.preventDefault()
        if (dragged?.type !== 'layer') return
        moveLayer(dragged.layer, dragged.sourceGroup, group, null, false)
        selectedLayer = dragged.layer
        dragged = null
        render()
      })
    }

    if (canDrag) {
      header.addEventListener('dragstart', (event) => {
        // Ghi nhận nhóm đang kéo, bỏ qua thao tác trên ô bật/tắt.
        if (event.target === toggle || event.target === checkbox) { event.preventDefault(); return }
        dragged = { type: 'group', group }
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('text/plain', group.get('tocGroupId'))
      })
      header.addEventListener('dragend', () => {
        // Khi kết thúc kéo: xóa đánh dấu các vị trí thả sau thao tác kéo lớp hoặc nhóm.
        dragged = null; clearDropTargets()
      })
      header.addEventListener('dragover', (event) => {
        // Khi kéo qua mục: xóa đánh dấu các vị trí thả sau thao tác kéo lớp hoặc nhóm.
        if (dragged?.type !== 'group' || dragged.group === group) return
        event.preventDefault()
        clearDropTargets()
        node.classList.add('toc-drop-target')
      })
      header.addEventListener('drop', (event) => {
        // Khi thả mục: dừng thao tác hiện tại và xóa kết quả tạm của công cụ.
        event.preventDefault()
        if (dragged?.type !== 'group' || dragged.group === group) return
        const groups = getUiOrder(map.getLayers()).filter((item) => movableGroups.includes(item) && item !== dragged.group)
        const targetIndex = groups.indexOf(group)
        const rect = header.getBoundingClientRect()
        groups.splice(targetIndex + (event.clientY > rect.top + rect.height / 2 ? 1 : 0), 0, dragged.group)
        const fixedGroups = map.getLayers().getArray().filter((item) => !movableGroups.includes(item))
        map.getLayers().clear()
        map.getLayers().extend([...fixedGroups, ...groups.reverse()])
        dragged = null
        render()
      })
    }
    return node
  }

  function render() {
    // Dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
    content.replaceChildren()
    getUiOrder(map.getLayers()).filter((group) => movableGroups.includes(group)).forEach((group) => content.append(createGroup(group, true)))
    content.append(createGroup(baseGroup, false))
  }

  panel.querySelector('[data-save]').addEventListener('click', (event) => {
    // Khi nhấp chuột: lưu thứ tự, trạng thái thu gọn và bật/tắt lớp vào trình duyệt.
    saveState()
    const button = event.currentTarget
    button.textContent = 'Đã lưu'
    setTimeout(() => {
      // Hủy yêu cầu khi hết thời gian chờ.
      button.textContent = 'Lưu'
    }, 1200)
  })
  panel.querySelector('[data-reset]').addEventListener('click', restoreDefaults)

  applySavedState()
  map.getView().on('change:resolution', () => { if (panel.classList.contains('shown')) render() })
  window.addEventListener('ptn-layer-configuration-changed', () => { if (panel.classList.contains('shown')) render() })
  render()
  return {
    open: () => {
      // Mở chức năng quản lý mục lục lớp và chuẩn bị trạng thái cần thiết.
      render(); panel.classList.add('shown')
    },
    close: () => panel.classList.remove('shown'),
    refresh: render,
    // Cấu hình hệ thống chỉ lưu visibility; giữ nguyên thứ tự và trạng thái gập.
    saveVisibility() {
      // Lưu trạng thái bật/tắt thông qua kho cấu hình chung của mục lục.
      const state = getSavedState()
      state.visibility = {
        groups: Object.fromEntries(allGroups.map((group) => [group.get('tocGroupId'), group.getVisible()])),
        layers: Object.fromEntries(allGroups.flatMap((group) => group.getLayers().getArray()
          .map((layer) => [layer.get('configId'), layer.getVisible()]))),
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
    },
    restoreVisibility: () => {
      // Áp dụng lại trạng thái bật/tắt đã lưu cho các lớp hiện tại.
      applyVisibility(getSavedState()); render()
    },
  }
}

// Danh sách bật/tắt theo loại lớp, dùng cho các chức năng hiển thị.

// Bộ lọc do file chức năng cung cấp; checkbox chỉ đổi trạng thái OpenLayers.
export function createLayerVisibilityTool({ catalogLayers }, definition) {
  // Tạo danh sách bật/tắt lớp theo loại dữ liệu của chức năng hiển thị.
  const panel = createToolPanel({
    id: definition.id + '-panel', title: definition.title,
    content: '<p class="tool-hint">Bật hoặc tắt các lớp cần xem.</p><div data-visibility-list></div>',
  })
  panel.dataset.sectionAction = definition.id
  const list = panel.querySelector('[data-visibility-list]')
  const watched = new WeakSet()

  function watch(node) {
    if (watched.has(node)) return
    watched.add(node)
    node.on('change:visible', () => {
      if (panel.classList.contains('shown')) render()
    })
    node.getLayers?.().on('add', () => {
      if (panel.classList.contains('shown')) render()
    })
    node.getLayers?.().on('remove', () => {
      if (panel.classList.contains('shown')) render()
    })
  }

  function render() {
    // Dựng lại danh sách hiển thị theo dữ liệu và trạng thái hiện tại.
    list.replaceChildren()
    const groups = definition.kind === 'raster'
      ? [catalogLayers.rasterGroup] : catalogLayers.thematicGroups
    groups.forEach(watch)
    const layers = groups.flatMap((group) => group.getLayers().getArray().map((layer) => {
      watch(layer)
      return { layer, group }
    }))
    const matching = layers.filter(({ layer }) => {
      if (definition.kind === 'raster') {
        return (layer.get('rasterMetadata')?.presentation_type || 'thematic') === definition.rasterType
      }
      const config = MAP_LAYER_CONFIGS.find((item) => item.id === layer.get('configId'))
      return config && (!definition.geometry || config.type === definition.geometry)
    })
    if (!matching.length) {
      list.textContent = 'Chưa có lớp dữ liệu phù hợp.'
      return
    }
    matching.forEach(({ layer, group }) => {
      const label = document.createElement('label')
      label.className = 'tool-option'
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = layer.getVisible() && group.getVisible()
      input.addEventListener('change', () => {
        // Bật nhóm cha khi cần và áp dụng trạng thái ô chọn cho lớp.
        const visible = input.checked
        if (visible) group.setVisible(true)
        layer.setVisible(visible)
      })
      label.append(input, document.createTextNode(layer.get('title')))
      list.appendChild(label)
    })
  }
  return {
    async open() {
      // Nhận kiểu hình học từ WFS để lớp mới tự xuất hiện đúng nhóm hiển thị.
      document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: definition.id } }))
      panel.classList.add('shown')
      if (definition.kind === 'vector' && definition.geometry) {
        list.textContent = 'Đang đọc cấu trúc các lớp dữ liệu…'
        const results = await Promise.allSettled(MAP_LAYER_CONFIGS.map(loadVectorLayerMetadata))
        if (!panel.classList.contains('shown')) return
        render()
        if (results.some((result) => result.status === 'rejected')) {
          const hint = document.createElement('p')
          hint.textContent = 'Một số lớp chưa đọc được kiểu hình học. Mở lại công cụ để thử lại.'
          list.appendChild(hint)
        }
      } else render()
    },
    close() {
      // Đóng chức năng quản lý mục lục lớp và dọn trạng thái tạm liên quan.
      panel.classList.remove('shown')
    },
  }
}
