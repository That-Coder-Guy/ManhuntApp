import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

/* Ionic core + recommended CSS */
import '@ionic/react/css/core.css'
import '@ionic/react/css/normalize.css'
import '@ionic/react/css/structure.css'
import '@ionic/react/css/typography.css'
import '@ionic/react/css/padding.css'
import '@ionic/react/css/text-alignment.css'
import '@ionic/react/css/flex-utils.css'
/* Always-dark palette to match the game's aesthetic */
import '@ionic/react/css/palettes/dark.always.css'

/* Typefaces, bundled so they work offline: Plex Sans for the interface,
   Plex Mono for distances, times and IDs */
import '@fontsource/ibm-plex-sans/latin-400.css'
import '@fontsource/ibm-plex-sans/latin-500.css'
import '@fontsource/ibm-plex-sans/latin-600.css'
import '@fontsource/ibm-plex-sans/latin-ext-400.css'
import '@fontsource/ibm-plex-sans/latin-ext-500.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import '@fontsource/ibm-plex-mono/latin-500.css'

import './index.css'
import './new/new.css'
import App from './App.jsx'
import { initAppUpdates } from './utils/appUpdate.js'
import { initInstallOffer } from './utils/install.js'
import { initNoShakeUndo } from './utils/noShakeUndo.js'
import { initAccessibility } from './utils/accessibility.js'
import { initDesign } from './utils/design.js'

// The design, text size and motion, as chosen in Settings, before anything is drawn
initDesign()
initAccessibility()
// Offline support, and looking for new versions of the app
initAppUpdates()
// On a first visit, offer to add the app to the Home Screen
initInstallOffer()
// No "Undo Typing" popup when a phone is shaken after typing
initNoShakeUndo()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
