// Tài khoản: đăng nhập, đăng ký, hồ sơ, mật khẩu và điều phối hộp thoại.
import { requestJson } from './apiClient.js'

const MAX_AVATAR_SIZE = 50 * 1024 * 1024
const AVATAR_SIZE_ERROR = 'Ảnh đại diện không được vượt quá 50 MB.'

// Hàm tạo input dùng chung; escape giá trị trước khi đưa vào HTML.
export function escapeHtml(value = '') {
  // Mã hóa ký tự HTML đặc biệt trước khi đưa giá trị vào biểu mẫu.
  const entities = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }
  return String(value).replace(/[&<>'"]/g, (character) => entities[character])
}

export function field(name, label, type = 'text', autocomplete = '', required = true, value = '') {
  // Tạo ô nhập tài khoản; không điền sẵn giá trị cho trường mật khẩu.
  const valueAttribute = type === 'password' ? '' : `value="${escapeHtml(value)}"`
  return `<label class="auth-field">${label}<input name="${name}" type="${type}" autocomplete="${autocomplete}" ${required ? 'required' : ''} ${valueAttribute}></label>`
}

// Chào mừng trở lại: biểu mẫu và yêu cầu Django của riêng chức năng.

export const loginView = {
  title: 'Chào mừng trở lại', intro: 'Đăng nhập để tiếp tục sử dụng hệ thống.', submitLabel: 'Đăng nhập',
  renderFields() {
    // Dựng các ô nhập cho biểu mẫu đăng nhập.
    return field('username', 'Tên đăng nhập', 'text', 'username') + field('password', 'Mật khẩu', 'password', 'current-password')
  },
  submit(formData) {
    // Gửi dữ liệu đăng nhập tới API Django.
    const payload = Object.fromEntries(formData)
    return requestJson('/api/auth/login/', { method: 'POST', body: JSON.stringify(payload) })
  },
}

// Tạo tài khoản học viên: biểu mẫu và yêu cầu Django của riêng chức năng.

export const registerView = {
  title: 'Tạo tài khoản học viên', intro: 'Tài khoản mới sẽ được cấp quyền Học viên.', submitLabel: 'Đăng ký',
  renderFields() {
    // Dựng các ô nhập cho biểu mẫu đăng ký.
    return field('full_name', 'Họ và tên', 'text', 'name')
      + field('student_code', 'Mã học viên', 'text', 'off', false)
      + field('class_name', 'Lớp', 'text', 'off', false)
      + field('phone', 'Số điện thoại', 'tel', 'tel', false)
      + field('email', 'Email', 'email', 'email')
      + field('username', 'Tên đăng nhập', 'text', 'username')
      + field('password', 'Mật khẩu', 'password', 'new-password')
  },
  submit(formData) {
    // Gửi dữ liệu đăng ký tới API Django.
    const payload = Object.fromEntries(formData)
    return requestJson('/api/auth/register/', { method: 'POST', body: JSON.stringify(payload) })
  },
}

// Xem/sửa hồ sơ; FormData giữ được tệp avatar khi gửi Django.

export function loadProfile() {
  // Đọc hồ sơ của tài khoản đang đăng nhập từ Django.
  return requestJson('/api/auth/profile/')
}
export const profileView = {
  title: 'Thông tin cá nhân', intro: 'Cập nhật thông tin để hồ sơ luôn chính xác.', submitLabel: 'Lưu thay đổi',
  renderFields(profile) {
    // Dựng các ô nhập cho biểu mẫu hồ sơ cá nhân.
    const avatar = `<label class="auth-avatar-field"><img class="auth-avatar-preview" data-avatar-preview ${profile.avatar ? `src="${escapeHtml(profile.avatar)}"` : ''} alt="Ảnh đại diện"><span>Nhấn để chọn ảnh đại diện<br><small>PNG, JPG hoặc JPEG · tối đa 50 MB</small></span><input name="avatar" type="file" accept="image/png,image/jpeg"></label>`
    return avatar
      + field('full_name', 'Họ và tên', 'text', 'name', true, profile.full_name)
      + field('student_code', 'Mã học viên', 'text', 'off', false, profile.student_code)
      + field('class_name', 'Lớp', 'text', 'off', false, profile.class_name)
      + field('phone', 'Số điện thoại', 'tel', 'tel', false, profile.phone)
      + field('email', 'Email', 'email', 'email', true, profile.email)
  },
  submit(formData) {
    if (formData.get('avatar')?.size > MAX_AVATAR_SIZE) throw new Error(AVATAR_SIZE_ERROR)
    return requestJson('/api/auth/profile/', { method: 'POST', body: formData })
  },
}

// Đổi mật khẩu: biểu mẫu và yêu cầu Django của riêng chức năng.

export const passwordChangeView = {
  title: 'Đổi mật khẩu', intro: 'Sử dụng mật khẩu mạnh và không chia sẻ với người khác.', submitLabel: 'Đổi mật khẩu',
  renderFields() {
    // Dựng các ô nhập cho biểu mẫu đổi mật khẩu.
    return field('current_password', 'Mật khẩu hiện tại', 'password', 'current-password')
      + field('new_password', 'Mật khẩu mới', 'password', 'new-password')
      + field('confirm_password', 'Xác nhận mật khẩu mới', 'password', 'new-password')
  },
  submit(formData) {
    // Gửi dữ liệu đổi mật khẩu tới API Django.
    const payload = Object.fromEntries(formData)
    if (payload.new_password !== payload.confirm_password) throw new Error('Xác nhận mật khẩu mới chưa khớp.')
    delete payload.confirm_password
    return requestJson('/api/auth/change-password/', { method: 'POST', body: JSON.stringify(payload) })
  },
}

// Django xóa phiên đăng nhập; giao diện chỉ đổi vai trò sau khi API thành công.
export function logout() {
  // Gửi yêu cầu kết thúc phiên đăng nhập tới Django.
  return requestJson('/api/auth/logout/', { method: 'POST', body: JSON.stringify({}) })
}

// Chưa có API cấp lại mật khẩu. Giữ thông báo hiện tại, không giả lập gửi email.
export function showPasswordResetNotice() {
  // Hiển thị hướng dẫn khi chức năng gửi email đặt lại mật khẩu chưa có.
  document.dispatchEvent(new CustomEvent('ptn-account-action', { detail: { action: 'forgot' } }))
}

// Điều phối hộp thoại và trạng thái tài khoản bằng các biểu mẫu ở trên.
const AUTH_VIEWS = { login: loginView, register: registerView, profile: profileView, 'change-password': passwordChangeView }

const API = '/api/auth'

export function createAuthUi() {
  // Quản lý biểu mẫu tài khoản, menu hồ sơ và thông tin phiên đăng nhập.
  const dialog = document.createElement('dialog')
  dialog.className = 'auth-dialog'
  document.body.append(dialog)
  const avatar = document.querySelector('[data-account-toggle]')
  const popup = document.querySelector('[data-account-popup]')
  let currentUser = null
  let avatarPreviewUrl = ''

  function initials(name) {
    // Lấy chữ cái đầu của hai phần tên cuối để làm ảnh đại diện dự phòng.
    return name.split(' ').filter(Boolean).slice(-2).map((part) => part[0]).join('').toUpperCase() || '?'
  }

  function setAccountRole(user = null) {
    // Cập nhật tài khoản hiện tại, ảnh đại diện và vai trò trên giao diện.
    currentUser = user
    const role = user?.role || 'guest'
    const fullName = user?.full_name || ''
    const details = {
      guest: { avatar: '?', title: 'Khách', label: 'Chưa đăng nhập' },
      student: { avatar: initials(fullName), title: fullName, label: 'Học viên' },
      admin: { avatar: initials(fullName), title: fullName, label: 'Quản trị viên' },
    }[role]
    document.body.dataset.role = role
    document.querySelector('[data-avatar-label]').textContent = details.avatar
    document.querySelector('[data-popup-avatar]').textContent = details.avatar
    document.querySelectorAll('[data-avatar-image], [data-popup-image]').forEach((image) => {
      // Hiển thị ảnh tài khoản hoặc dùng avatar dự phòng.
      image.hidden = !user?.avatar
      if (user?.avatar) image.src = user.avatar
    })
    document.querySelector('[data-avatar-label]').hidden = Boolean(user?.avatar)
    document.querySelector('[data-popup-avatar]').hidden = Boolean(user?.avatar)
    document.querySelector('[data-account-title]').textContent = details.title
    document.querySelector('[data-account-role]').textContent = details.label
    document.querySelectorAll('[data-account-menu]').forEach((menu) => {
      // Chỉ hiển thị menu phù hợp với vai trò tài khoản.
      menu.hidden = menu.dataset.accountMenu !== role
    })
  }


  function open(view = 'login', profile = {}) {
    // Mở chức năng đăng nhập, đăng ký và hồ sơ cá nhân và chuẩn bị trạng thái cần thiết.
    const isRegister = view === 'register'
    const isProfile = view === 'profile'
    const isPassword = view === 'change-password'
    const definition = AUTH_VIEWS[view]
    const form = definition.renderFields(profile)
    const { title, intro, submitLabel } = definition
    dialog.innerHTML = `
      <div class="auth-shell">
        <aside class="auth-aside">
          <div class="auth-brand"><b>PTN</b><span>PTN WebGIS<small>Hệ thống thực hành GIS</small></span></div>
          <div class="auth-aside-copy"><span>KHÔNG GIAN SỐ</span><h2>Dữ liệu rõ ràng.<br>Bản đồ trực quan.</h2><p>Truy cập không gian làm việc và dữ liệu địa lý của bạn một cách an toàn.</p></div>
          <ul><li>Bản đồ tương tác</li><li>Dữ liệu được phân quyền</li><li>Công cụ GIS tập trung</li></ul>
        </aside>
        <div class="auth-card">
          <button type="button" class="auth-close" aria-label="Đóng" data-auth-close>×</button>
          <p class="auth-kicker">PTN WEBGIS</p><h1>${title}</h1>
          <p class="auth-intro">${intro}</p>
          <form data-auth-form="${view}">${form}<button type="submit" class="auth-submit">${submitLabel}</button></form>
          ${isProfile || isPassword ? '' : `<div class="auth-links"><button type="button" data-auth-view="${isRegister ? 'login' : 'register'}">${isRegister ? 'Đã có tài khoản? Đăng nhập' : 'Tạo tài khoản học viên'}</button><button type="button" data-account-action="forgot">Quên mật khẩu?</button></div>`}
          <p class="auth-status" data-auth-status></p>
        </div>
      </div>`
    if (!dialog.open) dialog.showModal()
    dialog.querySelector('input')?.focus()
  }

  function closePopup() {
    // Ẩn menu tài khoản và cập nhật trạng thái mở rộng cho nút.
    popup.hidden = true
    avatar.setAttribute('aria-expanded', 'false')
  }

  avatar.addEventListener('click', () => {
    // Đóng/mở menu tài khoản khi nhấp avatar.
    const isOpen = !popup.hidden
    popup.hidden = isOpen
    avatar.setAttribute('aria-expanded', String(!isOpen))
  })
  document.addEventListener('click', (event) => {
    // Ẩn menu khi nhấp ra ngoài vùng tài khoản.
    if (!event.target.closest('.account-control')) closePopup()
  })
  popup.addEventListener('click', async (event) => {
    // Khi nhấp chuột: ẩn menu tài khoản và cập nhật trạng thái mở rộng cho nút.
    const action = event.target.closest('[data-account-action]')?.dataset.accountAction
    if (!action) return
    closePopup()
    if (action === 'login' || action === 'register') return open(action)
    if (action === 'forgot') return showPasswordResetNotice()
    try {
      if (action === 'logout') {
        await logout()
        return setAccountRole()
      }
      if (action === 'profile') {
        const data = await loadProfile()
        return open('profile', data.profile)
      }
      if (action === 'change-password') return open('change-password')
    } catch (error) {
      return document.dispatchEvent(new CustomEvent('ptn-account-action', { detail: { action: 'error', message: error.message } }))
    }
    document.dispatchEvent(new CustomEvent('ptn-account-action', { detail: { action } }))
  })
  dialog.addEventListener('click', (event) => {
    // Đóng hộp thoại hoặc chuyển biểu mẫu theo nút được nhấp.
    if (event.target === dialog || event.target.closest('[data-auth-close]')) dialog.close()
    const view = event.target.dataset.authView
    if (view) open(view)
    if (event.target.dataset.accountAction === 'forgot') {
      showPasswordResetNotice()
    }
  })
  function clearAvatarPreview() {
    if (!avatarPreviewUrl) return
    URL.revokeObjectURL(avatarPreviewUrl)
    avatarPreviewUrl = ''
  }
  dialog.addEventListener('close', clearAvatarPreview)
  dialog.addEventListener('change', (event) => {
    if (event.target.name !== 'avatar') return
    const file = event.target.files[0]
    const tooLarge = file?.size > MAX_AVATAR_SIZE
    const status = dialog.querySelector('[data-auth-status]')
    status.textContent = tooLarge ? AVATAR_SIZE_ERROR : ''
    status.classList.toggle('error', tooLarge)
    clearAvatarPreview()
    const preview = dialog.querySelector('[data-avatar-preview]')
    if (file && !tooLarge) {
      avatarPreviewUrl = URL.createObjectURL(file)
      preview.src = avatarPreviewUrl
    } else if (currentUser?.avatar) {
      preview.src = currentUser.avatar
    } else {
      preview.removeAttribute('src')
    }
  })
  dialog.addEventListener('submit', async (event) => {
    // Gửi biểu mẫu tài khoản và cập nhật trạng thái đăng nhập.
    event.preventDefault()
    const form = event.target
    const submit = form.querySelector('[type="submit"]')
    submit.disabled = true
    try {
      const view = form.dataset.authForm
      const formData = new FormData(form)
      const data = await AUTH_VIEWS[view].submit(formData)
      if (data.user) setAccountRole(data.user)
      dialog.close()
    } catch (error) {
      dialog.querySelector('[data-auth-status]').textContent = error.message
      dialog.querySelector('[data-auth-status]').classList.add('error')
    } finally {
      submit.disabled = false
    }
  })

  requestJson(`${API}/csrf/`)
    .then(() => requestJson(`${API}/me/`))
    .then((data) => setAccountRole(data.user))
    .catch(() => setAccountRole())
  return { getUser: () => currentUser }
}
