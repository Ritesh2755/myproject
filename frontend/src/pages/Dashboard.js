import React, { useState, useEffect } from "react";
import axios from "axios";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Shield, Camera, AlertTriangle, Link2, TrendingUp, MapPin } from "lucide-react";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const Dashboard = () => {
  const [stats, setStats] = useState({
    cameras: 0,
    detections: 0,
    blockchain: 0,
    recentDetections: [],
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [cameras, detections, blockchain] = await Promise.all([
          axios.get(`${API}/cameras`),
          axios.get(`${API}/detections`),
          axios.get(`${API}/blockchain`),
        ]);

        setStats({
          cameras: cameras.data.length,
          detections: detections.data.length,
          blockchain: blockchain.data.length,
          recentDetections: detections.data.slice(0, 5),
        });
        setLoading(false);
      } catch (error) {
        console.error("Error fetching dashboard data:", error);
        setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 5000);
    return () => clearInterval(interval);
  }, []);

  const statCards = [
    {
      title: "Active Cameras",
      value: stats.cameras,
      icon: Camera,
      color: "from-blue-500 to-cyan-500",
      testId: "stat-cameras"
    },
    {
      title: "Total Detections",
      value: stats.detections,
      icon: AlertTriangle,
      color: "from-red-500 to-orange-500",
      testId: "stat-detections"
    },
    {
      title: "Blockchain Records",
      value: stats.blockchain,
      icon: Link2,
      color: "from-purple-500 to-pink-500",
      testId: "stat-blockchain"
    },
  ];

  return (
    <div className="space-y-8" data-testid="dashboard">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-red-400 to-orange-400 bg-clip-text text-transparent">
            Security Dashboard
          </h1>
          <p className="text-slate-400 mt-2">
            Real-time gun and knife detection with blockchain evidence storage
          </p>
        </div>
        <div className="bg-gradient-to-br from-red-500/20 to-orange-500/20 border border-red-500/30 rounded-xl p-4">
          <Shield className="h-12 w-12 text-red-400" />
        </div>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {statCards.map((stat, index) => {
          const Icon = stat.icon;
          return (
            <Card
              key={index}
              data-testid={stat.testId}
              className="bg-slate-800/50 border-slate-700 backdrop-blur-sm hover:bg-slate-800/70 transition-all"
            >
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <CardTitle className="text-sm font-medium text-slate-300">{stat.title}</CardTitle>
                <div className={`bg-gradient-to-br ${stat.color} p-2 rounded-lg`}>
                  <Icon className="h-4 w-4 text-white" />
                </div>
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold text-white">{loading ? "--" : stat.value}</div>
                <p className="text-xs text-slate-400 mt-1 flex items-center">
                  <TrendingUp className="h-3 w-3 mr-1" />
                  Live monitoring active
                </p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Recent Detections */}
      <Card className="bg-slate-800/50 border-slate-700 backdrop-blur-sm" data-testid="recent-detections">
        <CardHeader>
          <CardTitle className="text-white flex items-center">
            <AlertTriangle className="h-5 w-5 mr-2 text-red-400" />
            Recent Detections
          </CardTitle>
          <CardDescription className="text-slate-400">Latest threat detections from all cameras</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-8">
              <div className="animate-pulse text-slate-400">Loading detections...</div>
            </div>
          ) : stats.recentDetections.length === 0 ? (
            <div className="text-center py-8 text-slate-400">
              <Shield className="h-12 w-12 mx-auto mb-3 opacity-50" />
              <p>No detections yet. System is monitoring.</p>
            </div>
          ) : (
            <div className="space-y-4">
              {stats.recentDetections.map((detection, index) => (
                <div
                  key={detection.id}
                  data-testid={`detection-item-${index}`}
                  className="flex items-center space-x-4 p-4 bg-slate-900/50 rounded-lg border border-slate-700 hover:border-red-500/50 transition-colors"
                >
                  <div className="bg-gradient-to-br from-red-500 to-orange-500 p-3 rounded-lg">
                    <AlertTriangle className="h-6 w-6 text-white" />
                  </div>
                  <div className="flex-1">
                    <h4 className="font-semibold text-white capitalize">{detection.detection_type}</h4>
                    <p className="text-sm text-slate-400">
                      Camera: {detection.camera_name} | Confidence: {(detection.confidence * 100).toFixed(1)}%
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-slate-400 flex items-center">
                      <MapPin className="h-3 w-3 mr-1" />
                      {detection.location.lat.toFixed(4)}, {detection.location.lng.toFixed(4)}
                    </p>
                    <p className="text-xs text-slate-500 mt-1">
                      {new Date(detection.timestamp).toLocaleString()}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* System Status */}
      <Card className="bg-slate-800/50 border-slate-700 backdrop-blur-sm">
        <CardHeader>
          <CardTitle className="text-white">System Status</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-green-500/10 rounded-lg border border-green-500/30">
              <span className="text-slate-300">YOLOv8 Detection Engine</span>
              <span className="text-green-400 font-semibold">Online</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-green-500/10 rounded-lg border border-green-500/30">
              <span className="text-slate-300">Blockchain Network</span>
              <span className="text-green-400 font-semibold">Active</span>
            </div>
            <div className="flex items-center justify-between p-3 bg-green-500/10 rounded-lg border border-green-500/30">
              <span className="text-slate-300">Database Connection</span>
              <span className="text-green-400 font-semibold">Connected</span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default Dashboard;