import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import Webcam from "react-webcam";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Video, Camera, AlertTriangle, Play, Square } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const LiveMonitor = () => {
  const [cameras, setCameras] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState(null);
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [detections, setDetections] = useState([]);
  const [ws, setWs] = useState(null);
  const webcamRef = useRef(null);
  const intervalRef = useRef(null);

  useEffect(() => {
    const fetchCameras = async () => {
      try {
        const response = await axios.get(`${API}/cameras`);
        setCameras(response.data);
      } catch (error) {
        console.error("Error fetching cameras:", error);
      }
    };

    fetchCameras();
  }, []);

  const startMonitoring = () => {
    if (!selectedCamera) {
      toast.error("Please select a camera first");
      return;
    }

    setIsMonitoring(true);
    toast.success("Live monitoring started");

    // Connect WebSocket
    const websocket = new WebSocket(
      `${BACKEND_URL.replace('https', 'wss').replace('http', 'ws')}/ws/camera/${selectedCamera.id}`
    );

    websocket.onopen = () => {
      console.log("WebSocket connected");
    };

    websocket.onmessage = (event) => {
      const data = JSON.parse(event.data);
      if (data.detections && data.detections.length > 0) {
        setDetections((prev) => [...data.detections, ...prev].slice(0, 10));
        toast.error(`${data.detections.length} threat(s) detected!`);
      }
    };

    websocket.onerror = (error) => {
      console.error("WebSocket error:", error);
      toast.error("Connection error");
    };

    setWs(websocket);

    // Send frames periodically
    const interval = setInterval(() => {
      if (webcamRef.current && websocket.readyState === WebSocket.OPEN) {
        const imageSrc = webcamRef.current.getScreenshot();
        if (imageSrc) {
          const base64Image = imageSrc.split(',')[1];
          websocket.send(
            JSON.stringify({
              frame: base64Image,
              camera_id: selectedCamera.id,
            })
          );
        }
      }
    }, 2000); // Send frame every 2 seconds

    intervalRef.current = interval;
  };

  const stopMonitoring = () => {
    setIsMonitoring(false);
    if (ws) {
      ws.close();
      setWs(null);
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    toast.info("Monitoring stopped");
  };

  useEffect(() => {
    return () => {
      if (ws) ws.close();
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [ws]);

  return (
    <div className="space-y-6" data-testid="live-monitor">
      <div>
        <h1 className="text-4xl font-bold bg-gradient-to-r from-purple-400 to-pink-400 bg-clip-text text-transparent">
          Live Camera Monitor
        </h1>
        <p className="text-slate-400 mt-2">Real-time threat detection from camera feeds</p>
      </div>

      {/* Controls */}
      <Card className="bg-slate-800/50 border-slate-700">
        <CardHeader>
          <CardTitle className="text-white">Camera Controls</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-end gap-4">
            <div className="flex-1">
              <label className="block text-sm text-slate-300 mb-2">Select Camera</label>
              <Select
                data-testid="select-camera"
                onValueChange={(value) => {
                  const camera = cameras.find((c) => c.id === value);
                  setSelectedCamera(camera);
                }}
                disabled={isMonitoring}
              >
                <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                  <SelectValue placeholder="Choose a camera" />
                </SelectTrigger>
                <SelectContent className="bg-slate-700 border-slate-600 text-white">
                  {cameras.map((camera) => (
                    <SelectItem key={camera.id} value={camera.id}>
                      {camera.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {!isMonitoring ? (
              <Button
                data-testid="start-monitoring-button"
                onClick={startMonitoring}
                className="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600"
              >
                <Play className="h-4 w-4 mr-2" />
                Start Monitoring
              </Button>
            ) : (
              <Button
                data-testid="stop-monitoring-button"
                onClick={stopMonitoring}
                className="bg-gradient-to-r from-red-500 to-orange-500 hover:from-red-600 hover:to-orange-600"
              >
                <Square className="h-4 w-4 mr-2" />
                Stop Monitoring
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Video Feed */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <Video className="h-5 w-5 mr-2" />
                Live Feed {selectedCamera && `- ${selectedCamera.name}`}
              </CardTitle>
            </CardHeader>
            <CardContent>
              {isMonitoring ? (
                <div className="relative">
                  <Webcam
                    ref={webcamRef}
                    data-testid="webcam-feed"
                    audio={false}
                    screenshotFormat="image/jpeg"
                    className="w-full rounded-lg"
                    videoConstraints={{
                      width: 1280,
                      height: 720,
                      facingMode: "user",
                    }}
                  />
                  <div className="absolute top-4 right-4 bg-red-500 text-white px-3 py-1 rounded-full text-sm font-semibold flex items-center space-x-2">
                    <div className="w-2 h-2 bg-white rounded-full animate-pulse"></div>
                    <span>LIVE</span>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-20 text-slate-400">
                  <Camera className="h-20 w-20 mb-4 opacity-50" />
                  <p>Select a camera and start monitoring to view live feed</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Recent Detections */}
        <div>
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <AlertTriangle className="h-5 w-5 mr-2 text-red-400" />
                Recent Detections
              </CardTitle>
            </CardHeader>
            <CardContent>
              {detections.length === 0 ? (
                <div className="text-center py-8 text-slate-400">
                  <p className="text-sm">No detections yet</p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[500px] overflow-y-auto">
                  {detections.map((detection, index) => (
                    <div
                      key={`${detection.id}-${index}`}
                      data-testid={`live-detection-${index}`}
                      className="p-3 bg-red-500/10 border border-red-500/30 rounded-lg"
                    >
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-sm font-semibold text-red-400 capitalize">
                          {detection.detection_type}
                        </span>
                        <span className="text-xs text-slate-400">
                          {(detection.confidence * 100).toFixed(1)}%
                        </span>
                      </div>
                      <p className="text-xs text-slate-400">
                        {new Date(detection.timestamp).toLocaleTimeString()}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
};

export default LiveMonitor;