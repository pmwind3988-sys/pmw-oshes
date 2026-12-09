import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Keep in sync with index.html meta tag and vercel.json headers.
const CSP = "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client; worker-src 'self' blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://accounts.google.com/gsi/style; font-src 'self' https://fonts.gstatic.com; connect-src 'self' data: https://*.sharepoint.com https://*.microsoftonline.com https://*.microsoft.com https://graph.microsoft.com wss://*.sharepoint.com https://accounts.google.com/gsi/; img-src 'self' data: blob: https:; frame-src 'self' https://*.sharepoint.com https://login.microsoftonline.com https://accounts.google.com/gsi/;"

// Dev only: Vercel rewrites /guard to the static guard page; Vite would serve the SPA.
const guardPageDevRewrite = (): Plugin => ({
  name: 'guard-page-dev-rewrite',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url && /^\/guard(\?|$)/.test(req.url)) req.url = req.url.replace('/guard', '/guard.html')
      next()
    })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), guardPageDevRewrite()],
  server: {
    port: 3000,
    headers: {
      'Content-Security-Policy': CSP,
    },
  },
  define: {
    global: 'globalThis',
  },
})
