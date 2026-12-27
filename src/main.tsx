import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/schibsted-grotesk'
import '@fontsource-variable/bodoni-moda/opsz.css'
import '@fontsource-variable/caveat'
import '@fontsource-variable/fredoka'
import '@fontsource-variable/newsreader'
import '@fontsource-variable/nunito'
import '@fontsource-variable/orbitron'
import '@fontsource-variable/pixelify-sans'
import '@fontsource/patrick-hand/latin-400.css'
import '@fontsource/patrick-hand/latin-ext-400.css'
import '@fontsource/shippori-mincho/latin-600.css'
import './styles/tokens.css'
import './styles/base.css'
import './ui/ui.css'
import './shell/shell.css'
import './dialogs/dialogs.css'
// Last, so that a theme has the final word.
import './styles/worlds.css'
import App from './App'
import { applyTheme } from './state/ui'
import { installMagnets } from './ui/motion'

applyTheme()
installMagnets()
createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
