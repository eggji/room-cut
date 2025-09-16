import os
import shutil
from pathlib import Path
from typing import Optional
from fastapi import UploadFile
import json


class StorageManager:
    """Storage management for uploaded files and results"""
    
    def __init__(self, base_dir: str = "."):
        self.base_dir = Path(base_dir)
        self.uploads_dir = self.base_dir / ".uploads"
        self.runs_dir = self.base_dir / ".runs"
        
        # Create directories if they don't exist
        self.uploads_dir.mkdir(exist_ok=True)
        self.runs_dir.mkdir(exist_ok=True)
    
    async def save_upload(self, job_id: str, file: UploadFile) -> Path:
        """Save uploaded video file"""
        job_dir = self.uploads_dir / job_id
        job_dir.mkdir(exist_ok=True)
        
        # Save the uploaded file
        file_path = job_dir / file.filename
        with open(file_path, "wb") as buffer:
            content = await file.read()
            buffer.write(content)
        
        return file_path
    
    def get_job_dir(self, job_id: str) -> Path:
        """Get job directory path"""
        return self.runs_dir / job_id
    
    def create_job_dir(self, job_id: str) -> Path:
        """Create and return job directory"""
        job_dir = self.get_job_dir(job_id)
        job_dir.mkdir(exist_ok=True)
        return job_dir
    
    def get_result_path(self, job_id: str) -> Path:
        """Get result file path"""
        job_dir = self.get_job_dir(job_id)
        # Ensure job directory exists
        job_dir.mkdir(exist_ok=True)
        return job_dir / "result.json"
    
    def save_result(self, job_id: str, result: dict) -> Path:
        """Save processing result"""
        job_dir = self.create_job_dir(job_id)
        result_path = job_dir / "result.json"
        
        with open(result_path, 'w', encoding='utf-8') as f:
            json.dump(result, f, ensure_ascii=False, indent=2)
        
        return result_path
    
    def save_thumbnail(self, job_id: str, segment_id: int, image_data) -> Path:
        """Save thumbnail image"""
        job_dir = self.create_job_dir(job_id)
        thumbnail_path = job_dir / f"thumbnail_{segment_id}.jpg"
        
        # Save thumbnail (assuming image_data is opencv image)
        import cv2
        cv2.imwrite(str(thumbnail_path), image_data)
        
        return thumbnail_path
    
    def cleanup_job(self, job_id: str) -> bool:
        """Clean up job files"""
        try:
            # Remove from uploads
            upload_dir = self.uploads_dir / job_id
            if upload_dir.exists():
                shutil.rmtree(upload_dir)
            
            # Remove from runs
            run_dir = self.runs_dir / job_id
            if run_dir.exists():
                shutil.rmtree(run_dir)
            
            return True
        except Exception as e:
            print(f"Failed to cleanup job {job_id}: {e}")
            return False
    
    def get_upload_path(self, job_id: str, filename: str) -> Path:
        """Get path to uploaded file"""
        return self.uploads_dir / job_id / filename