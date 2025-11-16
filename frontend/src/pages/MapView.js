import React, { useState, useEffect } from "react";
import axios from "axios";
import { MapContainer, TileLayer, Marker, Popup, Circle } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import L from "leaflet";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MapPin, Shield, AlertTriangle } from "lucide-react";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

// Fix leaflet icon issue
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: require("leaflet/dist/images/marker-icon-2x.png"),
  iconUrl: require("leaflet/dist/images/marker-icon.png"),
  shadowUrl: require("leaflet/dist/images/marker-shadow.png"),
});

// Custom icons
const policeIcon = new L.Icon({
  iconUrl: "data:image/svg+xml;base64," + btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="#3b82f6"><path d="M12 2L2 7v10c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V7l-10-5z"/></svg>`),
  iconSize: [32, 32],
  iconAnchor: [16, 32],
  popupAnchor: [0, -32],
});

const detectionIcon = new L.Icon({
  iconUrl: "data:image/svg+xml;base64," + btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="#ef4444"><path d="M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z"/></svg>`),
  iconSize: [32, 32],
  iconAnchor: [16, 32],
  popupAnchor: [0, -32],
});

const MapView = () => {
  const [policeStations, setPoliceStations] = useState([]);
  const [detections, setDetections] = useState([]);
  const [cameras, setCameras] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const [stationsRes, detectionsRes, camerasRes] = await Promise.all([
          axios.get(`${API}/police-stations`),
          axios.get(`${API}/detections`),
          axios.get(`${API}/cameras`),
        ]);

        setPoliceStations(stationsRes.data || []);
        setDetections(detectionsRes.data || []);
        // Backend returns {cameras: [...]}, so extract the cameras array
        setCameras(camerasRes.data?.cameras || []);
        setLoading(false);
      } catch (error) {
        console.error("Error fetching map data:", error);
        setLoading(false);
      }
    };

    fetchData();
    const interval = setInterval(fetchData, 10000);
    return () => clearInterval(interval);
  }, []);

  const center = [18.5204, 73.8567]; // Pune coordinates

  return (
    <div className="space-y-6" data-testid="map-view">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-blue-400 to-cyan-400 bg-clip-text text-transparent">
            Map View
          </h1>
          <p className="text-slate-400 mt-2">Real-time detection mapping with police stations in Pune</p>
        </div>
      </div>

      {/* Legend */}
      <Card className="bg-slate-800/50 border-slate-700">
        <CardContent className="p-4">
          <div className="flex items-center space-x-6 text-sm">
            <div className="flex items-center space-x-2">
              <div className="w-4 h-4 bg-blue-500 rounded-full"></div>
              <span className="text-slate-300">Police Stations ({policeStations.length})</span>
            </div>
            <div className="flex items-center space-x-2">
              <div className="w-4 h-4 bg-red-500 rounded-full"></div>
              <span className="text-slate-300">Detections ({detections.length})</span>
            </div>
            <div className="flex items-center space-x-2">
              <div className="w-4 h-4 bg-green-500 rounded-full"></div>
              <span className="text-slate-300">Cameras ({cameras.length})</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Map */}
      <Card className="bg-slate-800/50 border-slate-700 overflow-hidden">
        <CardContent className="p-0">
          <div style={{ height: "600px" }} data-testid="map-container">
            {!loading && (
              <MapContainer center={center} zoom={12} style={{ height: "100%", width: "100%" }}>
                <TileLayer
                  attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                  url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                />

                {/* Police Stations */}
                {policeStations.map((station, index) => (
                  <Marker
                    key={`police-${index}`}
                    position={[station.lat, station.lng]}
                    icon={policeIcon}
                  >
                    <Popup>
                      <div className="text-sm">
                        <div className="flex items-center space-x-2 mb-2">
                          <Shield className="h-4 w-4 text-blue-500" />
                          <strong>{station.name}</strong>
                        </div>
                        <p className="text-gray-600 text-xs">
                          {station.lat.toFixed(4)}, {station.lng.toFixed(4)}
                        </p>
                      </div>
                    </Popup>
                  </Marker>
                ))}

                {/* Detections */}
                {detections.map((detection) => (
                  <React.Fragment key={detection.id}>
                    <Marker
                      position={[detection.location.lat, detection.location.lng]}
                      icon={detectionIcon}
                    >
                      <Popup>
                        <div className="text-sm">
                          <div className="flex items-center space-x-2 mb-2">
                            <AlertTriangle className="h-4 w-4 text-red-500" />
                            <strong className="capitalize">{detection.detection_type}</strong>
                          </div>
                          <p className="text-gray-700 mb-1">
                            <strong>Camera:</strong> {detection.camera_name}
                          </p>
                          <p className="text-gray-700 mb-1">
                            <strong>Confidence:</strong> {(detection.confidence * 100).toFixed(1)}%
                          </p>
                          <p className="text-gray-600 text-xs">
                            {new Date(detection.timestamp).toLocaleString()}
                          </p>
                        </div>
                      </Popup>
                    </Marker>
                    <Circle
                      center={[detection.location.lat, detection.location.lng]}
                      radius={200}
                      pathOptions={{ color: "red", fillColor: "red", fillOpacity: 0.1 }}
                    />
                  </React.Fragment>
                ))}

                {/* Cameras - only show cameras with location data */}
                {cameras
                  .filter(camera => camera.location && camera.location.lat && camera.location.lng)
                  .map((camera) => (
                    <Marker
                      key={camera.id}
                      position={[camera.location.lat, camera.location.lng]}
                    >
                      <Popup>
                        <div className="text-sm">
                          <div className="flex items-center space-x-2 mb-2">
                            <MapPin className="h-4 w-4 text-green-500" />
                            <strong>{camera.name}</strong>
                          </div>
                          <p className="text-gray-700 mb-1">
                            <strong>Status:</strong> <span className="text-green-600">{camera.status || (camera.active ? 'Active' : 'Inactive')}</span>
                          </p>
                          <p className="text-gray-600 text-xs">
                            {camera.location.lat.toFixed(4)}, {camera.location.lng.toFixed(4)}
                          </p>
                        </div>
                      </Popup>
                    </Marker>
                  ))}
              </MapContainer>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default MapView;