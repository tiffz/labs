import '../shared/ui/fonts/appFonts';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/700.css';
import '@fontsource/cormorant-garamond/400.css';
import '@fontsource/cormorant-garamond/600.css';
import '@fontsource/cormorant-garamond/700.css';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { ThemeProvider } from '@mui/material/styles';
import { installServerLogger } from '../shared/utils/serverLogger';
import { installLabsCrashHandlers } from '../shared/utils/labsCrashLog';
import LabsErrorBoundary from '../shared/components/LabsErrorBoundary';
import { getAppTheme } from '../shared/ui/theme/appTheme';
import { initMaterialIconRuntime } from '../shared/ui/icons/materialIconsBootstrap';
import App from './App';
import '../shared/components/music/appSharedThemes.css';
import '../shared/styles/labsChrome.css';
import './styles/melodia.css';

installServerLogger('MELODIA');
installLabsCrashHandlers('melodia');
initMaterialIconRuntime();

// The first staff comes after the range check. Fetch its drawing code while the reader is busy there.
const warmStaff = () => void import('./components/melodiaStaffDraw').then((staff) => staff.loadStaffFonts());
if (typeof requestIdleCallback === 'undefined') window.setTimeout(warmStaff, 100);
else requestIdleCallback(warmStaff, { timeout: 2500 });

ReactDOM.createRoot(document.getElementById('root')!).render(
  <LabsErrorBoundary appId="melodia">
    <React.StrictMode>
    <ThemeProvider theme={getAppTheme('melodia')}>
      <App />
    </ThemeProvider>
  </React.StrictMode>,
  </LabsErrorBoundary>
);
