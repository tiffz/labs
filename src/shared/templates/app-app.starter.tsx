import SkipToMain from '../shared/components/SkipToMain';
import { AppShellLayout } from '../shared/layout/AppShellLayout';

export default function App() {
  return (
    <main id="main" className="TODO_APP">
      <SkipToMain />
      <AppShellLayout
        header={
          <header className="TODO_APP-header">
            <h1>{"TODO: App Name"}</h1>
          </header>
        }
      >
        <p>Nothing here yet.</p>
      </AppShellLayout>
    </main>
  );
}
