// Nhóm giao diện: toolbar, menu và thông báo.
import { createLayerCatalogTool } from './layerCatalog.js'
import { createMeasureTool } from './measurement.js'
import { createPopupTool } from './identify.js'
import { createSearchTool } from './locationSearch.js'

// Tool manager đảm bảo một công cụ tương tác được bật tại một thời điểm.
export function createToolManager({ map, catalogLayers }) {
  // Điều phối công cụ toolbar và đóng công cụ xung đột khi chuyển chế độ.
  const measure = createMeasureTool(map)
  const tools = {
    layers: createLayerCatalogTool({
      map,
      ...catalogLayers,
    }),
    measure,
    search: createSearchTool(map),
    identify: createPopupTool({ map }),
  }
  const buttons = document.querySelectorAll('[data-tool-action]')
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
  function closeAll(except = '') {
    // Đóng các công cụ toolbar trừ công cụ được yêu cầu giữ lại.
    Object.entries(tools).forEach(([name, tool]) => {
      // Đóng các công cụ không cần giữ lại.
      if (name !== except) tool.close()
    })
    buttons.forEach((button) => button.classList.toggle('active', button.dataset.toolAction === except))
  }
  buttons.forEach((button) => button.addEventListener('click', () => {
    // Khi nhấp chuột: đóng các công cụ toolbar trừ công cụ được yêu cầu giữ lại.
    const name = button.dataset.toolAction
    if (button.classList.contains('active')) {
      closeAll()
      return
    }
    document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: `toolbar:${name}` } }))
    closeAll(name)
    tools[name]?.open()
  }))
  document.addEventListener('toolpanelclose', (event) => {
    // Đóng công cụ toolbar khi thao tác ngoài toolbar yêu cầu chuyển chế độ.
    const name = event.target.dataset.toolAction
    if (name && tools[name]) closeAll()
  })
  return { tools, closeAll }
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
