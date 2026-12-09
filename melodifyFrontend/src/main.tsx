import ReactDOM from 'react-dom/client'
import App from './App.tsx'
import { BrowserCloudPlaylists } from './components/BrowserCloudPlaylists'
import './index.css'
import { applyAppearance, readAppearance } from './shared/appearance'

applyAppearance(readAppearance())

ReactDOM.createRoot(document.getElementById('root')!).render(
  window.melodifyApi ? <App /> : <BrowserCloudPlaylists />,
)
