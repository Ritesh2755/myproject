import React, { useState, useEffect } from "react";
import axios from "axios";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload as UploadIcon, Image, Video, AlertTriangle } from "lucide-react";
import { toast } from "sonner";

const BACKEND_URL = process.env.REACT_APP_BACKEND_URL;
const API = `${BACKEND_URL}/api`;

const Upload = () => {
  const [cameras, setCameras] = useState([]);
  const [selectedCamera, setSelectedCamera] = useState("");
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState(null);

  useEffect(() => {
    const fetchCameras = async () => {
      try {
        const response = await axios.get(`${API}/cameras`);
        // Backend returns {cameras: [...]}, so extract the cameras array
        setCameras(response.data?.cameras || []);
      } catch (error) {
        console.error("Error fetching cameras:", error);
      }
    };

    fetchCameras();
  }, []);

  const handleFileChange = (e) => {
    const selectedFile = e.target.files[0];
    setFile(selectedFile);
    setResults(null);
  };

  const handleUpload = async (e) => {
    e.preventDefault();

    if (!file) {
      toast.error("Please select a file");
      return;
    }

    setUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);
      
      const camera = cameras.find(c => c.id === selectedCamera);
      if (camera && camera.location && camera.location.lat && camera.location.lng) {
        formData.append("camera_id", camera.id);
        formData.append("camera_name", camera.name);
        formData.append("lat", camera.location.lat);
        formData.append("lng", camera.location.lng);
      } else {
        formData.append("camera_name", camera?.name || "Upload");
        formData.append("lat", camera?.location?.lat || "18.5204");
        formData.append("lng", camera?.location?.lng || "73.8567");
      }

      const response = await axios.post(`${API}/detect/upload`, formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      setResults(response.data);
      
      if (response.data.detections && response.data.detections.length > 0) {
        toast.error(`${response.data.detections.length} threat(s) detected!`);
      } else {
        toast.success("Scan complete - No threats detected");
      }
    } catch (error) {
      console.error("Error uploading file:", error);
      toast.error("Upload failed");
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="upload-page">
      <div>
        <h1 className="text-4xl font-bold bg-gradient-to-r from-orange-400 to-red-400 bg-clip-text text-transparent">
          Upload & Scan
        </h1>
        <p className="text-slate-400 mt-2">Upload images or videos for threat detection analysis</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader>
            <CardTitle className="text-white flex items-center">
              <UploadIcon className="h-5 w-5 mr-2" />
              Upload File
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpload} className="space-y-4">
              <div>
                <Label htmlFor="camera" className="text-slate-300">Camera (Optional)</Label>
                <Select
                  data-testid="select-upload-camera"
                  onValueChange={setSelectedCamera}
                >
                  <SelectTrigger className="bg-slate-700 border-slate-600 text-white">
                    <SelectValue placeholder="Select camera or leave blank" />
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

              <div>
                <Label htmlFor="file" className="text-slate-300">File (Image or Video)</Label>
                <Input
                  id="file"
                  data-testid="file-input"
                  type="file"
                  accept="image/*,video/*"
                  onChange={handleFileChange}
                  className="bg-slate-700 border-slate-600 text-white file:bg-slate-600 file:text-white file:border-0 file:mr-4 file:py-2 file:px-4"
                  required
                />
                {file && (
                  <p className="text-sm text-slate-400 mt-2 flex items-center">
                    {file.type.startsWith('video') ? (
                      <Video className="h-4 w-4 mr-2" />
                    ) : (
                      <Image className="h-4 w-4 mr-2" />
                    )}
                    {file.name} ({(file.size / 1024 / 1024).toFixed(2)} MB)
                  </p>
                )}
              </div>

              <Button
                type="submit"
                data-testid="upload-button"
                disabled={uploading}
                className="w-full bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600"
              >
                {uploading ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Processing...
                  </>
                ) : (
                  <>
                    <UploadIcon className="h-4 w-4 mr-2" />
                    Upload & Scan
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="bg-slate-800/50 border-slate-700">
          <CardHeader>
            <CardTitle className="text-white flex items-center">
              <AlertTriangle className="h-5 w-5 mr-2" />
              Scan Results
            </CardTitle>
          </CardHeader>
          <CardContent>
            {!results ? (
              <div className="text-center py-12 text-slate-400">
                <UploadIcon className="h-16 w-16 mx-auto mb-4 opacity-50" />
                <p>Upload a file to see detection results</p>
              </div>
            ) : results.detections && results.detections.length === 0 ? (
              <div className="text-center py-12">
                <div className="bg-green-500/10 border border-green-500/30 rounded-full w-20 h-20 mx-auto mb-4 flex items-center justify-center">
                  <svg className="h-10 w-10 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <h3 className="text-xl font-semibold text-green-400 mb-2">All Clear</h3>
                <p className="text-slate-400">No threats detected</p>
                {results.frames_processed && (
                  <p className="text-xs text-slate-500 mt-2">
                    Frames processed: {results.frames_processed}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-4">
                  <h3 className="text-lg font-semibold text-red-400 mb-3 flex items-center">
                    <AlertTriangle className="h-5 w-5 mr-2" />
                    {results.detections.length} Threat(s) Detected
                  </h3>
                  {results.frames_processed && (
                    <p className="text-xs text-slate-400 mb-3">
                      Frames processed: {results.frames_processed}
                    </p>
                  )}
                </div>
                
                <div className="space-y-3 max-h-[400px] overflow-y-auto">
                  {results.detections.map((detection, index) => (
                    <div
                      key={index}
                      data-testid={`result-detection-${index}`}
                      className="bg-slate-900/50 border border-slate-700 rounded-lg p-4"
                    >
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <h4 className="font-semibold text-white capitalize">{detection.detection_type}</h4>
                          <p className="text-sm text-slate-400">
                            Confidence: {(detection.confidence * 100).toFixed(1)}%
                          </p>
                        </div>
                        <span className="bg-red-500/20 text-red-400 text-xs px-2 py-1 rounded-full">
                          Alert Sent
                        </span>
                      </div>
                      {detection.image_path && (
                        <img
                          src={`${BACKEND_URL}${detection.image_path}`}
                          alt="Detection"
                          className="w-full rounded-lg mt-2"
                        />
                      )}
                      <p className="text-xs text-slate-500 mt-2">
                        Blockchain: {detection.blockchain_hash?.substring(0, 16)}...
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Upload;