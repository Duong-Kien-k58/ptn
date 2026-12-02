// Nhóm điều khiển khung nhìn: phóng to, thu nhỏ, về Việt Nam và toàn màn hình.

// Tăng một mức zoom.
export function zoomIn(map) {
  // Tăng một mức zoom bằng hiệu ứng chuyển khung nhìn.
  const view = map.getView()
  view.animate({ zoom: view.getZoom() + 1, duration: 200 })
}

// Giảm một mức zoom.
export function zoomOut(map) {
  // Giảm một mức zoom bằng hiệu ứng chuyển khung nhìn.
  const view = map.getView()
  view.animate({ zoom: view.getZoom() - 1, duration: 200 })
}

// Trở lại tâm và mức zoom ban đầu.
export function resetMapView(map, center, zoom) {
  // Đưa bản đồ về tâm và mức zoom ban đầu.
  const configured = map.get('ptnDefaultView')
  map.getView().animate({ center: configured?.center || center, zoom: configured?.zoom ?? zoom, duration: 500 })
}

// Đưa vùng bản đồ sang chế độ toàn màn hình.
export function enterFullscreen() {
  // Mở vùng bản đồ ở chế độ toàn màn hình khi trình duyệt hỗ trợ.
  document.querySelector('.map-panel').requestFullscreen?.()
}
