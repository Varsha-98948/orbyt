import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/schibsted-grotesk'
import '@fontsource-variable/bodoni-moda/opsz.css'
import './styles/tokens.css'
import './styles/base.css'
import './ui/ui.css'
import './shell/shell.css'
import './dialogs/dialogs.css'
import App from './App'
import { applyTheme } from './state/ui'
import { installMagnets } from './ui/motion'

applyTheme()
installMagnets()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
