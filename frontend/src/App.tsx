import { HashRouter as Router, Route, Routes } from 'react-router-dom';
import { SimProvider } from './store/SimContext';
import { Sidebar } from './components/Sidebar';
import { Header } from './components/Header';
import { DashboardPage } from './pages/Dashboard';
import { SimulationPage } from './pages/Simulation';
import { SensorsPage } from './pages/Sensors';
import { DashcamCVPage } from './pages/DashcamCV';
import { TrackingPage } from './pages/Tracking';
import { RiskPage } from './pages/Risk';
import { PlanningPage } from './pages/Planning';
import { ArchitecturePage } from './pages/Architecture';
import { AnalyticsPage } from './pages/Analytics';
import { BenchmarkPage } from './pages/Benchmark';
import { PotholeAlertModal } from './components/PotholeAlertModal';

export default function App() {
  return (
    <Router>
      <SimProvider>
        <PotholeAlertModal />
        <div className="flex h-screen overflow-hidden text-txt-main">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <Header />
            <main className="grid-bg min-h-0 flex-1 overflow-y-auto p-5">
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/simulation" element={<SimulationPage />} />
                <Route path="/sensors" element={<SensorsPage />} />
                <Route path="/dashcam" element={<DashcamCVPage />} />
                <Route path="/tracking" element={<TrackingPage />} />
                <Route path="/risk" element={<RiskPage />} />
                <Route path="/planning" element={<PlanningPage />} />
                <Route path="/architecture" element={<ArchitecturePage />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
                <Route path="/benchmark" element={<BenchmarkPage />} />
              </Routes>
            </main>
          </div>
        </div>
      </SimProvider>
    </Router>
  );
}