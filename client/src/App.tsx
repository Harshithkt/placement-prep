import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthGate, AuthProvider } from './components/AuthContext';
import { Layout } from './components/Layout';
import { ToastProvider } from './components/Toast';
import { Dashboard } from './pages/Dashboard';
import { DoubtSolver } from './pages/DoubtSolver';
import { Planner } from './pages/Planner';
import { Revision } from './pages/Revision';
import { Settings } from './pages/Settings';
import { SolveWorkbench } from './pages/SolveWorkbench';
import { Stats } from './pages/Stats';
import { TrackDetail } from './pages/TrackDetail';
import { Tracks } from './pages/Tracks';

export function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AuthGate>
          <BrowserRouter>
            <Routes>
              <Route element={<Layout />}>
                <Route path="/" element={<Dashboard />} />
                <Route path="/tracks" element={<Tracks />} />
                <Route path="/tracks/:key" element={<TrackDetail />} />
                <Route path="/solve/:itemId" element={<SolveWorkbench />} />
                <Route path="/revision" element={<Revision />} />
                <Route path="/planner" element={<Planner />} />
                <Route path="/ask" element={<DoubtSolver />} />
                <Route path="/stats" element={<Stats />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </AuthGate>
      </AuthProvider>
    </ToastProvider>
  );
}
export default App;
