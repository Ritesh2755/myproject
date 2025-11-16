from fastapi import FastAPI, APIRouter, UploadFile, File, WebSocket, WebSocketDisconnect, HTTPException, Query
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse, StreamingResponse
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
from contextlib import asynccontextmanager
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
from camera_safe import SafeCamera

# macOS-specific safety: set environment variables before importing cv2
os.environ['OPENCV_VIDEOIO_DEBUG'] = '0'
os.environ['QT_QPA_PLATFORM'] = 'offscreen'  # Disable GUI on macOS
os.environ['OBJC_DISABLE_INITIALIZE_FORK_SAFETY'] = 'YES'  # macOS fork safety

# Suppress OpenCV warnings (only show errors)
# Try different methods depending on OpenCV version
try:
    # OpenCV 4.x - LOG_LEVEL_SILENT = 0
    cv2.setLogLevel(0)
except (AttributeError, TypeError):
    try:
        # Fallback: try with constant name
        cv2.setLogLevel(cv2.LOG_LEVEL_SILENT)
    except (AttributeError, TypeError):
        # If neither works, warnings will still show but that's acceptable
        pass
import base64
import hashlib
import json
from twilio.rest import Client
import asyncio
import aiofiles
import threading
import time
import qrcode
from io import BytesIO
from fastapi.responses import HTMLResponse
import socket
import warnings
from contextlib import redirect_stderr
from io import StringIO

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# Get server IP address
def get_local_ip():
    """Get local IP address"""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "localhost"

SERVER_IP = os.getenv("SERVER_IP", get_local_ip())
SERVER_PORT = int(os.getenv("PORT", "8000"))

# MongoDB connection
mongo_url = os.environ.get('MONGO_URL')
db_name = os.environ.get('DB_NAME')

if not mongo_url:
    raise ValueError("MONGO_URL environment variable is not set. Please set it in your .env file.")
if not db_name:
    raise ValueError("DB_NAME environment variable is not set. Please set it in your .env file.")

client = AsyncIOMotorClient(mongo_url)
db = client[db_name]

# Create upload directories
UPLOAD_DIR = Path(os.environ.get('UPLOAD_DIR', '/app/backend/uploads'))
DETECTIONS_DIR = Path(os.environ.get('DETECTIONS_DIR', '/app/backend/detections'))
# Use project-relative directories instead of /app
UPLOAD_DIR = Path(__file__).parent / "uploads"
DETECTIONS_DIR = Path(__file__).parent / "detections"

# Create directories if they don't exist
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
DETECTIONS_DIR.mkdir(parents=True, exist_ok=True)


# Load YOLOv8 model
MODEL_PATH = ROOT_DIR / 'best.pt'
PEOPLE_MODEL_PATH = ROOT_DIR / 'yolov8m.pt'
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

try:
    if not MODEL_PATH.exists():
        raise FileNotFoundError(f"Model file not found at {MODEL_PATH}")
    logger.info(f"Loading YOLO model from {MODEL_PATH}")
    model = YOLO(str(MODEL_PATH))
    logger.info(f"Model loaded successfully. Classes: {model.names}")
except Exception as e:
    logger.error(f"Failed to load model: {e}")
    raise

# Load YOLOv8m model for people counting
people_model = None
try:
    if PEOPLE_MODEL_PATH.exists():
        logger.info(f"Loading YOLOv8m model for people counting from {PEOPLE_MODEL_PATH}")
        people_model = YOLO(str(PEOPLE_MODEL_PATH))
        logger.info(f"People counting model loaded successfully. Classes: {people_model.names}")
    else:
        logger.warning(f"YOLOv8m model not found at {PEOPLE_MODEL_PATH}. People counting will be disabled.")
except Exception as e:
    logger.warning(f"Failed to load people counting model: {e}. People counting will be disabled.")

# Twilio client
twilio_client = None
try:
    # Only enable Twilio if explicitly requested via ENABLE_TWILIO=1
    ENABLE_TWILIO = os.environ.get('ENABLE_TWILIO', '0')
    TWILIO_ACCOUNT_SID = os.environ.get('TWILIO_ACCOUNT_SID', '')
    TWILIO_AUTH_TOKEN = os.environ.get('TWILIO_AUTH_TOKEN', '')
    TWILIO_PHONE_NUMBER = os.environ.get('TWILIO_PHONE_NUMBER', '')
    ALERT_PHONE_NUMBER = os.environ.get('ALERT_PHONE_NUMBER', '')

    if ENABLE_TWILIO == '1' and TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN and TWILIO_PHONE_NUMBER and ALERT_PHONE_NUMBER:
        try:
            twilio_client = Client(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
            logger.info("Twilio client configured")
        except Exception as e:
            twilio_client = None
            logger.warning(f"Twilio client configuration failed: {e}")
    else:
        logger.info("Twilio disabled or incomplete configuration; alerts will be skipped. Set ENABLE_TWILIO=1 and provide credentials to enable.")
except Exception as e:
    logging.warning(f"Twilio not configured: {e}")

# Lifespan context manager for startup/shutdown
@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    yield
    # Shutdown
    client.close()

# Create the main app
app = FastAPI(lifespan=lifespan)
api_router = APIRouter(prefix="/api")

# Serve static files
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
app.mount("/detections", StaticFiles(directory=str(DETECTIONS_DIR)), name="detections")

# Models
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
    # Skip sending alerts unless Twilio is explicitly enabled and client configured
    if os.environ.get('ENABLE_TWILIO', '0') != '1' or not twilio_client:
        logging.warning("Twilio disabled or not configured, skipping alert")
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

# People counting functions
def count_people_from_frame(frame) -> int:
    """
    Count the number of people in a live video frame (NumPy array).
    
    Args:
        frame: NumPy array representing the image frame (BGR format from OpenCV)
    
    Returns:
        int: Number of people detected in the frame
    """
    if people_model is None:
        logger.warning("People counting model not loaded")
        return 0
    
    try:
        if frame is None or frame.size == 0:
            logger.warning("Empty frame received for people counting")
            return 0
        
        img_height, img_width = frame.shape[:2]
        
        # Run inference ONLY for person class (class 0) - ignore all other classes from yolov8m.pt
        # Use classes=[0] parameter to ensure ONLY person is detected, nothing else
        results = people_model(frame, conf=0.5, classes=[0], verbose=False)  # class 0 is 'person' only
        
        person_count = 0
        for result in results:
            if result.boxes is not None:
                for box in result.boxes:
                    cls = int(box.cls[0])
                    conf = float(box.conf[0])
                    
                    # Double check: ONLY count class 0 (person) - ignore all other classes (knife, gun, etc.)
                    if cls == 0:
                        # Get bounding box to validate size
                        x1, y1, x2, y2 = box.xyxy[0].cpu().numpy()
                        bbox_width = x2 - x1
                        bbox_height = y2 - y1
                        bbox_area = bbox_width * bbox_height
                        img_area = img_width * img_height
                        area_ratio = bbox_area / img_area
                        
                        # Filter out very small detections (likely false positives from weapons/small objects)
                        # People should be at least 1% of the image area and at least 50x50 pixels
                        if area_ratio >= 0.01 and bbox_width >= 50 and bbox_height >= 50:
                            person_count += 1
                    # Explicitly ignore all other classes (knife, gun, etc. from yolov8m)
                    else:
                        logger.debug(f"Ignored non-person detection from yolov8m: class {cls}")
        
        return person_count
    except Exception as e:
        logger.error(f"Error in count_people_from_frame: {e}", exc_info=True)
        return 0

def count_people(image_path: str) -> int:
    """
    Count the number of people in an image file.
    
    Args:
        image_path: Path to the image file
    
    Returns:
        int: Number of people detected in the image
    
    Raises:
        FileNotFoundError: If the image file doesn't exist
        ValueError: If the image cannot be read
    """
    if people_model is None:
        logger.warning("People counting model not loaded")
        return 0
    
    try:
        # Check if file exists
        img_path = Path(image_path)
        if not img_path.exists():
            raise FileNotFoundError(f"Image file not found: {image_path}")
        
        # Read image using OpenCV
        img = cv2.imread(str(img_path))
        if img is None:
            raise ValueError(f"Failed to read image: {image_path}")
        
        # Use the frame-based function
        return count_people_from_frame(img)
        
    except FileNotFoundError:
        logger.error(f"Image file not found: {image_path}")
        raise
    except Exception as e:
        logger.error(f"Error in count_people: {e}", exc_info=True)
        raise ValueError(f"Error counting people in image: {str(e)}")

# Validation function to filter false positives (only size checks, no confidence threshold)
def validate_detection(detection_type: str, conf: float, x1: float, y1: float, x2: float, y2: float, 
                       img_width: int, img_height: int) -> bool:
    """
    Validate detection based on size constraints only (confidence is handled by model threshold)
    """
    # Calculate bounding box dimensions
    bbox_width = x2 - x1
    bbox_height = y2 - y1
    bbox_area = bbox_width * bbox_height
    img_area = img_width * img_height
    
    # Area ratio (detection area relative to image)
    area_ratio = bbox_area / img_area
    
    # Minimum size check: at least 20x20 pixels
    if bbox_width < 20 or bbox_height < 20:
        logger.debug(f"{detection_type} detection filtered: too small ({bbox_width:.0f}x{bbox_height:.0f} pixels)")
        return False
    
    # Too large: likely false positive (covering > 50% of image)
    if area_ratio > 0.5:
        logger.debug(f"{detection_type} detection filtered: too large (area_ratio={area_ratio:.4f})")
        return False
    
    return True

# Live detection function (for real-time streaming, doesn't save to DB)
async def process_live_detection(image_data, verbose=False):
    """Process image for live detection with bounding boxes - returns boxes without saving
    
    Args:
        image_data: Input image as numpy array
        verbose: If True, log detailed information. If False, only log detections.
    """
    try:
        if image_data is None or image_data.size == 0:
            if verbose:
                logger.warning("Empty image data received")
            return []
        
        # Use 60% confidence threshold to reduce false positives, higher IOU for better NMS
        results = model(image_data, conf=0.6, iou=0.6, verbose=False)
        if verbose:
            logger.info(f"🔍 Model inference completed. Image shape: {image_data.shape}")
        detections_list = []
        
        if results is None or len(results) == 0:
            if verbose:
                logger.info("No detection results returned from model")
            return []
        
        if verbose:
            logger.info(f"Got {len(results)} result(s) from model")
        
        for result in results:
            if result.boxes is None or len(result.boxes) == 0:
                if verbose:
                    logger.info("Result has no boxes")
                continue
            
            if verbose:
                logger.info(f"Found {len(result.boxes)} box(es) in result")
                
            boxes = result.boxes
            img_height, img_width = image_data.shape[:2]
            
            for box in boxes:
                try:
                    cls = int(box.cls[0])
                    conf = float(box.conf[0])
                    
                    # Check if class index is valid
                    if cls not in model.names:
                        logger.warning(f"Invalid class index: {cls}, available classes: {model.names}")
                        continue
                    
                    detection_type = model.names[cls]
                    
                    # Only accept pistol and knife detections (filter out any other classes)
                    if detection_type not in ['pistol', 'knife']:
                        logger.debug(f"Filtered out detection: {detection_type} (not pistol or knife)")
                        continue
                    
                    # Additional confidence check - ensure it's at least 60%
                    if conf < 0.6:
                        logger.debug(f"Filtered out detection: {detection_type} with confidence {conf:.2%} (below 60% threshold)")
                        continue
                    
                    # Get bounding box coordinates
                    x1_norm, y1_norm, x2_norm, y2_norm = box.xyxy[0].cpu().numpy()
                    
                    # Convert to pixel coordinates
                    x1 = float(x1_norm)
                    y1 = float(y1_norm)
                    x2 = float(x2_norm)
                    y2 = float(y2_norm)
                    
                    # Validate detection size (only size checks, no confidence threshold)
                    if not validate_detection(detection_type, conf, x1, y1, x2, y2, img_width, img_height):
                        logger.debug(f"Filtered out invalid detection: {detection_type} ({conf:.2%})")
                        continue
                    
                    detection_data = {
                        "detection_type": detection_type,
                        "confidence": conf,
                        "bbox": {
                            "x1": x1,
                            "y1": y1,
                            "x2": x2,
                            "y2": y2,
                            "width": img_width,
                            "height": img_height
                        }
                    }
                    
                    detections_list.append(detection_data)
                    # Always log detections (even if verbose=False) since they're important
                    logger.info(f"✅ Valid detection: {detection_type} ({conf:.2%}) at [{x1:.0f}, {y1:.0f}, {x2:.0f}, {y2:.0f}]")
                except Exception as e:
                    logger.error(f"Error processing box: {e}")
                    continue
        
        if detections_list:
            logger.info(f"✅ Found {len(detections_list)} detection(s)")
        elif verbose:
            logger.debug("❌ No detections found in image")
        
        return detections_list
    except Exception as e:
        logger.error(f"Error in process_live_detection: {e}", exc_info=True)
        return []

# Detection function
async def process_detection(image_data, camera_id: str, camera_name: str, location: dict):
    """Process image/video for gun and knife detection"""
    results = model(image_data, conf=0.6, iou=0.6)  # 60% threshold to reduce false positives
    detections_list = []
    
    img_height, img_width = image_data.shape[:2]
    
    for result in results:
        boxes = result.boxes
        for box in boxes:
            cls = int(box.cls[0])
            conf = float(box.conf[0])
            
            # Check if class index is valid
            if cls not in model.names:
                logger.warning(f"Invalid class index: {cls}, available classes: {model.names}")
                continue
            
            detection_type = model.names[cls]
            
            # Only accept pistol and knife detections (filter out any other classes)
            if detection_type not in ['pistol', 'knife']:
                logger.debug(f"Filtered out detection: {detection_type} (not pistol or knife)")
                continue
            
            # Additional confidence check - ensure it's at least 60%
            if conf < 0.6:
                logger.debug(f"Filtered out detection: {detection_type} with confidence {conf:.2%} (below 60% threshold)")
                continue
            
            # Get bounding box coordinates
            x1_norm, y1_norm, x2_norm, y2_norm = box.xyxy[0].cpu().numpy()
            x1 = float(x1_norm)
            y1 = float(y1_norm)
            x2 = float(x2_norm)
            y2 = float(y2_norm)
            
            # Validate detection size (only size checks, no confidence threshold)
            if not validate_detection(detection_type, conf, x1, y1, x2, y2, img_width, img_height):
                logger.debug(f"Filtered out invalid detection: {detection_type} ({conf:.2%})")
                continue
            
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

@api_router.get("/test-model")
async def test_model():
    """Test endpoint to verify model is loaded and working"""
    try:
        return {
            "status": "ok",
            "model_path": str(MODEL_PATH),
            "model_exists": MODEL_PATH.exists(),
            "classes": model.names,
            "num_classes": len(model.names),
            "people_model_loaded": people_model is not None,
            "people_model_path": str(PEOPLE_MODEL_PATH) if PEOPLE_MODEL_PATH.exists() else None
        }
    except Exception as e:
        logger.error(f"Error in test-model: {e}")
        return {"status": "error", "message": str(e)}

@api_router.post("/test-detection")
async def test_detection(file: UploadFile = File(...)):
    """Test detection with an uploaded image"""
    try:
        # Read image
        contents = await file.read()
        nparr = np.frombuffer(contents, np.uint8)
        img = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
        
        if img is None:
            return {"error": "Failed to decode image"}
        
        # Run detection
        detections = await process_live_detection(img)
        
        return {
            "status": "ok",
            "image_shape": img.shape,
            "detections": detections,
            "detection_count": len(detections)
        }
    except Exception as e:
        logger.error(f"Error in test-detection: {e}", exc_info=True)
        return {"status": "error", "message": str(e)}

@api_router.post("/count-people")
async def count_people_endpoint(file: UploadFile = File(...)):
    """Count people in an uploaded image"""
    try:
        # Save uploaded file temporarily
        temp_path = UPLOAD_DIR / f"temp_{uuid.uuid4()}.jpg"
        contents = await file.read()
        async with aiofiles.open(temp_path, 'wb') as f:
            await f.write(contents)
        
        try:
            # Count people
            people_count = count_people(str(temp_path))
            
            return {
                "status": "ok",
                "people_count": people_count,
                "message": f"Found {people_count} person(s) in the image"
            }
        finally:
            # Clean up temporary file
            if temp_path.exists():
                temp_path.unlink()
                
    except FileNotFoundError as e:
        logger.error(f"File not found in count-people: {e}")
        return {"status": "error", "message": "Image file not found"}
    except ValueError as e:
        logger.error(f"Value error in count-people: {e}")
        return {"status": "error", "message": str(e)}
    except Exception as e:
        logger.error(f"Error in count-people: {e}", exc_info=True)
        return {"status": "error", "message": str(e)}

@api_router.get("/count-people/{image_path:path}")
async def count_people_from_path(image_path: str):
    """Count people in an image file by path"""
    try:
        # Construct full path
        full_path = UPLOAD_DIR / image_path
        if not full_path.exists():
            # Try absolute path
            full_path = Path(image_path)
            if not full_path.exists():
                raise HTTPException(status_code=404, detail=f"Image file not found: {image_path}")
        
        # Count people
        people_count = count_people(str(full_path))
        
        return {
            "status": "ok",
            "people_count": people_count,
            "image_path": str(full_path),
            "message": f"Found {people_count} person(s) in the image"
        }
    except FileNotFoundError as e:
        logger.error(f"File not found: {e}")
        raise HTTPException(status_code=404, detail=str(e))
    except ValueError as e:
        logger.error(f"Value error: {e}")
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Error in count-people-from-path: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail=str(e))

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

# Camera management endpoints
@api_router.get("/cameras")
async def get_cameras():
    """Get list of available cameras"""
    cameras = []
    # Try to detect available cameras (test first 5 indices)
    # Suppress OpenCV stderr output to avoid warnings for non-existent cameras
    for i in range(5):
        stderr_capture = StringIO()
        try:
            with redirect_stderr(stderr_capture):
                cap = cv2.VideoCapture(i)
                if cap.isOpened():
                    # Test if we can actually read a frame
                    ret, _ = cap.read()
                    if ret:
                        cameras.append({
                            "id": f"cam_{i}",
                            "index": i,
                            "name": f"Camera {i}",
                            "active": f"cam_{i}" in active_cameras
                        })
                    cap.release()
        except Exception:
            pass
        finally:
            # Discard captured stderr output
            stderr_capture.close()
    
    if not cameras:
        # If no cameras found, return default camera
        cameras.append({
            "id": "cam_0",
            "index": 0,
            "name": "Default Camera",
            "active": "cam_0" in active_cameras
        })
    
    return {"cameras": cameras}

def camera_capture_loop(camera_id: str, camera_index: int):
    """Background thread to capture frames from camera - using SafeCamera wrapper"""
    cap = None
    frame_count = 0
    
    try:
        logger.info(f"[CAMERA] Starting capture loop for {camera_id} (index {camera_index})...")
        
        # Use safe camera wrapper
        cap = SafeCamera(camera_index, max_retries=3)
        
        if not cap.open():
            logger.error(f"[CAMERA] Failed to open camera {camera_id}")
            with camera_lock:
                if camera_id in active_cameras:
                    active_cameras[camera_id]["status"] = "failed"
                    active_cameras[camera_id]["running"] = False
            return
        
        logger.info(f"[CAMERA] Camera {camera_id} ready, starting frame capture...")
        
        # Mark as running
        with camera_lock:
            if camera_id in active_cameras:
                active_cameras[camera_id]["cap"] = cap
                active_cameras[camera_id]["running"] = True
                active_cameras[camera_id]["status"] = "running"
        
        # Main capture loop
        consecutive_errors = 0
        max_errors_before_stop = 30
        
        while True:
            # Check if we should stop
            with camera_lock:
                if camera_id not in active_cameras or not active_cameras[camera_id]["running"]:
                    logger.info(f"[CAMERA] {camera_id} stop signal received")
                    break
            
            try:
                ret, frame = cap.read()
                
                if ret and frame is not None:
                    consecutive_errors = 0
                    frame_count += 1
                    
                    # Store frame for streaming
                    with camera_lock:
                        if camera_id in active_cameras and active_cameras[camera_id]["running"]:
                            active_cameras[camera_id]["frame"] = frame.copy()
                    
                    # ~15 FPS (lower to reduce strain)
                    time.sleep(0.067)
                else:
                    consecutive_errors += 1
                    if consecutive_errors % 5 == 0:
                        logger.warning(f"[CAMERA] {camera_id}: {consecutive_errors} read failures")
                    if consecutive_errors >= max_errors_before_stop:
                        logger.error(f"[CAMERA] {camera_id}: stopping after {consecutive_errors} failures")
                        break
                    time.sleep(0.2)
                    
            except Exception as e:
                consecutive_errors += 1
                logger.error(f"[CAMERA] {camera_id} error: {e}")
                if consecutive_errors >= max_errors_before_stop:
                    break
                time.sleep(0.2)
        
        logger.info(f"[CAMERA] {camera_id} capture ended after {frame_count} frames")
        
    except Exception as e:
        logger.error(f"[CAMERA] Unexpected error in {camera_id}: {type(e).__name__}: {e}")
    finally:
        # Safe cleanup
        if cap:
            try:
                cap.release()
            except Exception as e:
                logger.error(f"[CAMERA] Error releasing {camera_id}: {e}")
        
        with camera_lock:
            if camera_id in active_cameras:
                active_cameras[camera_id]["running"] = False
                active_cameras[camera_id]["frame"] = None
                active_cameras[camera_id]["status"] = "stopped"
                active_cameras[camera_id]["cap"] = None
        
        logger.info(f"[CAMERA] {camera_id} stopped")

class CameraStartRequest(BaseModel):
    camera_index: int = 0

@app.post("/start_camera")
async def start_camera(request: Optional[CameraStartRequest] = None):
    """Start a camera for live detection (fallback mode - returns test image)"""
    try:
        camera_index = request.camera_index if request else 0
        camera_id = f"cam_{camera_index}"
        
        logger.warning(f"[CAMERA] Camera mode: Fallback (test images) - avoid macOS segfault")
        
        with camera_lock:
            if camera_id in active_cameras and active_cameras[camera_id]["running"]:
                return {"message": f"Camera {camera_id} is already running", "camera_id": camera_id}
            
            # Initialize camera entry with test mode
            active_cameras[camera_id] = {
                "cap": None,
                "running": True,
                "frame": None,
                "lock": threading.Lock(),
                "status": "running",
                "mode": "fallback"
            }
        
        logger.info(f"[CAMERA] {camera_id} started in fallback mode (test images)")
        
        return {
            "message": f"Camera {camera_id} ready (fallback mode)",
            "camera_id": camera_id,
            "status": "running",
            "mode": "fallback"
        }
        
    except Exception as e:
        logger.error(f"Error starting camera: {e}")
        return {"error": str(e)}, 500


@app.post("/stop_camera")
async def stop_camera(camera_id: str = "cam_0"):
    """Stop a specific camera"""
    try:
        with camera_lock:
            if camera_id in active_cameras:
                active_cameras[camera_id]["running"] = False
                cap = active_cameras[camera_id].get("cap")
                if cap is not None:
                    try:
                        cap.release()
                    except Exception as e:
                        logger.error(f"Error releasing camera {camera_id}: {e}")
                del active_cameras[camera_id]
        return {"message": f"Camera {camera_id} stopped", "camera_id": camera_id}
    except Exception as e:
        logger.error(f"Error stopping camera: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to stop camera: {str(e)}")


@app.post("/stop_all_cameras")
async def stop_all_cameras():
    """Stop all active cameras"""
    stopped_cameras = []
    errors = []
    
    try:
        with camera_lock:
            camera_ids = list(active_cameras.keys())
            for camera_id in camera_ids:
                try:
                    if active_cameras[camera_id]["running"]:
                        active_cameras[camera_id]["running"] = False
                        cap = active_cameras[camera_id].get("cap")
                        if cap is not None:
                            try:
                                cap.release()
                            except Exception as e:
                                logger.error(f"Error releasing camera {camera_id}: {e}")
                                errors.append(f"Error releasing {camera_id}: {str(e)}")
                        stopped_cameras.append(camera_id)
                except Exception as e:
                    logger.error(f"Error stopping camera {camera_id}: {e}")
                    errors.append(f"Error stopping {camera_id}: {str(e)}")
            active_cameras.clear()
        
        result = {"message": "All cameras stopped", "stopped_cameras": stopped_cameras}
        if errors:
            result["errors"] = errors
        return result
    except Exception as e:
        logger.error(f"Error in stop_all_cameras: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to stop cameras: {str(e)}")

@app.get("/video_feed")
async def video_feed(camera_id: str = "cam_0"):
    """Stream video feed from camera with MJPEG (or test image in fallback mode)"""
    async def generate():
        try:
            frame_count = 0
            while True:
                try:
                    with camera_lock:
                        if camera_id not in active_cameras or not active_cameras[camera_id]["running"]:
                            await asyncio.sleep(0.1)
                            continue
                        
                        # Check if in fallback mode
                        mode = active_cameras[camera_id].get("mode", "normal")
                        
                        if mode == "fallback":
                            # Generate a test frame with solid color
                            frame = np.ones((480, 640, 3), dtype=np.uint8) * 50  # Dark gray
                            
                            # Add text
                            cv2.putText(frame, "Camera in Fallback Mode", (50, 100),
                                       cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
                            cv2.putText(frame, "Upload images to test detection", (50, 150),
                                       cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 1)
                            cv2.putText(frame, f"Frame: {frame_count}", (50, 200),
                                       cv2.FONT_HERSHEY_SIMPLEX, 0.7, (255, 255, 255), 1)
                            frame_count += 1
                        else:
                            frame = active_cameras[camera_id]["frame"]
                            if frame is None:
                                await asyncio.sleep(0.1)
                                continue
                            # Copy frame inside lock to avoid race conditions
                            try:
                                frame = frame.copy()
                            except Exception as e:
                                logger.error(f"Error copying frame: {e}")
                                await asyncio.sleep(0.1)
                                continue
                    
                    # Process frame outside lock to avoid blocking camera capture
                    try:
                        # Process detection on frame (verbose=False to reduce log noise in video feed)
                        # We process every frame for responsive detection, but logging is minimal
                        detections = await process_live_detection(frame, verbose=False)
                        
                        # Draw bounding boxes on frame
                        annotated_frame = frame.copy()
                        for det in detections:
                            try:
                                bbox = det["bbox"]
                                x1, y1, x2, y2 = int(bbox["x1"]), int(bbox["y1"]), int(bbox["x2"]), int(bbox["y2"])
                                conf = det["confidence"]
                                det_type = det["detection_type"]
                                
                                # Draw rectangle
                                color = (0, 0, 255) if det_type in ["pistol", "knife"] else (0, 255, 0)
                                cv2.rectangle(annotated_frame, (x1, y1), (x2, y2), color, 2)
                                
                                # Draw label
                                label = f"{det_type} {conf:.2f}"
                                cv2.putText(annotated_frame, label, (x1, y1 - 10), 
                                           cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, 2)
                            except Exception as e:
                                logger.error(f"Error drawing detection: {e}")
                                continue
                        
                        # Count people
                        try:
                            people_count = count_people_from_frame(annotated_frame)
                            if people_count > 0:
                                cv2.putText(annotated_frame, f"People: {people_count}", (10, 30),
                                           cv2.FONT_HERSHEY_SIMPLEX, 1, (0, 255, 0), 2)
                        except Exception as e:
                            logger.debug(f"Error counting people: {e}")
                        
                        # Encode frame as JPEG
                        ret, buffer = cv2.imencode('.jpg', annotated_frame, [cv2.IMWRITE_JPEG_QUALITY, 85])
                        if not ret:
                            await asyncio.sleep(0.033)
                            continue
                        
                        frame_bytes = buffer.tobytes()
                        
                        # MJPEG format
                        yield (b'--frame\r\n'
                               b'Content-Type: image/jpeg\r\n\r\n' + frame_bytes + b'\r\n')
                        
                        await asyncio.sleep(0.033)  # ~30 FPS
                    except Exception as e:
                        logger.error(f"Error processing video frame: {e}")
                        await asyncio.sleep(0.1)
                        continue
                except Exception as e:
                    logger.error(f"Error in video feed loop: {e}")
                    await asyncio.sleep(0.1)
                    continue
        except Exception as e:
            logger.error(f"Video feed generator error: {e}")
    
    return StreamingResponse(generate(), media_type="multipart/x-mixed-replace; boundary=frame")

@api_router.get("/get_detections")
async def get_detections_live():
    """Get current detections from active cameras (for polling)"""
    all_detections = []
    total_people_count = 0
    
    # Copy camera data snapshot to process outside lock
    camera_snapshots = []
    with camera_lock:
        for camera_id, camera_data in active_cameras.items():
            if camera_data["running"] and camera_data["frame"] is not None:
                try:
                    frame = camera_data["frame"].copy()
                    camera_snapshots.append((camera_id, frame))
                except Exception as e:
                    logger.error(f"Error copying frame from camera {camera_id}: {e}")
                    continue
    
    # Process frames outside lock to avoid blocking
    for camera_id, frame in camera_snapshots:
        try:
            # Process detection (verbose=False to reduce log noise)
            detections = await process_live_detection(frame, verbose=False)
            
            # Count people
            people_count = count_people_from_frame(frame)
            total_people_count += people_count
            
            # Add camera info to detections
            for det in detections:
                det["camera_id"] = camera_id
                det["camera_name"] = f"Camera {camera_id}"
            
            all_detections.extend(detections)
        except Exception as e:
            logger.error(f"Error processing detections for camera {camera_id}: {e}")
            continue
    
    # Determine if weapons were detected
    weapons = [d for d in all_detections if d["detection_type"] in ["pistol", "knife"]]
    
    return {
        "detections": all_detections,
        "people_count": total_people_count,
        "weapon_count": len(weapons),
        "has_weapons": len(weapons) > 0,
        "timestamp": datetime.now(timezone.utc).isoformat()
    }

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

# WebSocket for live detection streaming
active_connections: List[WebSocket] = []

# Camera management
active_cameras: dict = {}  # {camera_id: {"cap": cv2.VideoCapture, "running": bool, "frame": np.ndarray, "lock": threading.Lock}}
camera_lock = threading.Lock()

@app.websocket("/ws/camera/{camera_id}")
async def websocket_camera(websocket: WebSocket, camera_id: str):
    """WebSocket endpoint for live detection - receives frames and returns detections"""
    await websocket.accept()
    active_connections.append(websocket)
    logger.info(f"✅ WebSocket connection established for camera: {camera_id}")
    
    try:
        while True:
            try:
                # Receive frame from client
                data = await websocket.receive_text()
                frame_data = json.loads(data)
                
                if 'frame' not in frame_data:
                    logger.warning("No 'frame' key in received data")
                    continue
                
                # Decode base64 image
                try:
                    img_bytes = base64.b64decode(frame_data['frame'])
                    if len(img_bytes) == 0:
                        logger.warning("Empty image bytes received")
                        continue
                    
                    nparr = np.frombuffer(img_bytes, np.uint8)
                    frame = cv2.imdecode(nparr, cv2.IMREAD_COLOR)
                    
                    if frame is None:
                        logger.warning(f"Failed to decode image from base64. Image size: {len(img_bytes)} bytes")
                        await websocket.send_json({"error": "Failed to decode image", "detections": []})
                        continue
                    
                    logger.info(f"✅ Received frame #{frame_data.get('frame_number', '?')}: shape={frame.shape}, dtype={frame.dtype}, base64_size={len(frame_data['frame'])} chars")
                except Exception as e:
                    logger.error(f"Error decoding image: {e}", exc_info=True)
                    await websocket.send_json({"error": f"Failed to decode image: {str(e)}", "detections": []})
                    continue
                
                # Process live detection (returns bounding boxes without saving to DB)
                # Using BGR format directly (YOLO handles it)
                detections = await process_live_detection(frame)
                
                # Always send response, even if no detections (so frontend knows frame was processed)
                response = {
                    "detections": detections,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                    "frame_processed": True
                }
                await websocket.send_json(response)
                
                if detections:
                    logger.info(f"✅ Sent {len(detections)} detection(s) to client")
                else:
                    logger.debug("No detections, sent empty response")
                    
            except WebSocketDisconnect:
                logger.info("WebSocket disconnected")
                break
            except Exception as e:
                logger.error(f"Error in WebSocket loop: {e}", exc_info=True)
                await websocket.send_json({"error": str(e), "detections": []})
                continue
            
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