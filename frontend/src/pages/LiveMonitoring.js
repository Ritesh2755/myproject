import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Video, AlertTriangle, Circle } from "lucide-react";
import { toast } from "sonner";

// Use FastAPI backend on port 8000
const BACKEND_URL = "http://localhost:8000";
const API = `${BACKEND_URL}/api`;

const LiveMonitoring = () => {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [isMonitoring, setIsMonitoring] = useState(false);
  const [detections, setDetections] = useState([]);
  const [stats, setStats] = useState({
    framesProcessed: 0,
    threatsDetected: 0,
    fps: 0,
    peopleCount: 0,
  });
  const frameCountRef = useRef(0);
  const lastTimeRef = useRef(Date.now());
  const streamRef = useRef(null);
  const processingRef = useRef(false);

  // Start webcam monitoring via FastAPI
  const startMonitoring = async () => {
    try {
      // Call FastAPI backend to start detection
      const response = await axios.post(`${API}/start`);
      
      if (response.data.status === 'started') {
        setIsMonitoring(true);
        setDetections([]);
        setStats({ framesProcessed: 0, threatsDetected: 0, fps: 0, peopleCount: 0 });
        frameCountRef.current = 0;
        lastTimeRef.current = Date.now();
        processingRef.current = false;
        toast.success("Webcam monitoring started");
        
        // Start polling for status and displaying video feed
        startPolling();
      }
    } catch (error) {
      console.error("Error starting monitoring:", error);
      toast.error("Failed to start monitoring. Is FastAPI server running on port 8000?");
    }
  };

  // Stop webcam monitoring via FastAPI
  const stopMonitoring = async () => {
    try {
      await axios.post(`${API}/stop`);
      setIsMonitoring(false);
      toast.info("Monitoring stopped");
    } catch (error) {
      console.error("Error stopping monitoring:", error);
      toast.error("Failed to stop monitoring");
    }
  };

  // Poll FastAPI backend for status updates
  const startPolling = () => {
    const pollInterval = setInterval(() => {
      if (!isMonitoring) {
        clearInterval(pollInterval);
        return;
      }

      axios
        .get(`${API}/status`)
        .then((response) => {
          const data = response.data;
          setStats({
            framesProcessed: frameCountRef.current,
            threatsDetected: data.guns + data.knives,
            fps: 0,
            peopleCount: data.people,
          });

          // Update detections if threats found
          if (data.guns > 0 || data.knives > 0) {
            setDetections([
              {
                detection_type: data.guns > 0 ? "pistol" : "knife",
                confidence: 0.9,
              },
            ]);
            if (data.alert) {
              playAlertSound();
            }
          } else {
            setDetections([]);
          }

          frameCountRef.current += 1;
        })
        .catch((error) => {
          console.error("Polling error:", error);
        });
    }, 500);
  };

  // Play alert sound
  const playAlertSound = () => {
    const audioContext = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.frequency.value = 800;
    oscillator.type = "sine";

    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.5);

    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.5);
  };

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  return (
    <div className="space-y-6" data-testid="live-monitoring-page">
      <div>
        <h1 className="text-4xl font-bold bg-gradient-to-r from-orange-400 to-red-400 bg-clip-text text-transparent">
          Live Monitoring
        </h1>
        <p className="text-slate-400 mt-2">Real-time weapon detection via webcam</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Video Feed */}
        <div className="lg:col-span-2">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <Video className="h-5 w-5 mr-2" />
                Webcam Feed
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="relative bg-black rounded-lg overflow-hidden w-full" style={{ aspectRatio: '16/9' }}>
                <img
                  src={`${API}/video_feed?t=${Date.now()}`}
                  alt="Live Feed"
                  className="w-full h-full object-cover"
                  style={{ display: isMonitoring ? 'block' : 'none' }}
                />
                {isMonitoring && (
                  <div className="absolute top-4 right-4 flex items-center space-x-2 bg-red-500/80 px-3 py-2 rounded-lg">
                    <Circle className="h-3 w-3 fill-red-400 text-red-400 animate-pulse" />
                    <span className="text-white text-sm font-semibold">LIVE</span>
                  </div>
                )}
              </div>

              <div className="flex gap-3">
                <Button
                  onClick={startMonitoring}
                  disabled={isMonitoring}
                  className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 hover:from-green-600 hover:to-emerald-700"
                >
                  <Video className="h-4 w-4 mr-2" />
                  Start Monitoring
                </Button>
                <Button
                  onClick={stopMonitoring}
                  disabled={!isMonitoring}
                  className="flex-1 bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-600 hover:to-rose-700"
                >
                  Stop Monitoring
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Stats & Alerts */}
        <div className="space-y-6">
          {/* Statistics */}
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white text-lg">Statistics</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <p className="text-slate-400 text-sm">Frames Processed</p>
                <p className="text-2xl font-bold text-white">
                  {stats.framesProcessed}
                </p>
              </div>
              <div>
                <p className="text-slate-400 text-sm">FPS</p>
                <p className="text-2xl font-bold text-blue-400">
                  {stats.fps}
                </p>
              </div>
              <div>
                <p className="text-slate-400 text-sm">People Detected</p>
                <p className="text-2xl font-bold text-green-400">
                  {stats.peopleCount}
                </p>
              </div>
              <div>
                <p className="text-slate-400 text-sm">Threats Detected</p>
                <p className="text-2xl font-bold text-red-400">
                  {stats.threatsDetected}
                </p>
              </div>
            </CardContent>
          </Card>

          {/* Current Detections */}
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white text-lg flex items-center">
                <AlertTriangle className="h-5 w-5 mr-2" />
                Current Alerts
              </CardTitle>
            </CardHeader>
            <CardContent>
              {detections.length === 0 ? (
                <div className="text-center py-8 text-slate-400">
                  <p>No threats detected</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {detections.map((det, idx) => (
                    <div
                      key={idx}
                      className="bg-red-500/10 border border-red-500/30 rounded-lg p-3"
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="font-semibold text-red-400 capitalize">
                            {det.detection_type}
                          </p>
                          <p className="text-xs text-slate-400">
                            Confidence: {(det.confidence * 100).toFixed(1)}%
                          </p>
                        </div>
                        <AlertTriangle className="h-5 w-5 text-red-500" />
                      </div>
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

export default LiveMonitoring;
