// Cấu hình Vite và chuyển tiếp yêu cầu dịch vụ.
import { defineConfig } from 'vite'
export default defineConfig(({ command }) => {
  // Tạo cấu hình Vite theo lệnh chạy và giữ dịch vụ dev hoạt động khi stdin đóng.
  // Vite tự thoát khi stdin đóng. Chế độ này bỏ liên kết với đầu vào terminal.
  if (command === 'serve') process.env.CI = 'true'

  return {
    clearScreen: false,
    server: {
      port: 5173,
      strictPort: true,
      open: true,
      proxy: {
        '/api': {
          target: 'http://localhost:8000',
          changeOrigin: true
        },
        '/media': {
          target: 'http://localhost:8000',
          changeOrigin: true
        },
        '/geoserver': {
          target: 'http://localhost:8080',
          changeOrigin: true
        }
      }
    }
  }
})
