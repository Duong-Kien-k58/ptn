// Kiểm tra kết nối dịch vụ và tổng quan tài khoản.
import { createToolPanel, showToolPanel } from '../panelUtils.js'
import { requestJson } from '../apiClient.js'
import { GEOSERVER_CONFIG } from '../../map/map.js'

export function createSupportTool() {
  const panel = createToolPanel({
    id: 'support-panel', title: 'Hỗ trợ',
    content: `
      <section data-support-section="services" aria-label="Trạng thái hệ thống">
        <div class="support-section-heading"><div><h3>Kết nối dịch vụ</h3><p>Kiểm tra tại thời điểm yêu cầu.</p></div>
          <button type="button" class="secondary" data-refresh-support>Kiểm tra lại</button>
        </div>
        <div class="support-services">
          <div class="support-service" data-service="backend"><div><strong>Máy chủ ứng dụng</strong><small>Django · phản hồi API</small></div><span data-service-state aria-live="polite">Chưa kiểm tra</span></div>
          <div class="support-service" data-service="geoserver"><div><strong>Dịch vụ bản đồ</strong><small>GeoServer · WMS</small></div><span data-service-state aria-live="polite">Chưa kiểm tra</span></div>
          <div class="support-service" data-service="database"><div><strong>Cơ sở dữ liệu</strong><small>PostgreSQL · truy vấn qua Django</small></div><span data-service-state aria-live="polite">Chưa kiểm tra</span></div>
        </div>
        <section class="support-overview" data-support-overview hidden aria-label="Số liệu quản trị">
          <h3>Tổng quan dữ liệu</h3>
          <div class="support-metrics">
            <div><strong data-support-metric="student_count">—</strong><span>Học viên</span></div>
            <div><strong data-support-metric="admin_count">—</strong><span>Quản trị viên</span></div>
          </div>
        </section>
        <p class="support-access-note" data-support-access></p>
        <p class="sr-only" data-support-checked role="status"></p>
      </section>`,
  })
  const refreshButton = panel.querySelector('[data-refresh-support]')
  const overviewSection = panel.querySelector('[data-support-overview]')
  const accessNote = panel.querySelector('[data-support-access]')
  const checked = panel.querySelector('[data-support-checked]')
  let requestController = null

  function setStatus(service, state, text) {
    const row = panel.querySelector(`[data-service="${service}"]`)
    row.dataset.state = state
    row.querySelector('[data-service-state]').textContent = text
  }

  async function refresh() {
    // Chặn lượt kiểm tra trùng; bỏ kết quả cũ khi đóng hoặc mở lại panel.
    if (requestController) return
    const controller = new AbortController()
    requestController = controller
    const timeout = setTimeout(() => controller.abort(), 10_000)
    const options = { signal: controller.signal, cache: 'no-store' }
    refreshButton.disabled = true
    refreshButton.setAttribute('aria-busy', 'true')
    overviewSection.hidden = true
    accessNote.textContent = ''
    checked.textContent = 'Đang kiểm tra kết nối…'
    for (const service of ['backend', 'geoserver', 'database']) setStatus(service, 'pending', 'Đang kiểm tra…')

    async function checkService(service, check) {
      try {
        const online = await check()
        if (requestController === controller) setStatus(service, online ? 'online' : 'offline', online ? 'Đã kết nối' : 'Phản hồi không hợp lệ')
      } catch {
        if (requestController === controller) setStatus(service, 'offline', 'Không nhận được phản hồi')
      }
    }

    async function checkDatabase() {
      // Health chỉ kiểm tra Django; database phải được xác nhận qua API quản trị.
      try {
        const { user } = await requestJson('/api/auth/me/', options)
        if (requestController !== controller) return
        if (user?.role !== 'admin') {
          setStatus('database', 'unknown', 'Cần quyền quản trị')
          accessNote.textContent = 'Trạng thái database và số liệu tổng quan chỉ dành cho quản trị viên.'
          return
        }
      } catch {
        if (requestController === controller) {
          setStatus('database', 'unknown', 'Chưa xác định')
          accessNote.textContent = 'Không xác minh được quyền tài khoản. Hãy kiểm tra kết nối và thử lại.'
        }
        return
      }
      try {
        const { overview } = await requestJson('/api/auth/admin/overview/', options)
        if (requestController !== controller) return
        if (overview?.database_online !== true) throw new Error('Không xác nhận được kết nối database.')
        setStatus('database', 'online', 'Truy vấn thành công')
        for (const key of ['student_count', 'admin_count']) {
          const value = overview[key]
          panel.querySelector(`[data-support-metric="${key}"]`).textContent = Number.isInteger(value) && value >= 0 ? value.toLocaleString('vi-VN') : '—'
        }
        overviewSection.hidden = false
      } catch {
        if (requestController === controller) {
          setStatus('database', 'unknown', 'Không xác minh được')
          accessNote.textContent = 'Không tải được tổng quan. Kiểm tra kết nối database và quyền quản trị của phiên hiện tại.'
        }
      }
    }

    try {
      await Promise.all([
        checkService('backend', async () => (await requestJson('/api/health/', options)).status === 'ok'),
        checkService('geoserver', async () => {
          const response = await fetch(`${GEOSERVER_CONFIG.wmsUrl}?service=WMS&request=GetCapabilities&version=1.3.0`, options)
          if (!response.ok) return false
          const xml = new DOMParser().parseFromString(await response.text(), 'text/xml')
          return !xml.querySelector('parsererror') && ['WMS_Capabilities', 'WMT_MS_Capabilities'].includes(xml.documentElement.localName)
        }),
        checkDatabase(),
      ])
    } finally {
      clearTimeout(timeout)
      if (requestController === controller) {
        requestController = null
        refreshButton.disabled = false
        refreshButton.removeAttribute('aria-busy')
        checked.textContent = `Đã kiểm tra lúc ${new Date().toLocaleTimeString('vi-VN')}.`
      }
    }
  }

  function close() {
    panel.classList.remove('shown')
    requestController?.abort()
    requestController = null
  }
  refreshButton.addEventListener('click', refresh)
  panel.addEventListener('toolpanelclose', close)
  document.addEventListener('ptn-tool-activate', (event) => {
    if (event.detail?.name !== 'support') close()
  })
  return {
    open() {
      document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: 'support' } }))
      showToolPanel(panel)
      refresh()
    },
    close,
  }
}
