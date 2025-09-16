from fastapi import APIRouter, UploadFile, File, HTTPException
from fastapi.responses import FileResponse
from typing import Dict, Any
import uuid
import json
import asyncio
from pathlib import Path
from datetime import datetime
import sys
import os
import logging
sys.path.append(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))

from services.pipeline import VideoPipeline
from services.storage import StorageManager
from app.types import JobStatus

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api", tags=["api"])

# Global instances
storage = StorageManager()
pipeline = VideoPipeline()
jobs: Dict[str, Dict[str, Any]] = {}

@router.post("/upload")
async def upload_video(file: UploadFile = File(...), reuse_cache: bool = True):
    """Upload video and create task"""
    logger.info(f"Upload attempt - filename: {file.filename}, content_type: {file.content_type}")
    
    # Check if it's a video file by content type or file extension
    is_video = False
    if file.content_type and file.content_type.startswith('video/'):
        is_video = True
    elif file.filename:
        video_extensions = ['.mp4', '.mov', '.avi', '.mkv', '.webm', '.m4v']
        is_video = any(file.filename.lower().endswith(ext) for ext in video_extensions)
    
    if not is_video:
        logger.warning(f"Content type check failed: {file.content_type}, filename: {file.filename}")
        raise HTTPException(status_code=400, detail="Please upload a video file")
    
    # Create task ID
    job_id = str(uuid.uuid4())
    
    try:
        # Save uploaded video
        video_path = await storage.save_upload(job_id, file)
        
        # Initialize task status
        jobs[job_id] = {
            "status": JobStatus.PENDING,
            "progress": 0,
            "message": "Task created, waiting for processing",
            "created_at": datetime.now().isoformat(),
            "video_path": str(video_path),
            "filename": file.filename,
            "reuse_cache": reuse_cache
        }

        # Async start processing pipeline
        asyncio.create_task(process_video_async(job_id, reuse_cache))
        
        return {"job_id": job_id, "status": "created"}
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Upload failed: {str(e)}")

@router.get("/status/{job_id}")
async def get_job_status(job_id: str):
    """Get task status"""
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail="Task does not exist")
    
    job = jobs[job_id]
    response = {
        "job_id": job_id,
        "status": job["status"],
        "progress": job["progress"],
        "message": job["message"],
        "created_at": job["created_at"]
    }
    
    # If task is completed, add result information
    if job["status"] == JobStatus.COMPLETED:
        result_path = storage.get_result_path(job_id)
        if result_path.exists():
            with open(result_path, 'r', encoding='utf-8') as f:
                result = json.load(f)
            response["result"] = result
    
    return response

@router.get("/result/{job_id}")
async def get_job_result(job_id: str):
    """Get task result"""
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail="Task does not exist")
    
    if jobs[job_id]["status"] != JobStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Task not yet completed")
    
    result_path = storage.get_result_path(job_id)
    if not result_path.exists():
        raise HTTPException(status_code=404, detail="Result file does not exist")
    
    with open(result_path, 'r', encoding='utf-8') as f:
        result = json.load(f)
    
    return result

@router.put("/result/{job_id}")
async def update_job_result(job_id: str, updated_result: Dict[str, Any]):
    """Update task result (save after user editing)"""
    if job_id not in jobs:
        raise HTTPException(status_code=404, detail="Task does not exist")
    
    try:
        # Save updated result
        result_path = storage.get_result_path(job_id)
        updated_result["updated_at"] = datetime.now().isoformat()
        
        with open(result_path, 'w', encoding='utf-8') as f:
            json.dump(updated_result, f, ensure_ascii=False, indent=2)
        
        return {"message": "Result updated"}
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Update failed: {str(e)}")

@router.get("/file/{job_id}/{filename}")
async def get_file(job_id: str, filename: str):
    """Get task-related files (thumbnails, etc.)"""
    # First try in runs directory (for thumbnails and results)
    file_path = storage.get_job_dir(job_id) / filename
    
    if not file_path.exists():
        # If not found, try in uploads directory (for original video)
        uploads_dir = storage.uploads_dir / job_id
        file_path = uploads_dir / filename
        
        if not file_path.exists():
            raise HTTPException(status_code=404, detail="File does not exist")
    
    return FileResponse(file_path)

@router.get("/cache/list")
async def list_cached_analyses():
    """List all cached analyses"""
    try:
        cached_analyses = await pipeline.list_cached_analyses()
        return {"cached_analyses": cached_analyses}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to list cache: {str(e)}")

@router.delete("/cache/clear")
async def clear_analysis_cache():
    """Clear all cached analyses"""
    try:
        await pipeline.clear_cache()
        return {"message": "Cache cleared successfully"}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to clear cache: {str(e)}")

async def process_video_async(job_id: str, reuse_cache: bool = True):
    """Process video asynchronously"""
    try:
        jobs[job_id]["status"] = JobStatus.PROCESSING
        jobs[job_id]["message"] = "Video Processing..."
        
        video_path = Path(jobs[job_id]["video_path"])
        
        async def progress_callback(progress: int, message: str):
            jobs[job_id]["progress"] = progress
            jobs[job_id]["message"] = message
        
        result = await pipeline.process_video(
            video_path=video_path,
            job_id=job_id,
            progress_callback=progress_callback,
            reuse_previous=reuse_cache
        )
        
        result_path = storage.get_result_path(job_id)
        with open(result_path, 'w', encoding='utf-8') as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        
        jobs[job_id]["status"] = JobStatus.COMPLETED
        jobs[job_id]["progress"] = 100
        jobs[job_id]["message"] = "Processing completed"
        
    except Exception as e:
        jobs[job_id]["status"] = JobStatus.FAILED
        jobs[job_id]["message"] = f"Processing failed: {str(e)}"
        logger.error(f"Job {job_id} failed: {e}")