import {defineConfig,loadEnv} from 'vite'
import tailwind from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
export default defineConfig(({mode})=>({
  plugins:[react(),tailwind()],
  build:{rollupOptions:{output:{manualChunks:{react:['react','react-dom','react-router']}}}},
  server:{host:'127.0.0.1',port:5173,strictPort:true,proxy:{
    '/api':loadEnv(mode,'.','OPS_').OPS_API_ORIGIN || 'http://127.0.0.1:3100'
  }}
}))
