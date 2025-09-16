from enum import Enum
from typing import Dict, List, Any, Optional
from pydantic import BaseModel

class JobStatus(str, Enum):
    """Job status enumeration"""
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"

class VideoInfo(BaseModel):
    """Video information model"""
    filename: str
    duration: float
    fps: float
    frame_count: int
    width: int
    height: int
    size_bytes: int

class FrameFeatures(BaseModel):
    """Frame features model"""
    hist_r: List[float]
    hist_g: List[float]
    hist_b: List[float]
    brightness_mean: float
    brightness_std: float
    edge_density: float
    dominant_color: List[int]

class FrameData(BaseModel):
    """Frame data model"""
    timestamp: float
    frame_num: int
    features: FrameFeatures
    type: str  # "coarse" or "fine"

class Segment(BaseModel):
    """Video segment model"""
    segment_id: int
    start_time: float
    end_time: float
    room_type: str
    room_label: str
    confidence: float
    classification_confidence: Optional[float] = None
    reasoning: Optional[str] = None
    frame_indices: List[int]
    features_summary: Optional[Dict[str, Any]] = None

class Thumbnail(BaseModel):
    """Thumbnail model"""
    segment_id: int
    filename: str
    url: str

class ProcessingResult(BaseModel):
    """Processing result model"""
    job_id: str
    video_info: VideoInfo
    segments: List[Segment]
    thumbnails: List[Thumbnail]
    processing_info: Dict[str, Any]

class JobResponse(BaseModel):
    """Job response model"""
    job_id: str
    status: JobStatus
    progress: int
    message: str
    created_at: str
    result: Optional[ProcessingResult] = None