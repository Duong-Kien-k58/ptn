// Khởi tạo bản đồ và điều phối chức năng.
import {
  setupMenuAccordion,
  showMessage,
  closeMessage,
  createToolManager,
} from './tool/otherTools/ui.js'
import { createLayerStatistics, createCoordinateReadout, createScaleReadout } from './tool/otherTools/mapInfo.js'
import { zoomIn, zoomOut, resetMapView, enterFullscreen } from './tool/otherTools/mapControls.js'
import 'ol/ol.css'
import './style.css'
import { createMap } from './map/map.js'
import { createCrudManager } from './tool/crudManager.js'
import { createRasterManager } from './tool/rasterManager.js'
import { createLayerOverviewTool } from './tool/layerOverviewTool.js'
import { createLayerStyleTool, STYLE_DEFINITIONS } from './tool/layerStyleTool.js'
import { createSupportTool } from './tool/otherTools/support.js'
import { createAuthUi } from './tool/otherTools/account.js'
import { createDataSearchTool } from './tool/dataManagement/searchData.js'
import { createDataTableTool } from './tool/dataManagement/viewData.js'
import { createLayerVisibilityTool, LAYER_VISIBILITY_DEFINITIONS } from './tool/otherTools/layerCatalog.js'
import {
  createLayerConfigurationTool, createSystemSettings, LAYER_CONFIGURATION_DEFINITIONS,
} from './tool/mapConfiguration/systemSettings.js'
import { createUserManagement } from './tool/mapConfiguration/userManagement.js'

// Các menu chỉ khác tham số dùng chung một bộ xử lý mở/đóng.
function bindTool(manager, action, activationName) {
  return {
    open() {
      if (activationName) {
        document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: activationName } }))
      }
      manager.open(action)
    },
    close() {
      manager.close()
    },
  }
}

function createFeatureRegistry(context) {
  const { crudManager, rasterManager, layerStyle, popupTool, layerOverview } = context
  const features = {
    'data-search': createDataSearchTool(context),
    'data-view': createDataTableTool(context),
    'system-config': createSystemSettings(context),
    'admin-users': createUserManagement(context),
  }
  for (const action of ['add', 'edit', 'delete']) {
    features[`${action}-vector`] = bindTool(crudManager, `${action}-vector`)
    features[`${action}-raster`] = bindTool(rasterManager, `${action}-raster`)
  }
  for (const kind of ['vector', 'raster']) {
    features[`${kind}-identify`] = bindTool(popupTool, kind, `${kind}-identify`)
    features[`${kind}-overview`] = bindTool(layerOverview, kind, `${kind}-overview`)
  }
  for (const section of Object.keys(STYLE_DEFINITIONS)) {
    features[section] = bindTool(layerStyle, section)
  }
  for (const definition of LAYER_VISIBILITY_DEFINITIONS) {
    features[definition.id] = createLayerVisibilityTool(context, definition)
  }
  for (const [section, definition] of Object.entries(LAYER_CONFIGURATION_DEFINITIONS)) {
    features[section] = createLayerConfigurationTool(context, definition)
  }
  return features
}

// Tạo bản đồ trước. Các chức năng nhận những công cụ dùng chung qua context.
const { map, catalogLayers, vietnamCenter, defaultZoom } = createMap()
const authUi = createAuthUi()
createCoordinateReadout(map)
createScaleReadout(map)
const toolManager = createToolManager({ map, catalogLayers })
const layerOverview = createLayerOverviewTool({ map, ...catalogLayers })
const layerStyle = createLayerStyleTool({ map, ...catalogLayers, definitions: STYLE_DEFINITIONS })
const crudManager = createCrudManager({ map })
const rasterManager = createRasterManager({
  map,
  rasterGroup: catalogLayers.rasterGroup,
  onRasterChanged: () => {
    // Khôi phục trạng thái hiển thị sau khi danh sách raster thay đổi.
    toolManager.tools.layers.restoreVisibility()
    features['system-config'].restoreLayers()
  },
  onRasterStyleInvalidated: (name) => layerStyle.forget(name),
})
const features = createFeatureRegistry({
  map, catalogLayers, ...catalogLayers, crudManager, rasterManager,
  layerOverview, layerStyle, popupTool: toolManager.tools.identify,
  layerCatalog: toolManager.tools.layers, getCurrentUser: authUi.getUser,
})
const dataTools = { 'data-search': features['data-search'], 'data-view': features['data-view'] }
const supportTool = createSupportTool()
const systemTools = { openSupport: supportTool.open, openAdmin: features['admin-users'].open }
rasterManager.load()

// Thống kê lớp tự cập nhật theo trạng thái bản đồ.
createLayerStatistics(map)

// Mọi chức năng chỉ được hoạt động riêng lẻ. Các công cụ phát sự kiện này
// trước khi mở để đóng panel và tương tác còn lại trên bản đồ.
function clearFeatureButtons() {
  // Bỏ trạng thái đang mở trên các nút chức năng.
  document.querySelectorAll('[data-section], [data-crud-action], [data-tool-action]').forEach((button) => {
    button.classList.remove('active', 'opened')
  })
}

document.addEventListener('ptn-tool-activate', (event) => {
  // Khi chuyển công cụ: đóng các công cụ toolbar trừ công cụ được yêu cầu giữ lại.
  const activeTool = event.detail?.name
  const preservedDataTool = event.detail?.preserveDataTool
  Object.entries(dataTools).forEach(([name, tool]) => {
    // Đóng các công cụ không cần giữ lại.
    if (name !== activeTool && name !== preservedDataTool) tool.close()
  })
  if (activeTool !== 'crud') crudManager.close()
  if (activeTool !== 'raster') rasterManager.close()
  if (activeTool !== 'admin-users') features['admin-users'].close()
  if (!activeTool?.startsWith('presentation:')) layerStyle.close()
  toolManager.closeAll(activeTool?.startsWith('toolbar:') ? activeTool.slice(8) : '')
  if (!['vector-overview', 'raster-overview'].includes(activeTool)) layerOverview.close()
  Object.entries(features).forEach(([name, feature]) => {
    // Đóng các công cụ không cần giữ lại.
    if (name.includes('-show-') && name !== activeTool) feature.close()
  })
  clearFeatureButtons()
})

// Mỗi panel dữ liệu biết menu nào đã mở nó. Khi người dùng đóng panel bằng
// nút ×, menu tương ứng cũng trở lại trạng thái bình thường.
const sectionPanelIds = {
  'data-view': 'data-table-panel',
}
Object.entries(sectionPanelIds).forEach(([sectionName, panelId]) => {
  // Gắn mã chức năng vào panel để đồng bộ nút menu khi đóng.
  const panel = document.querySelector(`#${panelId}`)
  if (panel) {
    panel.dataset.sectionAction = sectionName
  }
})

document.querySelectorAll('[data-crud-action]').forEach((button) => {
  button.addEventListener('click', () => {
    // Mở thao tác CRUD ứng với nút được nhấp.
    features[button.dataset.crudAction]?.open()
    button.classList.add('active')
  })
})

document.addEventListener('ptn-account-action', (event) => {
  // Khi chọn thao tác tài khoản: hiển thị hộp thông báo với tiêu đề và nội dung văn bản.
  const labels = {
    register: 'Đăng ký tài khoản', forgot: 'Quên mật khẩu', profile: 'Thông tin cá nhân',
    'change-password': 'Đổi mật khẩu', admin: 'Quản trị hệ thống', logout: 'Đăng xuất',
  }
  if (event.detail.action === 'error') return showMessage('Tài khoản', event.detail.message)
  if (event.detail.action === 'admin') return systemTools.openAdmin()
  showMessage(labels[event.detail.action], 'Chức năng này sẽ được bổ sung theo luồng yêu cầu tiếp theo.')
})

document.querySelectorAll('[data-section]').forEach((button) => {
  button.addEventListener('click', () => {
    // Điều phối mở/đóng chức năng theo mã menu và trạng thái hiện tại.
    const sectionName = button.dataset.section
    const selectedTool = features[sectionName]

    if (sectionName === 'data-search') {
      selectedTool.open()
      return
    }

    if (sectionName === 'vector-overview' || sectionName === 'raster-overview') {
      layerStyle.close()
      selectedTool.open()
      return
    }

    if (layerStyle.supports(sectionName)) {
      if (button.classList.contains('opened')) {
        layerStyle.close()
        button.classList.remove('active', 'opened')
        return
      }
      document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: `presentation:${sectionName}` } }))
      button.classList.add('active', 'opened')
      selectedTool.open()
      return
    }

    if (!selectedTool) {
      if (sectionName !== 'map') {
        document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: sectionName } }))
        button.classList.add('active')
        showMessage(button.textContent.trim(), 'Chức năng này sẽ được xây dựng ở bước tiếp theo.')
      }
      return
    }

    const isAlreadyOpen = button.classList.contains('opened')
    if (isAlreadyOpen) {
      selectedTool.close()
      button.classList.remove('opened')
      return
    }

    document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: sectionName } }))
    selectedTool.open()
    button.classList.add('active', 'opened')
  })
})

document.addEventListener('toolpanelclose', (event) => {
  // Bỏ trạng thái menu và dọn phiên CRUD khi panel đóng.
  const sectionName = event.target.dataset.sectionAction
  if (sectionName) {
    // Nút × kết thúc chức năng và dọn tương tác, khác với nút thu nhỏ.
    features[sectionName]?.close()
    document
      .querySelector(`[data-section="${sectionName}"]`)
      ?.classList.remove('active', 'opened')
  }
  if (event.target.dataset.featureAction) {
    document.querySelectorAll('[data-crud-action]').forEach((button) => button.classList.remove('active'))
    if (event.target.dataset.featureAction === 'crud') {
      crudManager.close()
    }
  }
})

// Mỗi nhóm menu trái hoạt động như accordion: mở một nhóm sẽ thu các nhóm khác.
setupMenuAccordion()

// Tên data-action trong HTML trỏ đến đúng file chức năng.
const mapActions = {
  'zoom-in': () => zoomIn(map),
  'zoom-out': () => zoomOut(map),
  home: () => resetMapView(map, vietnamCenter, defaultZoom),
  fullscreen: enterFullscreen,
  guide: systemTools.openSupport,
  'close-message': closeMessage,
}

document.querySelectorAll('[data-action]').forEach((button) => {
  button.addEventListener('click', () => {
    // Thực thi thao tác khung nhìn hoặc thông báo từ nút header.
    mapActions[button.dataset.action]?.()
  })
})
