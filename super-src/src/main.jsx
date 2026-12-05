import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { vigilarVersion } from '@/lib/actualizar'

vigilarVersion()

// Para que la caja abra aunque se corte internet (solo en el sitio publicado)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}) })
}

// Android/Chrome avisa que la app se puede instalar: se guarda para el botón "Instalar en el celular"
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); window.__instalar = e; window.dispatchEvent(new Event('instalable')) })
window.addEventListener('appinstalled', () => { window.__instalar = null; window.dispatchEvent(new Event('instalable')) })

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
