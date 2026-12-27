import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  // 배포에서는 ALB가 /api를 백엔드로 보냄. 로컬에서만 개발 서버가 대신함
  server: { proxy: { '/api': process.env.BACKEND_URL ?? 'http://localhost:8080' } },
})
