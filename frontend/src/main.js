// Khởi tạo bản đồ và điều phối chức năng.
import {
  setupMenuAccordion,
  showMessage,
  closeMessage,
  createToolbarTools,
  setupToolNavigation,
  bindTool,
} from './tool/otherTools/ui.js'
import { createLayerStatistics, createCoordinateReadout, createScaleReadout } from './tool/otherTools/mapInfo.js'
import { zoomIn, zoomOut, resetMapView, enterFullscreen } from './tool/otherTools/mapControls.js'
import 'ol/ol.css'
import './style.css'
import { createMap } from './map/map.js'
import { createCrudManager } from './tool/dataManagement/crudManager.js'
import { createRasterManager } from './tool/dataManagement/rasterManager.js'
import { createLayerOverviewTool } from './tool/otherTools/layerOverviewTool.js'
import { createLayerStyleTool } from './tool/otherTools/layerStyleTool.js'
import { createSupportTool } from './tool/otherTools/support.js'
import { createAuthUi } from './tool/otherTools/account.js'
import { createDataSearchTool } from './tool/dataManagement/searchData.js'
import { createDataTableTool } from './tool/dataManagement/viewData.js'
import { createVectorDisplayFeatures, VECTOR_STYLE_DEFINITIONS } from './tool/vectorDisplay/vectorDisplay.js'
import { createRasterDisplayFeatures, RASTER_STYLE_DEFINITIONS } from './tool/rasterDisplay/rasterDisplay.js'
import {
  createLayerConfigurationTool, createSystemSettings, LAYER_CONFIGURATION_DEFINITIONS,
} from './tool/mapConfiguration/systemSettings.js'
import { createUserManagement } from './tool/mapConfiguration/userManagement.js'

function createFeatureRegistry(context) {
  const { crudManager, rasterManager } = context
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
  // Mỗi nhóm khai báo các mục hiển thị riêng, rồi đưa vào danh sách nút chung.
  Object.assign(features, createVectorDisplayFeatures(context), createRasterDisplayFeatures(context))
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
const toolbarTools = createToolbarTools({ map, catalogLayers })
const layerOverview = createLayerOverviewTool({ map, ...catalogLayers })
// Cả hai nhóm dùng cùng một panel trình bày và cùng cơ chế khôi phục style đã lưu.
const layerStyle = createLayerStyleTool({
  map,
  ...catalogLayers,
  definitions: { ...VECTOR_STYLE_DEFINITIONS, ...RASTER_STYLE_DEFINITIONS },
})
const crudManager = createCrudManager({ map })
const rasterManager = createRasterManager({
  map,
  rasterGroup: catalogLayers.rasterGroup,
  onRasterChanged: () => {
    // Khôi phục trạng thái hiển thị sau khi danh sách raster thay đổi.
    toolbarTools.layers.restoreVisibility()
    features['system-config'].restoreLayers()
  },
  onRasterStyleInvalidated: (name) => layerStyle.forget(name),
})
const features = createFeatureRegistry({
  map, catalogLayers, ...catalogLayers, crudManager, rasterManager,
  layerOverview, layerStyle, popupTool: toolbarTools.identify,
  layerCatalog: toolbarTools.layers, getCurrentUser: authUi.getUser,
})
const supportTool = createSupportTool()
const navigation = setupToolNavigation({ features, toolbarTools, crudManager, rasterManager, supportTool })
rasterManager.load()
createLayerStatistics(map)

document.addEventListener('ptn-account-action', (event) => {
  // Khi chọn thao tác tài khoản: hiển thị hộp thông báo với tiêu đề và nội dung văn bản.
  const labels = {
    register: 'Đăng ký tài khoản', forgot: 'Quên mật khẩu', profile: 'Thông tin cá nhân',
    'change-password': 'Đổi mật khẩu', admin: 'Quản trị hệ thống', logout: 'Đăng xuất',
  }
  if (event.detail.action === 'error') return showMessage('Tài khoản', event.detail.message)
  if (event.detail.action === 'admin') return navigation.open('admin-users')
  showMessage(labels[event.detail.action], 'Chức năng này sẽ được bổ sung theo luồng yêu cầu tiếp theo.')
})

// Mỗi nhóm menu trái hoạt động như accordion: mở một nhóm sẽ thu các nhóm khác.
setupMenuAccordion()

// Tên data-action trong HTML trỏ đến đúng file chức năng.
const mapActions = {
  'zoom-in': () => zoomIn(map),
  'zoom-out': () => zoomOut(map),
  home: () => resetMapView(map, vietnamCenter, defaultZoom),
  fullscreen: enterFullscreen,
  guide: () => navigation.open('support'),
  'close-message': closeMessage,
}

document.querySelectorAll('[data-action]').forEach((button) => {
  button.addEventListener('click', () => {
    // Thực thi thao tác khung nhìn hoặc thông báo từ nút header.
    mapActions[button.dataset.action]?.()
  })
})
