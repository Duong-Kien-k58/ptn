// Nhóm 4: tìm tài khoản và đổi vai trò; Django luôn kiểm tra quyền quản trị.
import { createToolPanel, showToolPanel } from '../panelUtils.js'
import { requestJson } from '../apiClient.js'

export function createUserManagement({ getCurrentUser }) {
  // Quản lý tìm tài khoản và cập nhật vai trò qua API Django.
  const panel = createToolPanel({
    id: 'admin-users-panel', title: 'Quản lý người dùng',
    content: `<p class="tool-hint">Tìm tài khoản, xem hồ sơ và quản lý vai trò truy cập.</p>
      <form class="admin-user-filter" data-user-filter>
        <label>Tìm người dùng<input type="search" name="keyword" placeholder="Tên, email, mã học viên..." autocomplete="off"></label>
        <label>Vai trò<select name="role"><option value="">Tất cả vai trò</option>
          <option value="student">Học viên</option><option value="admin">Quản trị viên</option></select></label>
        <button type="submit">Tìm kiếm</button>
      </form><p class="tool-hint" role="status" data-admin-user-status></p>
      <div class="admin-user-summary" data-user-summary></div>
      <div class="admin-user-table-wrap"><table class="admin-user-table">
        <caption class="sr-only">Danh sách người dùng và vai trò</caption>
        <thead><tr><th scope="col">Tài khoản</th><th scope="col">Liên hệ</th>
          <th scope="col">Học viên</th><th scope="col">Vai trò</th><th scope="col">Thao tác</th></tr></thead>
        <tbody data-admin-user-list></tbody></table></div>
      <p class="tool-hint">Hiển thị tối đa 100 kết quả. Dùng bộ lọc để thu hẹp danh sách.
        Quản trị viên không thể tự thay đổi vai trò.</p>`,
  })
  panel.dataset.sectionAction = 'admin-users'
  const form = panel.querySelector('[data-user-filter]')
  const searchButton = form.querySelector('button')
  const status = panel.querySelector('[data-admin-user-status]')
  const list = panel.querySelector('[data-admin-user-list]')
  let requestId = 0
  let isUpdating = false

  function addCell(row, primary, secondary = '') {
    // Thêm ô bảng có thông tin chính và dòng mô tả phụ.
    const cell = document.createElement('td')
    const title = document.createElement('strong')
    title.textContent = primary || 'Chưa cập nhật'
    cell.append(title)
    if (secondary) {
      const detail = document.createElement('small')
      detail.textContent = secondary
      cell.append(detail)
    }
    row.append(cell)
    return cell
  }

  function showEmpty(message) {
    // Hiển thị một dòng thông báo khi bảng tài khoản chưa có dữ liệu.
    list.replaceChildren()
    const row = document.createElement('tr')
    const cell = document.createElement('td')
    cell.colSpan = 5
    cell.className = 'admin-user-empty'
    cell.textContent = message
    row.append(cell)
    list.append(row)
  }

  function renderUsers(users) {
    // Dựng bảng tài khoản và khóa thao tác đổi vai trò của chính mình.
    list.replaceChildren()
    const adminCount = users.filter((user) => user.role === 'admin').length
    panel.querySelector('[data-user-summary]').textContent =
      `${users.length} kết quả · ${adminCount} quản trị viên · ${users.length - adminCount} học viên`
    if (!users.length) return showEmpty('Không tìm thấy người dùng phù hợp.')
    users.forEach((user) => {
      const row = document.createElement('tr')
      const isCurrentUser = user.username === getCurrentUser()?.username
      addCell(row, user.full_name, `@${user.username}${isCurrentUser ? ' · Bạn' : ''}`)
      addCell(row, user.email)
      addCell(row, user.student_code, user.class_name)
      const roleCell = document.createElement('td')
      const role = document.createElement('select')
      role.setAttribute('aria-label', `Vai trò của ${user.username}`)
      role.append(new Option('Học viên', 'student'), new Option('Quản trị viên', 'admin'))
      role.value = user.role
      role.disabled = isCurrentUser
      roleCell.append(role)
      row.append(roleCell)
      const actionCell = document.createElement('td')
      const save = document.createElement('button')
      save.type = 'button'
      save.textContent = 'Lưu vai trò'
      save.disabled = true
      if (isCurrentUser) save.title = 'Không thể tự thay đổi vai trò.'
      // Chỉ cho lưu khi giá trị thực sự thay đổi. Một lần chỉ gửi một cập nhật.
      role.addEventListener('change', () => {
        // Chỉ bật nút lưu khi vai trò đổi và không có cập nhật đang chạy.
        save.disabled = isUpdating || role.value === user.role
      })
      save.addEventListener('click', async () => {
        // Lưu vai trò qua Django và tải lại bảng tài khoản.
        if (isUpdating || isCurrentUser || role.value === user.role) return
        isUpdating = true
        panel.querySelectorAll('tbody button, tbody select').forEach((control) => {
          // Khóa các điều khiển tài khoản trong lúc cập nhật vai trò.
          control.disabled = true
        })
        searchButton.disabled = true
        status.textContent = `Đang cập nhật vai trò của ${user.username}…`
        try {
          await requestJson(`/api/auth/admin/users/${user.id}/role/`, {
            method: 'PUT', body: JSON.stringify({ role: role.value }),
          })
          await loadUsers()
          status.textContent = `Đã cập nhật vai trò của ${user.username}.`
        } catch (error) {
          status.textContent = error.message
        } finally {
          isUpdating = false
          searchButton.disabled = false
          // Tạo lại từng dòng để khôi phục đúng trạng thái khóa tài khoản hiện tại.
          if (row.isConnected) renderUsers(users)
        }
      })
      actionCell.append(save)
      row.append(actionCell)
      list.append(row)
    })
  }

  async function loadUsers() {
    // Tải danh sách tài khoản theo bộ lọc, bỏ qua phản hồi của yêu cầu cũ.
    const currentRequest = ++requestId
    searchButton.disabled = true
    status.textContent = 'Đang tải người dùng…'
    showEmpty('Đang tải danh sách…')
    panel.querySelector('[data-user-summary]').textContent = ''
    const values = new FormData(form)
    const query = new URLSearchParams()
    if (values.get('keyword').trim()) query.set('q', values.get('keyword').trim())
    if (values.get('role')) query.set('role', values.get('role'))
    try {
      const { users } = await requestJson(`/api/auth/admin/users/?${query}`)
      if (currentRequest !== requestId) return
      renderUsers(users)
      status.textContent = `Đã tải ${users.length} người dùng.`
    } catch (error) {
      if (currentRequest !== requestId) return
      showEmpty('Không thể tải danh sách người dùng.')
      status.textContent = error.message
    } finally {
      if (currentRequest === requestId) searchButton.disabled = isUpdating
    }
  }

  form.addEventListener('submit', (event) => {
    // Gửi bộ lọc tài khoản nếu không có cập nhật đang chạy.
    event.preventDefault()
    if (!isUpdating) loadUsers()
  })
  return {
    open() {
      // Mở chức năng quản lý tài khoản và vai trò và chuẩn bị trạng thái cần thiết.
      document.dispatchEvent(new CustomEvent('ptn-tool-activate', { detail: { name: 'admin-users' } }))
      showToolPanel(panel)
      if (!isUpdating) loadUsers()
    },
    close() {
      // Đóng chức năng quản lý tài khoản và vai trò và dọn trạng thái tạm liên quan.
      panel.classList.remove('shown')
    },
  }
}
