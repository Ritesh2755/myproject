import React, { useState, useEffect } from "react";
import "@/App.css";
import { BrowserRouter, Routes, Route, Link, useLocation } from "react-router-dom";
import axios from "axios";
import Dashboard from "./pages/Dashboard";
import MapView from "./pages/MapView";
import Detections from "./pages/Detections";
import Upload from "./pages/Upload";
import Blockchain from "./pages/Blockchain";
import LiveMonitoring from "./pages/LiveMonitoring";
import { Toaster } from "./components/ui/sonner";
import { Shield, Map, Upload as UploadIcon, Link2, AlertCircle, Video } from "lucide-react";

// Flask backend URL
const FLASK_URL = "http://localhost:5002";

function Navigation() {
  const location = useLocation();
  const [detectionCount, setDetectionCount] = useState(0);

  useEffect(() => {
    // Detection count is now managed by Flask backend
    // This is kept for UI consistency but won't fetch from old API
    setDetectionCount(0);
  }, []);

  const navItems = [
    { path: "/", label: "Dashboard", icon: Shield },
    { path: "/map", label: "Map View", icon: Map },
    { path: "/live", label: "Live Monitor", icon: Video },
    { path: "/upload", label: "Upload", icon: UploadIcon },
    { path: "/detections", label: "Detections", icon: AlertCircle },
    { path: "/blockchain", label: "Blockchain", icon: Link2 },
  ];

  return (
    <nav className="bg-slate-800/90 backdrop-blur-lg border-b border-slate-700 sticky top-0 z-50">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          <Link to="/" className="flex items-center space-x-3" data-testid="home-link">
            <div className="bg-gradient-to-br from-red-500 to-orange-600 p-2 rounded-lg">
              <Shield className="h-6 w-6 text-white" />
            </div>
            <span className="text-xl font-bold bg-gradient-to-r from-red-400 to-orange-400 bg-clip-text text-transparent">
              SecureView Alert
            </span>
          </Link>

          <div className="flex space-x-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  data-testid={`nav-${item.label.toLowerCase().replace(' ', '-')}`}
                  className={`flex items-center space-x-2 px-4 py-2 rounded-lg transition-colors ${
                    isActive
                      ? "bg-red-500/20 text-red-400 border border-red-500/30"
                      : "text-slate-300 hover:bg-slate-700/50 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span className="text-sm font-medium hidden lg:block">{item.label}</span>
                  {item.label === "Detections" && detectionCount > 0 && (
                    <span className="alert-badge bg-red-500 text-white text-xs px-2 py-0.5 rounded-full font-bold">
                      {detectionCount}
                    </span>
                  )}
                </Link>
              );
            })}
          </div>
        </div>
      </div>
    </nav>
  );
}

function AppContent() {
  const location = useLocation();

  return (
    <div className="App min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      <Navigation />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/map" element={<MapView />} />
          <Route path="/live" element={<LiveMonitoring />} />
          <Route path="/upload" element={<Upload />} />
          <Route path="/detections" element={<Detections />} />
          <Route path="/blockchain" element={<Blockchain />} />
        </Routes>
      </div>
      <Toaster position="top-right" />
    </div>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

export default App;