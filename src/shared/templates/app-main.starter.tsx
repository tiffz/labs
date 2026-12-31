import '../shared/ui/fonts/appFonts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import LabsErrorBoundary from '../shared/components/LabsErrorBoundary';
import {
  LabsKeyboardShortcutsHost,
  labsCommonHelpShortcutSection,
} from '../shared/keyboardShortcuts';
import { installLabsCrashHandlers } from '../shared/utils/labsCrashLog';
import { installServerLogger } from '../shared/utils/serverLogger';
import { getAppTheme } from '../shared/ui/theme/appTheme';
import { initMaterialIconRuntime } from '../shared/ui/icons/materialIconsBootstrap';
import '../shared/components/music/appSharedThemes.css';
import '../shared/styles/labsChrome.css';
import '../shared/layout/app-shell-layout.css';
import './TODO_APP.css';
import App from './App';

installServerLogger('TODO_APP');
installLabsCrashHandlers('TODO_APP');
initMaterialIconRuntime();

// If users edit durable local state (Dexie CRUD), wrap the tree in
// <LabsUndoProvider> and add labsCommonEditingShortcutSection() below —
// see src/shared/undo/README.md (enforced by labsUndoTierACoverage.test.ts).
createRoot(document.getElementById('root')!).render(
  <LabsErrorBoundary appId="TODO_APP">
    <StrictMode>
      <ThemeProvider theme={getAppTheme('TODO_APP')}>
        <CssBaseline />
        <LabsKeyboardShortcutsHost sections={() => [labsCommonHelpShortcutSection()]}>
          <App />
        </LabsKeyboardShortcutsHost>
      </ThemeProvider>
    </StrictMode>
  </LabsErrorBoundary>,
);
