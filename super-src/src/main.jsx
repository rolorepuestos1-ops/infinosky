import React from 'react'
import ReactDOM from 'react-dom/client'
import App from '@/App.jsx'
import '@/index.css'
import { vigilarVersion } from '@/lib/actualizar'

vigilarVersion()

ReactDOM.createRoot(document.getElementById('root')).render(
  <App />
)
