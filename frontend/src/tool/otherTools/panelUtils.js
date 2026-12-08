// Tiện ích panel: tạo, mở, đóng, kéo thả và lưu vị trí trong trình duyệt.
export function createToolPanel({ id, title, content }) {
  // Tạo panel có tiêu đề, nội dung, nút đóng và khả năng kéo thả.
  const panel = document.createElement('section')
  panel.id = id
  panel.className = 'tool-panel'
  panel.innerHTML = `
    <header class="tool-panel-header">
      <strong>${title}</strong>
      <div class="tool-panel-window-actions">
        <button type="button" data-panel-minimize aria-label="Thu nhỏ" title="Thu nhỏ, giữ chức năng đang chạy" aria-expanded="true" aria-controls="${id}-body">_</button>
        <button type="button" data-panel-close aria-label="Đóng" title="Đóng chức năng">×</button>
      </div>
    </header>
    <div id="${id}-body" class="tool-panel-body">${content}</div>
  `
  document.querySelector('#tool-panels').appendChild(panel)
  restorePanelPosition(panel)
  panel.querySelector('header').addEventListener('pointerdown', makeDraggable(panel))
  const minimizeButton = panel.querySelector('[data-panel-minimize]')
  function setMinimized(minimized) {
    // Chỉ thu giao diện; giữ .shown và không phát sự kiện tắt chức năng.
    panel.classList.toggle('minimized', minimized)
    minimizeButton.textContent = minimized ? '□' : '_'
    minimizeButton.setAttribute('aria-expanded', String(!minimized))
    minimizeButton.setAttribute('aria-label', minimized ? 'Mở lại popup' : 'Thu nhỏ')
    minimizeButton.title = minimized ? 'Mở lại popup' : 'Thu nhỏ, giữ chức năng đang chạy'
    if (!minimized && panel.classList.contains('shown')) {
      const position = clampPanelPosition(panel, panel.offsetLeft, panel.offsetTop)
      panel.style.left = `${position.left}px`
      panel.style.top = `${position.top}px`
      panel.style.right = 'auto'
    }
  }
  minimizeButton.addEventListener('click', () => {
    setMinimized(!panel.classList.contains('minimized'))
  })
  // Khi công cụ bị đóng từ menu hoặc chuyển chức năng, lần mở sau hiện đầy đủ.
  new MutationObserver(() => {
    if (!panel.classList.contains('shown') && panel.classList.contains('minimized')) {
      setMinimized(false)
    }
    keepPanelInBounds(panel)
  }).observe(panel, { attributes: true, attributeFilter: ['class'] })
  // Cửa sổ, vùng bản đồ hoặc kích thước popup đổi đều phải giới hạn lại vị trí.
  const resizeObserver = new ResizeObserver(() => keepPanelInBounds(panel))
  resizeObserver.observe(panel)
  const container = panel.closest('.map-panel')
  if (container) resizeObserver.observe(container)
  panel.querySelector('[data-panel-close]').addEventListener('click', () => {
    // Ẩn panel và phát sự kiện để chức năng gọi dọn trạng thái.
    panel.classList.remove('shown')
    setMinimized(false)
    requestToolPanelClose(panel)
  })
  return panel
}

// Nút × và những thao tác kết thúc bên trong panel báo cùng một sự kiện.
export function requestToolPanelClose(panel) {
  panel.dispatchEvent(new CustomEvent('toolpanelclose', { bubbles: true }))
}

let highestPanelZIndex = 20

// Một số luồng giữ bảng dữ liệu mở khi sửa. Panel vừa mở phải nằm trên bảng.
export function showToolPanel(panel) {
  // Đưa panel lên trên các panel khác và hiển thị nó.
  highestPanelZIndex += 1
  panel.style.zIndex = highestPanelZIndex
  panel.classList.add('shown')
  keepPanelInBounds(panel)
}

function keepPanelInBounds(panel) {
  if (!panel.classList.contains('shown') || !panel.offsetWidth || !panel.offsetHeight) return
  const position = clampPanelPosition(panel, panel.offsetLeft, panel.offsetTop)
  panel.style.left = `${position.left}px`
  panel.style.top = `${position.top}px`
  panel.style.right = 'auto'
}

function positionKey(panel) {
  // Tạo khóa localStorage riêng để lưu vị trí của panel.
  return `ptn-panel-position:${panel.id}`
}

function restorePanelPosition(panel) {
  // Khôi phục vị trí panel đã lưu khi các tọa độ hợp lệ.
  try {
    const position = JSON.parse(localStorage.getItem(positionKey(panel)))
    if (!position || !Number.isFinite(position.left) || !Number.isFinite(position.top)) return
    panel.style.left = `${position.left}px`
    panel.style.top = `${position.top}px`
    panel.style.right = 'auto'
  } catch {
    // Không để trạng thái trình duyệt cũ ảnh hưởng tới việc mở công cụ.
  }
}

function clampPanelPosition(panel, left, top) {
  // Giới hạn vị trí để panel nằm trong vùng bản đồ.
  const container = panel.closest('.map-panel')
  if (!container) return { left, top }
  const padding = 8
  const maxLeft = Math.max(padding, container.clientWidth - panel.offsetWidth - padding)
  const maxTop = Math.max(padding, container.clientHeight - panel.offsetHeight - padding)
  return {
    left: Math.min(Math.max(padding, left), maxLeft),
    top: Math.min(Math.max(padding, top), maxTop),
  }
}

function makeDraggable(panel) {
  // Tạo bộ xử lý kéo panel và lưu vị trí khi thả chuột.
  return (event) => {
    // Bắt đầu kéo panel bằng nút chuột trái trên phần tiêu đề.
    if (event.target.closest('button')) return
    if (event.button !== 0) return
    const container = panel.closest('.map-panel')
    if (!container) return
    const panelRect = panel.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    const grabOffset = {
      x: event.clientX - panelRect.left,
      y: event.clientY - panelRect.top,
    }
    highestPanelZIndex += 1
    panel.style.zIndex = highestPanelZIndex
    panel.classList.add('dragging')
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)

    const move = (moveEvent) => {
      // Cập nhật vị trí panel theo chuyển động con trỏ trong giới hạn bản đồ.
      const position = clampPanelPosition(
        panel,
        moveEvent.clientX - containerRect.left - grabOffset.x,
        moveEvent.clientY - containerRect.top - grabOffset.y,
      )
      panel.style.left = `${position.left}px`
      panel.style.top = `${position.top}px`
      panel.style.right = 'auto'
    }
    const end = () => {
      // Kết thúc kéo panel, gỡ sự kiện tạm và lưu vị trí.
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', end)
      panel.classList.remove('dragging')
      const position = clampPanelPosition(panel, panel.offsetLeft, panel.offsetTop)
      panel.style.left = `${position.left}px`
      panel.style.top = `${position.top}px`
      try {
        localStorage.setItem(positionKey(panel), JSON.stringify(position))
      } catch {
        // Vẫn cho phép kéo panel khi trình duyệt chặn localStorage.
      }
    }
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', end)
  }
}
