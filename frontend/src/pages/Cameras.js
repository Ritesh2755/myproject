import React, { useState, useEffect } from "react";
import axios from "axios";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Camera, Plus, Trash2, MapPin, Video } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const Cameras = () => {
  const [cameras, setCameras] = useState([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    stream_url: "",
    lat: "18.5204",
    lng: "73.8567",
  });

  const fetchCameras = async () => {
    try {
      const response = await axios.get(`${API}/cameras`);
      // Backend returns {cameras: [...]}, so extract the cameras array
      setCameras(response.data?.cameras || []);
      setLoading(false);
    } catch (error) {
      console.error("Error fetching cameras:", error);
      toast.error("Failed to fetch cameras");
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCameras();
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    try {
      await axios.post(`${API}/cameras`, {
        name: formData.name,
        stream_url: formData.stream_url || null,
        location: {
          lat: parseFloat(formData.lat),
          lng: parseFloat(formData.lng),
        },
      });

      toast.success("Camera added successfully!");
      setOpen(false);
      setFormData({ name: "", stream_url: "", lat: "18.5204", lng: "73.8567" });
      fetchCameras();
    } catch (error) {
      console.error("Error adding camera:", error);
      toast.error("Failed to add camera");
    }
  };

  const handleDelete = async (cameraId) => {
    try {
      await axios.delete(`${API}/cameras/${cameraId}`);
      toast.success("Camera deleted successfully!");
      fetchCameras();
    } catch (error) {
      console.error("Error deleting camera:", error);
      toast.error("Failed to delete camera");
    }
  };

  return (
    <div className="space-y-6" data-testid="cameras-page">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-bold bg-gradient-to-r from-green-400 to-emerald-400 bg-clip-text text-transparent">
            Camera Management
          </h1>
          <p className="text-slate-400 mt-2">Manage your surveillance cameras and monitoring points</p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button
              data-testid="add-camera-button"
              className="bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600 text-white"
            >
              <Plus className="h-4 w-4 mr-2" />
              Add Camera
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-slate-800 border-slate-700 text-white">
            <DialogHeader>
              <DialogTitle>Add New Camera</DialogTitle>
            </DialogHeader>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="name">Camera Name</Label>
                <Input
                  id="name"
                  data-testid="camera-name-input"
                  placeholder="Main Entrance Camera"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="bg-slate-700 border-slate-600 text-white"
                  required
                />
              </div>
              <div>
                <Label htmlFor="stream_url">Stream URL (Optional - for RTSP)</Label>
                <Input
                  id="stream_url"
                  data-testid="camera-stream-input"
                  placeholder="rtsp://camera-ip:554/stream"
                  value={formData.stream_url}
                  onChange={(e) => setFormData({ ...formData, stream_url: e.target.value })}
                  className="bg-slate-700 border-slate-600 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label htmlFor="lat">Latitude</Label>
                  <Input
                    id="lat"
                    data-testid="camera-lat-input"
                    type="number"
                    step="any"
                    value={formData.lat}
                    onChange={(e) => setFormData({ ...formData, lat: e.target.value })}
                    className="bg-slate-700 border-slate-600 text-white"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="lng">Longitude</Label>
                  <Input
                    id="lng"
                    data-testid="camera-lng-input"
                    type="number"
                    step="any"
                    value={formData.lng}
                    onChange={(e) => setFormData({ ...formData, lng: e.target.value })}
                    className="bg-slate-700 border-slate-600 text-white"
                    required
                  />
                </div>
              </div>
              <Button
                type="submit"
                data-testid="submit-camera-button"
                className="w-full bg-gradient-to-r from-green-500 to-emerald-500 hover:from-green-600 hover:to-emerald-600"
              >
                Add Camera
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="animate-pulse text-slate-400">Loading cameras...</div>
        </div>
      ) : cameras.length === 0 ? (
        <Card className="bg-slate-800/50 border-slate-700">
          <CardContent className="py-12">
            <div className="text-center">
              <Camera className="h-16 w-16 mx-auto text-slate-600 mb-4" />
              <h3 className="text-xl font-semibold text-slate-300 mb-2">No cameras added yet</h3>
              <p className="text-slate-400 mb-6">Add your first camera to start monitoring</p>
              <Button
                onClick={() => setOpen(true)}
                className="bg-gradient-to-r from-green-500 to-emerald-500"
              >
                <Plus className="h-4 w-4 mr-2" />
                Add Camera
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {cameras.map((camera, index) => (
            <Card
              key={camera.id}
              data-testid={`camera-card-${index}`}
              className="bg-slate-800/50 border-slate-700 hover:bg-slate-800/70 transition-all"
            >
              <CardHeader>
                <div className="flex items-start justify-between">
                  <div className="flex items-center space-x-3">
                    <div className="bg-gradient-to-br from-green-500 to-emerald-500 p-3 rounded-lg">
                      <Camera className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <CardTitle className="text-white">{camera.name}</CardTitle>
                      <div className="flex items-center space-x-1 mt-1">
                        <div className="w-2 h-2 bg-green-400 rounded-full animate-pulse"></div>
                        <span className="text-xs text-green-400">Active</span>
                      </div>
                    </div>
                  </div>
                  <Button
                    size="icon"
                    variant="ghost"
                    data-testid={`delete-camera-${index}`}
                    onClick={() => handleDelete(camera.id)}
                    className="text-red-400 hover:text-red-300 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {camera.stream_url && (
                  <div className="flex items-center space-x-2 text-sm text-slate-400">
                    <Video className="h-4 w-4" />
                    <span className="truncate">{camera.stream_url}</span>
                  </div>
                )}
                {camera.location && camera.location.lat && camera.location.lng && (
                  <div className="flex items-center space-x-2 text-sm text-slate-400">
                    <MapPin className="h-4 w-4" />
                    <span>
                      {camera.location.lat.toFixed(4)}, {camera.location.lng.toFixed(4)}
                    </span>
                  </div>
                )}
                {camera.created_at && (
                  <div className="pt-2 border-t border-slate-700">
                    <p className="text-xs text-slate-500">
                      Added: {new Date(camera.created_at).toLocaleDateString()}
                    </p>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default Cameras;