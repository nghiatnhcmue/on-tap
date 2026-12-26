import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Trang chính dùng Tailwind 3, đấu trường dùng Tailwind 4. Cả hai đặt biến `--tw-*`, và Tailwind 4 còn khai báo kiểu
 * cho chúng trên toàn trang (@property), làm hỏng gradient của trang chính. Vì vậy đổi tên các biến của đấu trường.
 */
const ownVariables = (): Plugin => ({
  name: 'arena3d-own-variables',
  enforce: 'post',
  generateBundle(_, bundle) {
    for (const file of Object.values(bundle)) {
      if (file.type === 'asset' && file.fileName.endsWith('.css')) {
        file.source = String(file.source).replaceAll('--tw-', '--a3-').replaceAll(':root,:host', '.arena-root')
      }
    }
  },
})

export default defineConfig({
  plugins: [react(), tailwindcss(), ownVariables()],
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: '../assets/arena3d/app',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    lib: { entry: 'src/main.tsx', formats: ['es'], fileName: () => 'arena3d.js', cssFileName: 'arena3d' },
  },
})
