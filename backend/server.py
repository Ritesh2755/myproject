from fastapi import FastAPI, APIRouter, UploadFile, File, WebSocket, WebSocketDisconnect, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field, ConfigDict
from typing import List, Optional
import uuid
from datetime import datetime, timezone
import cv2
import numpy as np
from ultralytics import YOLO
import base64
import hashlib
import json
from twilio.rest import Client
import asyncio
import aiofiles

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ['DB_NAME']]

# Create upload directories
UPLOAD_DIR = Path(os.environ.get('UPLOAD_DIR', '/app/backend/uploads'))
DETECTIONS_DIR = Path(os.environ.get('DETECTIONS_DIR', '/app/backend/detections'))
UPLOAD_DIR.mkdir(exist_ok=True)
DETECTIONS_DIR.mkdir(exist_ok=True)

# Load YOLOv8 model
MODEL_PATH = ROOT_DIR / 'best.pt'
model = YOLO(str(MODEL_PATH))

# Twilio client
twilio_client = None
try:
    TWILIO_ACCOUNT_SID = os.environ.get('TWILIO_ACCOUNT_SID', '')
    TWILIO_AUTH_TOKEN = os.environ.get('TWILIO_AUTH_TOKEN', '')
    TWILIO_PHONE_NUMBER = os.environ.get('TWILIO_PHONE_NUMBER', '')
    ALERT_PHONE_NUMBER = os.environ.get('ALERT_PHONE_NUMBER', '')
    
    if TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN:
        twilio_client = Client(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
except Exception as e:
    logging.warning(f"Twilio not configured: {e}")

# Create the main app
app = FastAPI()
api_router = APIRouter(prefix="/api")

# Serve static files
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
app.mount("/detections", StaticFiles(directory=str(DETECTIONS_DIR)), name="detections")

# Models
class Camera(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    stream_url: Optional[str] = None
    location: dict
    status: str = "active"
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))

class CameraCreate(BaseModel):
    name: str
    stream_url: Optional[str] = None
    location: dict
    
class Detection(BaseModel):
    model_config = ConfigDict(extra="ignore")
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    camera_id: str
    camera_name: str
    detection_type: str
    confidence: float
    image_path: str
    location: dict
    blockchain_hash: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    alert_sent: bool = False

class BlockchainBlock(BaseModel):
    model_config = ConfigDict(extra="ignore")
    block_id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    detection_id: str
    previous_hash: str
    data: dict
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    hash: str

# Blockchain functions
async def create_blockchain_hash(data: dict) -> str:
    """Create a hash for blockchain"""
    data_string = json.dumps(data, sort_keys=True)
    return hashlib.sha256(data_string.encode()).hexdigest()

async def add_to_blockchain(detection_data: dict) -> str:
    """Add detection to blockchain"""
    # Get previous block
    last_block = await db.blockchain.find_one(sort=[("timestamp", -1)])
    previous_hash = last_block['hash'] if last_block else "0" * 64
    
    # Create new block
    block_data = {
        "detection_id": detection_data['id'],
        "previous_hash": previous_hash,
        "data": detection_data,
        "timestamp": datetime.now(timezone.utc).isoformat()
    }
    
    block_hash = await create_blockchain_hash(block_data)
    block_data['hash'] = block_hash
    
    block = BlockchainBlock(
        detection_id=detection_data['id'],
        previous_hash=previous_hash,
        data=detection_data,
        hash=block_hash
    )
    
    doc = block.model_dump()
    doc['timestamp'] = doc['timestamp'].isoformat()
    await db.blockchain.insert_one(doc)
    
    return block_hash

async def send_twilio_alert(detection: dict):
    """Send SMS and call alert via Twilio"""
    if not twilio_client:
        logging.warning("Twilio not configured, skipping alert")
        return
    
    try:
        message_body = f"SECURITY ALERT: {detection['detection_type']} detected at {detection['camera_name']} with {detection['confidence']:.2%} confidence. Location: {detection['location']['lat']}, {detection['location']['lng']}"
        
        # Send SMS
        sms = twilio_client.messages.create(
            body=message_body,
            from_=TWILIO_PHONE_NUMBER,
            to=ALERT_PHONE_NUMBER
        )
        logging.info(f"SMS sent: {sms.sid}")
        
        # Make call
        call = twilio_client.calls.create(
            twiml=f'<Response><Say>Security Alert. {detection["detection_type"]} detected at {detection["camera_name"]}. Please respond immediately.</Say></Response>',
            from_=TWILIO_PHONE_NUMBER,
            to=ALERT_PHONE_NUMBER
        )
        logging.info(f"Call initiated: {call.sid}")
        
    except Exception as e:
        logging.error(f"Twilio alert error: {e}")

# Detection function
async def process_detection(image_data, camera_id: str, camera_name: str, location: dict):
    """Process image/video for gun and knife detection"""
    results = model(image_data, conf=0.25)
    detections_list = []
    
    for result in results:
        boxes = result.boxes
        for box in boxes:
            cls = int(box.cls[0])
            conf = float(box.conf[0])
            detection_type = model.names[cls]
            
            # Save detection image
            detection_id = str(uuid.uuid4())
            detection_filename = f"{detection_id}.jpg"
            detection_path = DETECTIONS_DIR / detection_filename
            
            # Draw bounding box
            annotated_frame = result.plot()
            cv2.imwrite(str(detection_path), annotated_frame)
            
            # Create detection record
            detection_data = {
                "id": detection_id,
                "camera_id": camera_id,
                "camera_name": camera_name,
                "detection_type": detection_type,
                "confidence": conf,
                "image_path": f"/detections/{detection_filename}",
                "location": location,
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "alert_sent": False
            }
            
            # Add to blockchain
            blockchain_hash = await add_to_blockchain(detection_data)
            detection_data['blockchain_hash'] = blockchain_hash
            
            # Save to database
            detection = Detection(**detection_data)
            doc = detection.model_dump()
            doc['timestamp'] = doc['timestamp'].isoformat()
            await db.detections.insert_one(doc)
            
            # Send alert
            await send_twilio_alert(detection_data)
            detection_data['alert_sent'] = True
            await db.detections.update_one(
                {"id": detection_id},
                {"$set": {"alert_sent": True}}
            )
            
            detections_list.append(detection_data)
    
    return detections_list

# API Routes
@api_router.get("/")
async def root():
    return {"message": "Gun & Knife Detection System API"}

# Camera Management
@api_router.post("/cameras", response_model=Camera)
async def create_camera(camera: CameraCreate):
    camera_obj = Camera(**camera.model_dump())
    doc = camera_obj.model_dump()
    doc['created_at'] = doc['created_at'].isoformat()
    await db.cameras.insert_one(doc)
    return camera_obj

@api_router.get("/cameras", response_model=List[Camera])
async def get_cameras():
    cameras = await db.cameras.find({}, {"_id": 0}).to_list(1000)
    for cam in cameras:
        if isinstance(cam['created_at'], str):
            cam['created_at'] = datetime.fromisoformat(cam['created_at'])
    return cameras

@api_router.delete("/cameras/{camera_id}")
async def delete_camera(camera_id: str):
    result = await db.cameras.delete_one({"id": camera_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Camera not found")
    return {"message": "Camera deleted"}

# Detection - Upload Image
@api_router.post("/detect/upload")
async def detect_upload(file: UploadFile = File(...), camera_id: str = "", camera_name: str = "Upload", lat: float = 18.5204, lng: float = 73.8567):
    # Save uploaded file
    file_path = UPLOAD_DIR / file.filename
    async with aiofiles.open(file_path, 'wb') as f:
        content = await file.read()
        await f.write(content)
    
    # Process detection
    if file.filename.lower().endswith(('.mp4', '.avi', '.mov')):
        # Video processing
        cap = cv2.VideoCapture(str(file_path))
        all_detections = []
        frame_count = 0
        
        while cap.isOpened():
            ret, frame = cap.read()
            if not ret:
                break
            
            if frame_count % 30 == 0:  # Process every 30th frame
                detections = await process_detection(
                    frame,
                    camera_id or "upload",
                    camera_name,
                    {"lat": lat, "lng": lng}
                )
                all_detections.extend(detections)
            
            frame_count += 1
        
        cap.release()
        return {"detections": all_detections, "frames_processed": frame_count}
    else:
        # Image processing
        image = cv2.imread(str(file_path))
        detections = await process_detection(
            image,
            camera_id or "upload",
            camera_name,
            {"lat": lat, "lng": lng}
        )
        return {"detections": detections}

# Get all detections
@api_router.get("/detections", response_model=List[Detection])
async def get_detections():
    detections = await db.detections.find({}, {"_id": 0}).sort("timestamp", -1).to_list(1000)
    for det in detections:
        if isinstance(det['timestamp'], str):
            det['timestamp'] = datetime.fromisoformat(det['timestamp'])
    return detections

# Get detection by ID
@api_router.get("/detections/{detection_id}")
async def get_detection(detection_id: str):
    detection = await db.detections.find_one({"id": detection_id}, {"_id": 0})
    if not detection:
        raise HTTPException(status_code=404, detail="Detection not found")
    return detection

# Blockchain verification
@api_router.get("/blockchain/verify/{detection_id}")
async def verify_blockchain(detection_id: str):
    block = await db.blockchain.find_one({"detection_id": detection_id}, {"_id": 0})
    if not block:
        raise HTTPException(status_code=404, detail="Block not found")
    
    # Verify hash
    block_data = {
        "detection_id": block['detection_id'],
        "previous_hash": block['previous_hash'],
        "data": block['data'],
        "timestamp": block['timestamp']
    }
    calculated_hash = await create_blockchain_hash(block_data)
    
    return {
        "verified": calculated_hash == block['hash'],
        "stored_hash": block['hash'],
        "calculated_hash": calculated_hash,
        "block": block
    }

# Get blockchain
@api_router.get("/blockchain")
async def get_blockchain():
    blocks = await db.blockchain.find({}, {"_id": 0}).sort("timestamp", -1).to_list(1000)
    return blocks

# Police stations in Pune
@api_router.get("/police-stations")
async def get_police_stations():
    stations = [
        {"name": "Pune City Police Headquarters", "lat": 18.5204, "lng": 73.8567},
        {"name": "Shivajinagar Police Station", "lat": 18.5309, "lng": 73.8433},
        {"name": "Deccan Police Station", "lat": 18.5165, "lng": 73.8460},
        {"name": "Kothrud Police Station", "lat": 18.5074, "lng": 73.8077},
        {"name": "Vishrantwadi Police Station", "lat": 18.5704, "lng": 73.9096},
        {"name": "Kondhwa Police Station", "lat": 18.4608, "lng": 73.8931},
        {"name": "Hadapsar Police Station", "lat": 18.5018, "lng": 73.9237},
        {"name": "Yerwada Police Station", "lat": 18.5587, "lng": 73.8864},
        {"name": "Pimpri Police Station", "lat": 18.6298, "lng": 73.8090},
        {"name": "Wakad Police Station", "lat": 18.5969, "lng": 73.7634},
        {"name": "Hinjewadi Police Station", "lat": 18.5913, "lng": 73.7389},
        {"name": "Warje Police Station", "lat": 18.4838, "lng": 73.8065},
        {"name": "Sinhagad Road Police Station", "lat": 18.4533, "lng": 73.8062},
        {"name": "Bund Garden Police Station", "lat": 18.5320, "lng": 73.8866},
        {"name": "Koregaon Park Police Station", "lat": 18.5406, "lng": 73.8959}
    ]
    return stations

# WebSocket for live camera streaming
active_connections: List[WebSocket] = []

@app.websocket("/ws/camera/{camera_id}")
async def websocket_camera(websocket: WebSocket, camera_id: str):
    await websocket.accept()
    active_connections.append(websocket)
    
    try:
        while True:
            # Receive frame from client
            data = await websocket.receive_text()
            frame_data = json.loads(data)
            
            # Decode base64 image
            img_bytes = base64.b64decode(frame_data['frame'])
            nparr = np.frombuffer(img_bytes, np.uint8)
            frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
            
            # Get camera info
            camera = await db.cameras.find_one({"id": camera_id}, {"_id": 0})
            if not camera:
                await websocket.send_json({"error": "Camera not found"})
                continue
            
            # Process detection
            detections = await process_detection(
                frame,
                camera_id,
                camera['name'],
                camera['location']
            )
            
            # Send results back
            await websocket.send_json({
                "detections": detections,
                "timestamp": datetime.now(timezone.utc).isoformat()
            })
            
    except WebSocketDisconnect:
        active_connections.remove(websocket)

# Include router
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=True,
    allow_origins=os.environ.get('CORS_ORIGINS', '*').split(','),
    allow_methods=["*"],
    allow_headers=["*"],
)

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()