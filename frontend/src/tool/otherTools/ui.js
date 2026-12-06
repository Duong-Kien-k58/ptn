// Nhóm giao diện: toolbar, menu và thông báo.
import { createLayerCatalogTool } from './layerCatalog.js'
import { createMeasureTool } from './measurement.js'
import { createPopupTool } from './identify.js'
import { createSearchTool } from './locationSearch.js'
import { createLayerVisibilityTool } from './layerVisibility.js'

// Các menu chỉ khác tham số dùng chung một bộ xử lý mở/đóng.
export function bindTool(manager, action) {
  return { manager, open: () => manager.open(action) }
}

// Hai menu có cùng cách mở công cụ, chỉ khác loại lớp và danh sách mục.
export function createLayerDisplayFeatures(context, kind, styleDefinitions, visibilityDefinitions) {
  const { popupTool, layerOverview, layerStyle } = context
  const identifyAction = kind + '-identify'
  const overviewAction = kind + '-overview'
  const features = {}

  // Overview và tra cứu dùng chung công cụ, với chế độ vector hoặc raster.
  features[overviewAction] = bindTool(layerOverview, kind)
  features[identifyAction] = bindTool(popupTool, kind)

  // Dùng lại panel trình bày và bộ dựng bảng bật/tắt cho từng mục trong menu.
  for (const section of Object.keys(styleDefinitions)) {
    features[section] = bindTool(layerStyle, section)
  }
  for (const definition of visibilityDefinitions) {
    features[definition.id] = createLayerVisibilityTool(context, definition)
  }
  return features
}

// Tạo công cụ bên phải và gắn tên tương ứng vào panel để xử lý khi bấm ×.
export function createToolbarTools({ map, catalogLayers }) {
  const tools = {
    layers: createLayerCatalogTool({
      map,
      ...catalogLayers,
    }),
    measure: createMeasureTool(map),
    search: createSearchTool(map),
    identify: createPopupTool({ map }),
  }
  const panelIds = {
    layers: 'layer-catalog-panel',
    measure: 'measure-panel',
    search: 'search-panel',
    identify: 'identify-panel',
  }
  Object.entries(panelIds).forEach(([name, id]) => {
    // Gắn mã toolbar vào panel để đồng bộ khi đóng.
    const panel = document.querySelector(`#${id}`)
    if (panel) panel.dataset.toolAction = name
  })
  return tools
}

// Đây là nơi duy nhất quyết định công cụ nào đóng và nút nào sáng khi chuyển.
export function setupToolNavigation({ features, toolbarTools, crudManager, rasterManager, supportTool }) {
  const tools = { ...features, crud: crudManager, support: supportTool }
  for (const [name, tool] of Object.entries(toolbarTools)) {
    tools['toolbar:' + name] = tool
  }

  const opened = new Set()
  const buttons = document.querySelectorAll('button[data-section], button[data-crud-action], button[data-tool-action]')

  function buttonToolName(button) {
    if (button.dataset.toolAction) return 'toolbar:' + button.dataset.toolAction
    return button.dataset.section || button.dataset.crudAction
  }

  function owner(name) {
    const tool = tools[name]
    return tool?.manager || tool
  }

  function updateButtons() {
    for (const button of buttons) {
      const name = buttonToolName(button)
      const isOpen = name !== 'data-search' && opened.has(name)
      button.classList.toggle('active', isOpen)
      button.classList.toggle('opened', isOpen && Boolean(button.dataset.section))
    }
  }

  function close(name) {
    opened.delete(name)
    owner(name)?.close()
  }

  function activate(name, preserveDataTool) {
    for (const previous of opened) {
      // Khi sửa từ một dòng, giữ nguyên bảng và dữ liệu đang xem.
      if (previous === name || previous === preserveDataTool) continue
      // Hai mục có thể dùng chung một panel (ví dụ tra cứu vector và raster).
      if (owner(previous) === owner(name)) opened.delete(previous)
      else close(previous)
    }
    opened.add(name)
    updateButtons()
  }

  function open(name) {
    const tool = tools[name]
    if (!tool) return

    // Tìm kiếm và CRUD cũng mở từ ngoài menu. Hai luồng này tự báo trước
    // khi mở để dùng chung quy tắc đóng panel, kể cả khi mở từ bảng.
    if (name !== 'data-search' && tool.manager !== crudManager) activate(name)
    tool.open()
  }

  for (const button of buttons) {
    button.addEventListener('click', () => {
      const name = buttonToolName(button)
      // Bấm lại mục có panel để đóng. Các nút thêm/sửa/xóa mở lại thao tác.
      if (!button.dataset.crudAction && name !== 'data-search' && opened.has(name)) {
        close(name)
        updateButtons()
      } else {
        open(name)
      }
    })
  }

  document.addEventListener('ptn-tool-activate', (event) => {
    const { name, preserveDataTool } = event.detail
    activate(name, preserveDataTool)
  })

  document.addEventListener('toolpanelclose', (event) => {
    const { sectionAction, featureAction, toolAction } = event.target.dataset
    let closedTool = owner(sectionAction)
    if (toolAction) closedTool = toolbarTools[toolAction]
    if (featureAction === 'crud') closedTool = crudManager
    if (featureAction === 'raster') closedTool = rasterManager
    if (!closedTool) return

    // Tra cứu có thể mở từ menu trái hoặc thanh bên phải. Tìm mục đang mở
    // theo công cụ dùng chung, thay vì đoán nút từ tên panel.
    for (const name of opened) {
      if (owner(name) === closedTool) close(name)
    }
    updateButtons()
  })

  return { open }
}

// Menu accordion: mở một nhóm thì thu các nhóm còn lại.
export function setupMenuAccordion() {
  // Nối menu dạng accordion để mở một nhóm sẽ thu các nhóm còn lại.
  document.querySelectorAll('[data-menu-parent]').forEach((menuParent) => {
    const menuButton = menuParent.querySelector('.menu-parent-button')
    const menuChildren = menuParent.querySelector('.menu-children')

    menuButton.addEventListener('click', () => {
      // Đóng các nhóm khác và đảo trạng thái nhóm menu vừa nhấp.
      const isExpanded = menuButton.getAttribute('aria-expanded') === 'true'

      document.querySelectorAll('[data-menu-parent]').forEach((otherParent) => {
        const otherButton = otherParent.querySelector('.menu-parent-button')
        const otherChildren = otherParent.querySelector('.menu-children')
        otherButton.setAttribute('aria-expanded', 'false')
        otherChildren.hidden = true
        otherParent.classList.remove('expanded')
      })

      if (!isExpanded) {
        menuButton.setAttribute('aria-expanded', 'true')
        menuChildren.hidden = false
        menuParent.classList.add('expanded')
      }
    })
  })

}

// Thông báo chung dùng textContent để không chèn HTML từ nội dung lỗi.
export function showMessage(title, text) {
  // Hiển thị hộp thông báo với tiêu đề và nội dung văn bản.
  document.querySelector('#message-title').textContent = title
  document.querySelector('#message-text').textContent = text
  document.querySelector('.message').classList.add('show')
}
export function closeMessage() {
  // Ẩn hộp thông báo của giao diện.
  document.querySelector('.message').classList.remove('show')
}
