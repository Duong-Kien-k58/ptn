// Hai nhóm menu dùng chung cách dựng bảng bật/tắt lớp.
import { MAP_LAYER_CONFIGS, loadVectorLayerMetadata } from '../../map/map.js'
import { createToolPanel } from './panelUtils.js'

// Cấu hình từ nhóm menu quyết định lớp nào xuất hiện trong bảng.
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
