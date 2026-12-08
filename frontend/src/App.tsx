import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Layout } from "./components/Layout";
import { AnalyticsPage } from "./pages/AnalyticsPage";
import { DataQualityPage } from "./pages/DataQualityPage";
import { OverviewPage } from "./pages/OverviewPage";
import { RouteIntelligencePage } from "./pages/RouteIntelligencePage";
import { SensorMonitoringPage } from "./pages/SensorMonitoringPage";
import { SpoilageIntelligencePage } from "./pages/SpoilageIntelligencePage";
import { SystemOperationsPage } from "./pages/SystemOperationsPage";
import { Tracking3DPage } from "./pages/Tracking3DPage";

export function App() {
  return (
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<OverviewPage />} />
          <Route path="/tracking" element={<Tracking3DPage />} />
          <Route path="/sensors" element={<SensorMonitoringPage />} />
          <Route path="/spoilage" element={<SpoilageIntelligencePage />} />
          <Route path="/routes" element={<RouteIntelligencePage />} />
          <Route path="/data-quality" element={<DataQualityPage />} />
          <Route path="/operations" element={<SystemOperationsPage />} />
          <Route path="/analytics" element={<AnalyticsPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}

export default App;
