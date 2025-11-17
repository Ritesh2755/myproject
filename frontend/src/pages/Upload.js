import React, { useState, useEffect } from "react";
import axios from "axios";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Upload as UploadIcon, Image, Video, AlertTriangle, Thermometer, Zap } from "lucide-react";
import { toast } from "sonner";

// FastAPI backend URL
const BACKEND_URL = "http://localhost:8000";
const API = `${BACKEND_URL}/api`;

const Upload = () => {
  const [activeTab, setActiveTab] = useState("weapons"); // "weapons" or "thermal"
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState(null);
  const [thermalResults, setThermalResults] = useState(null);

  const handleFileChange = (e) => {
    const selectedFile = e.target.files[0];
    setFile(selectedFile);
    setResults(null);
    setThermalResults(null);
  };

  // Upload for weapon detection (best.pt)
  const handleWeaponUpload = async (e) => {
    e.preventDefault();

    if (!file) {
      toast.error("Please select a file");
      return;
    }

    setUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      // Upload to FastAPI backend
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

  // Upload for thermal gun detection
  const handleThermalUpload = async (e) => {
    e.preventDefault();

    if (!file) {
      toast.error("Please select a file");
      return;
    }

    setUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      // Upload to thermal gun detection endpoint
      const response = await axios.post(`${API}/detect-thermal-guns`, formData, {
        headers: {
          "Content-Type": "multipart/form-data",
        },
      });

      setThermalResults(response.data);
      
      if (response.data.detections && response.data.detections.length > 0) {
        toast.error(`${response.data.thermal_guns_count} thermal gun(s) detected!`);
      } else {
        toast.success("Scan complete - No thermal guns detected");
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

      {/* Tab Navigation */}
      <div className="flex gap-4 border-b border-slate-700">
        <button
          onClick={() => setActiveTab("weapons")}
          className={`px-4 py-3 font-semibold flex items-center gap-2 transition-colors ${
            activeTab === "weapons"
              ? "text-red-400 border-b-2 border-red-400"
              : "text-slate-400 hover:text-slate-300"
          }`}
        >
          <Zap className="h-4 w-4" />
          Weapon Detection (best.pt)
        </button>
        <button
          onClick={() => setActiveTab("thermal")}
          className={`px-4 py-3 font-semibold flex items-center gap-2 transition-colors ${
            activeTab === "thermal"
              ? "text-purple-400 border-b-2 border-purple-400"
              : "text-slate-400 hover:text-slate-300"
          }`}
        >
          <Thermometer className="h-4 w-4" />
          Thermal Gun Detection
        </button>
      </div>

      {/* Weapons Detection Tab */}
      {activeTab === "weapons" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <Zap className="h-5 w-5 mr-2 text-red-400" />
                Upload File
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleWeaponUpload} className="space-y-4">
                <div>
                  <Label htmlFor="file-weapons" className="text-slate-300">File (Image or Video)</Label>
                  <Input
                    id="file-weapons"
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
                  disabled={uploading}
                  className="w-full bg-gradient-to-r from-red-500 to-orange-500 hover:from-red-600 hover:to-orange-600"
                >
                  {uploading ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Processing...
                    </>
                  ) : (
                    <>
                      <UploadIcon className="h-4 w-4 mr-2" />
                      Scan for Weapons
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
                Weapon Detection Results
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
                  <p className="text-slate-400">No weapons detected</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-2">
                    <h3 className="font-semibold text-red-400 mb-1 flex items-center" style={{ fontSize: '10px', lineHeight: '1' }}>
                      <AlertTriangle className="h-2 w-2 mr-1" />
                      {results.detections.length} Weapon(s) Detected
                    </h3>
                  </div>
                  
                  {/* Show top-level annotated image if backend returned one */}
                  {results.annotated_image && (
                    <div className="bg-slate-900/50 border border-red-700/50 rounded-lg p-2 mb-2">
                      <h4 className="font-semibold text-red-300 mb-2" style={{ fontSize: '10px', lineHeight: '1' }}>Annotated Detection Image</h4>
                      <img
                        src={`${BACKEND_URL}${results.annotated_image}?t=${Date.now()}`}
                        alt="Annotated Weapon Detection"
                        className="w-full rounded-lg border border-red-700/30"
                      />
                    </div>
                  )}

                  <div className="space-y-3 max-h-[600px] overflow-y-auto">
                    {results.detections.map((detection, index) => (
                      <div key={index} className="bg-slate-900/50 border border-slate-700 rounded-lg p-3">
                        <div className="flex items-start justify-between mb-2">
                          <div>
                            <h4 className="text-xs font-semibold text-white capitalize">{detection.detection_type}</h4>
                            <p className="text-xs text-slate-400">
                              Confidence: {(detection.confidence * 100).toFixed(1)}%
                            </p>
                          </div>
                        </div>
                        {/* Display annotated image with detection box */}
                        {detection.image_path && (
                          <div className="mt-3">
                            <img
                              src={`${BACKEND_URL}${detection.image_path}?t=${Date.now()}`}
                              alt="Weapon Detection with Box"
                              className="w-full rounded-lg border border-red-700/30"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Thermal Gun Detection Tab */}
      {activeTab === "thermal" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <Thermometer className="h-5 w-5 mr-2 text-purple-400" />
                Upload File
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleThermalUpload} className="space-y-4">
                <div>
                  <Label htmlFor="file-thermal" className="text-slate-300">File (Image or Video)</Label>
                  <Input
                    id="file-thermal"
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
                  disabled={uploading}
                  className="w-full bg-gradient-to-r from-purple-500 to-pink-500 hover:from-purple-600 hover:to-pink-600"
                >
                  {uploading ? (
                    <>
                      <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                      Processing...
                    </>
                  ) : (
                    <>
                      <Thermometer className="h-4 w-4 mr-2" />
                      Scan for Thermal Guns
                    </>
                  )}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="bg-slate-800/50 border-slate-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center">
                <Thermometer className="h-5 w-5 mr-2" />
                Thermal Gun Detection Results
              </CardTitle>
            </CardHeader>
            <CardContent>
              {!thermalResults ? (
                <div className="text-center py-12 text-slate-400">
                  <Thermometer className="h-16 w-16 mx-auto mb-4 opacity-50" />
                  <p>Upload a file to see thermal gun detection results</p>
                </div>
              ) : thermalResults.detections && thermalResults.detections.length === 0 ? (
                <div className="text-center py-12">
                  <div className="bg-green-500/10 border border-green-500/30 rounded-full w-20 h-20 mx-auto mb-4 flex items-center justify-center">
                    <svg className="h-10 w-10 text-green-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                    </svg>
                  </div>
                  <h3 className="text-xl font-semibold text-green-400 mb-2">All Clear</h3>
                  <p className="text-slate-400">No thermal guns detected</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="bg-purple-500/10 border border-purple-500/30 rounded-lg p-2">
                    <h3 className="font-semibold text-purple-400 mb-1 flex items-center" style={{ fontSize: '10px', lineHeight: '1' }}>
                      <Thermometer className="h-2 w-2 mr-1" />
                      {thermalResults.thermal_guns_count} Thermal Gun(s) Detected
                    </h3>
                  </div>
                  
                  <div className="space-y-3 max-h-[600px] overflow-y-auto">
                    {thermalResults.detections && thermalResults.detections.length > 0 ? (
                      <>
                        {/* Show the annotated image once at the top */}
                        {(thermalResults.annotated_image || thermalResults.detections[0]?.image_path) && (
                          <div className="bg-slate-900/50 border border-purple-700/50 rounded-lg p-2 mb-2">
                            <h4 className="font-semibold text-purple-300 mb-2" style={{ fontSize: '10px', lineHeight: '1' }}>Annotated Detection Image</h4>
                            <img
                              src={`${BACKEND_URL}${thermalResults.annotated_image || thermalResults.detections[0].image_path}?t=${Date.now()}`}
                              alt="Thermal Gun Detection with Boxes"
                              className="w-full rounded-lg border border-purple-700/30"
                            />
                          </div>
                        )}
                        
                        {/* List individual detections */}
                        <div className="space-y-2">
                          {thermalResults.detections.map((detection, index) => (
                            <div key={index} className="bg-slate-900/50 border border-purple-700/50 rounded-lg p-2">
                              <div className="flex items-start justify-between">
                                <div>
                                  <h4 className="text-xs font-semibold text-purple-300 capitalize">
                                    {detection.detection_type === 'thermal_gun_model1' ? 'Thermal Gun (Model 1)' : 'Thermal Gun (Model 2)'}
                                  </h4>
                                  <p className="text-xs text-slate-400">
                                    Confidence: {(detection.confidence * 100).toFixed(1)}%
                                  </p>
                                  {detection.model && (
                                    <p className="text-xs text-slate-500">
                                      Model: {detection.model}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </div>
                          ))}
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};

export default Upload;