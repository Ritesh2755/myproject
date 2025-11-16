import React, { useState, useEffect, useRef } from "react";
import axios from "axios";
import "./LiveMonitor.css";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL || 'http://127.0.0.1:8000';
const API_URL = `${BACKEND_URL}/api`;

const LiveMonitor = () => {
  const [connected, setConnected] = useState(false);
  const [monitoring, setMonitoring] = useState(false);
  const [cameraId, setCameraId] = useState('cam_0');
  const [videoFeedSrc, setVideoFeedSrc] = useState('');
  const [peopleCount, setPeopleCount] = useState(0);
  const [weaponCount, setWeaponCount] = useState(0);
  const [detections, setDetections] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const checkInterval = useRef(null);
  const detectionInterval = useRef(null);
  const feedRetryInterval = useRef(null);
  const autoStartAttempted = useRef(false);

  // Check backend connection
  const checkBackend = async () => {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);

      const response = await axios.get(`${API_URL}/`, {
        signal: controller.signal,
      });
      clearTimeout(timeout);

      if (response.status === 200) {
        setConnected(true);
        setError('');
        return true;
      }
    } catch (error) {
      setError('');
    }
    setConnected(false);
    return false;
  };

  // Probe feed
  const probeFeed = async (id) => {
    try {
      const feedUrl = `${BACKEND_URL}/video_feed?camera_id=${id}&t=${Date.now()}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 2000);

      const response = await axios.get(feedUrl, {
        responseType: 'arraybuffer',
        signal: controller.signal,
        timeout: 2000,
      });
      clearTimeout(timeout);

      if (response.status === 200 && response.data.byteLength > 50) {
        return feedUrl;
      }
    } catch (error) {
      // Feed not ready
    }
    return null;
  };

  // Start monitoring
  const startMonitoring = async () => {
    if (!connected || monitoring) return;

    try {
      setLoading(true);
      const response = await axios.post(`${BACKEND_URL}/start_camera`, {
        camera_index: 0,
      });

      const data = response.data;
      if (data.error) {
        setError(`Failed to start camera: ${data.error}`);
        setLoading(false);
        return;
      }

      setCameraId(data.camera_id || 'cam_0');
      setMonitoring(true);
      setLoading(false);

      // Probe feed
      let feedUrl = await probeFeed(data.camera_id || 'cam_0');
      if (feedUrl) {
        setVideoFeedSrc(feedUrl);
      } else {
        // Retry in background
        feedRetryInterval.current = setInterval(async () => {
          const url = await probeFeed(data.camera_id || 'cam_0');
          if (url) {
            clearInterval(feedRetryInterval.current);
            setVideoFeedSrc(url);
          }
        }, 1000);
      }

      // Start polling
      if (detectionInterval.current) clearInterval(detectionInterval.current);
      detectionInterval.current = setInterval(pollDetections, 1000);
      setError('');
    } catch (error) {
      setError(`Error: ${error.message}`);
      setLoading(false);
    }
  };

  // Poll detections
  const pollDetections = async () => {
    if (!monitoring) return;

    try {
      const response = await axios.get(`${API_URL}/get_detections`, {
        timeout: 5000,
      });

      const data = response.data;
      setPeopleCount(data.people_count || 0);

      const weapons = (data.detections || []).filter(
        (d) => d.detection_type === 'pistol' || d.detection_type === 'knife'
      ).length;
      setWeaponCount(weapons);

      if (data.detections && data.detections.length > 0) {
        setDetections(data.detections.slice(0, 15));
      } else {
        setDetections([]);
      }
    } catch (error) {
      console.error('Poll error:', error);
    }
  };

  // Stop monitoring
  const stopMonitoring = async () => {
    try {
      await axios.post(`${BACKEND_URL}/stop_all_cameras`);
    } catch (error) {
      console.error('Stop error:', error);
    }

    setMonitoring(false);
    setVideoFeedSrc('');
    setPeopleCount(0);
    setWeaponCount(0);
    setDetections([]);

    if (detectionInterval.current) clearInterval(detectionInterval.current);
    if (feedRetryInterval.current) clearInterval(feedRetryInterval.current);
  };

  // Initialize
  useEffect(() => {
    checkBackend();
    checkInterval.current = setInterval(checkBackend, 5000);

    return () => {
      if (checkInterval.current) clearInterval(checkInterval.current);
      if (detectionInterval.current) clearInterval(detectionInterval.current);
      if (feedRetryInterval.current) clearInterval(feedRetryInterval.current);
      if (monitoring) {
        axios.post(`${BACKEND_URL}/stop_all_cameras`).catch(() => {});
      }
    };
  }, []);

  // Auto-start when connected
  useEffect(() => {
    if (connected && !monitoring && !autoStartAttempted.current) {
      autoStartAttempted.current = true;
      startMonitoring();
    }
  }, [connected]);

  return (
    <div className="live-monitor-container">
      {/* Status Bar */}
      <div className="status-bar">
        <div className={`status-badge ${connected ? 'connected' : 'disconnected'}`}>
          <span className={`status-dot ${connected ? 'connected' : ''}`}></span>
          {connected ? '✅ Backend Connected' : '❌ Backend Disconnected'}
        </div>
      </div>

      {/* Error Banner */}
      {error && (
        <div className="error-banner">
          <strong>⚠️ Error:</strong> {error}
        </div>
      )}

      {/* Controls */}
      <div className="controls-row">
        {!monitoring ? (
          <button
            className="btn btn-start"
            onClick={startMonitoring}
            disabled={!connected || loading}
          >
            ▶️ Start Monitoring
          </button>
        ) : (
          <button className="btn btn-stop" onClick={stopMonitoring}>
            ⏹️ Stop Monitoring
          </button>
        )}
      </div>

      {/* Main Grid */}
      <div className="main-grid">
        {/* Video Feed */}
        <div className="card">
          <div className="card-header">
            <h2>📹 Live Camera Feed</h2>
          </div>
          <div className="card-body">
            <div className="video-container">
              {videoFeedSrc && (
                <>
                  <img
                    src={videoFeedSrc}
                    alt="Live feed"
                    className="video-feed"
                    decoding="async"
                    onError={() => console.error('Video error')}
                  />
                  <div className="live-badge">
                    <span className="live-dot"></span>
                    LIVE
                  </div>
                </>
              )}
              {!videoFeedSrc && (
                <div className="video-placeholder">
                  <div>📷 Ready to stream</div>
                  <div style={{ fontSize: '0.95rem', marginTop: '10px' }}>
                    {loading ? 'Initializing camera...' : 'Click Start to begin'}
                  </div>
                </div>
              )}
            </div>

            {/* Stats */}
            <div className="stats-grid">
              <div className="stat-box people">
                <div className="stat-value">{peopleCount}</div>
                <div className="stat-label">👥 People</div>
              </div>
              <div className="stat-box weapons">
                <div className="stat-value">{weaponCount}</div>
                <div className="stat-label">⚠️ Weapons</div>
              </div>
            </div>
          </div>
        </div>

        {/* Detections */}
        <div className="card">
          <div className="card-header">
            <h2>⚡ Recent Threats</h2>
          </div>
          <div className="card-body">
            <div className="detections-list">
              {detections.length === 0 ? (
                <div className="empty-state">
                  <span>🔍</span>
                  <p>No threats detected</p>
                  <p style={{ fontSize: '0.95rem' }}>60% confidence threshold</p>
                </div>
              ) : (
                detections.map((det, idx) => (
                  <div key={idx} className="detection-item">
                    <div className="detection-left">
                      <h3>{det.detection_type}</h3>
                      <p>{new Date(det.timestamp || Date.now()).toLocaleTimeString()}</p>
                    </div>
                    <div className="detection-confidence">
                      {(det.confidence * 100).toFixed(0)}%
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveMonitor;
