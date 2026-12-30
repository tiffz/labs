import '../../shared/ui/fonts/appFonts'
import { StrictMode } from 'react'
import ReactDOM from 'react-dom/client'
import { ThemeProvider } from '@mui/material/styles'
// Initialize server logger BEFORE any app modules so import-time errors are captured
import { installServerLogger } from '../../shared/utils/serverLogger'
import { installLabsCrashHandlers } from '../../shared/utils/labsCrashLog';
import LabsErrorBoundary from '../../shared/components/LabsErrorBoundary';
import { getAppTheme } from '../../shared/ui/theme/appTheme'
import { initMaterialIconRuntime } from '../../shared/ui/icons/materialIconsBootstrap'
import '../../shared/components/music/appSharedThemes.css';
import '../../shared/styles/labsChrome.css';
import './styles/cats.css'
import CatsRoot from './CatsRoot'

// Install server logging for this app
installServerLogger('CATS');
installLabsCrashHandlers('cats');
initMaterialIconRuntime();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <LabsErrorBoundary appId="cats">
  <StrictMode>
    <ThemeProvider theme={getAppTheme('cats')}>
      <CatsRoot />
    </ThemeProvider>
  </StrictMode>
  </LabsErrorBoundary>
)