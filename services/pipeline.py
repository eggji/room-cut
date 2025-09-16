import cv2
import subprocess
import shutil
import numpy as np
import json
import base64
import re
import time
import os
from pathlib import Path
from typing import List, Dict, Any, Callable, Optional, Tuple
import asyncio
from datetime import datetime
import logging
from io import BytesIO

from services.storage import StorageManager

logger = logging.getLogger(__name__)

class VideoPipeline:
    """Advanced video processing pipeline using CLIP embeddings and OpenAI analysis"""

    def __init__(self):
        self.storage = StorageManager()
        # Algorithm parameters
        self.change_threshold = 0.80
        self.min_gap_sec = 1
        self.max_gap_sec = 5
        self.openai_model = "gpt-4o"
        # Cache directory for reusing previous analysis
        self.cache_dir = Path(".cache")
        self.cache_dir.mkdir(exist_ok=True)

    async def process_video(
        self,
        video_path: Path,
        job_id: str,
        progress_callback: Optional[Callable[[int, str], None]] = None,
        debug_step: Optional[int] = None,
        reuse_previous: bool = True
    ) -> Dict[str, Any]:
        """Advanced video processing pipeline using CLIP + OpenAI"""

        async def update_progress(progress: int, message: str):
            logger.info(f"Progress {progress}%: {message}")
            if progress_callback:
                await progress_callback(progress, message)

        try:
            # 1. Video preprocessing and information extraction
            await update_progress(5, "Analyzing video information...")
            video_info = await self._get_video_info(video_path)
            logger.info(f"Video info extracted: {video_info}")

            # Check if we can reuse previous analysis
            if reuse_previous:
                cached_result = await self._try_load_cached_result(video_path, video_info, job_id)
                if cached_result:
                    await update_progress(100, "Loaded from previous analysis cache")
                    return cached_result

            # 2. Prepare video (no compression needed for this algorithm)
            await update_progress(10, "Preparing video...")
            processed_path = video_path  # Use original video directly

            # 3. Extract best frames (1fps sharpest)
            await update_progress(20, "Step 1: Extracting sharpest frames at 1fps...")
            job_dir = self.storage.create_job_dir(job_id)
            frames_dir = job_dir / "best_frames"
            n_frames = await self._extract_1fps_best(processed_path, frames_dir)

            # 4. Select representative frames using CLIP embeddings
            await update_progress(40, "Step 2: Selecting representative frames using CLIP...")
            reps_dir = job_dir / "representatives"
            groups, reps = await self._select_representative_frames(frames_dir, reps_dir)

            # 5. Analyze frames with OpenAI
            await update_progress(60, "Step 3: Analyzing frames with OpenAI...")
            results_jsonl = reps_dir / "openai_results.jsonl"
            await self._call_openai(reps, results_jsonl)

            # 6. Build timeline and segments
            await update_progress(80, "Step 4: Building timeline and segments...")
            timeline_dir = job_dir / "timeline"
            timeline_dir.mkdir(exist_ok=True)
            timeline_json = timeline_dir / "final_timeline.json"
            segments = await self._build_timeline(groups, reps, results_jsonl, timeline_json)

            # 7. Generate thumbnails for final segments
            await update_progress(90, "Generating thumbnails...")
            thumbnails = await self._generate_thumbnails(processed_path, segments, job_id)

            # 8. Build final result - simplified for web display
            await update_progress(95, "Generating final result...")
            result = {
                "job_id": job_id,
                "video_info": video_info,
                "segments": segments,  # Only final segments
                "thumbnails": thumbnails,  # Only final thumbnails
                "processing_info": {
                    "total_frames": n_frames,
                    "segments_count": len(segments),
                    "representative_frames": len(reps),
                    "groups_count": len(groups),
                    "processed_at": datetime.now().isoformat(),
                    "version": "2.0",
                    "algorithm": "CLIP_OpenAI"
                }
            }

            # 9. Cache the result for future reuse
            await self._cache_result(video_path, video_info, result, job_dir)

            await update_progress(100, "Processing completed")
            return result

        except Exception as e:
            logger.error(f"Pipeline error: {str(e)}")
            await update_progress(-1, f"Processing failed: {str(e)}")
            raise

    async def _get_video_info(self, video_path: Path) -> Dict[str, Any]:
        """Get basic video information"""
        cap = cv2.VideoCapture(str(video_path))

        try:
            fps = cap.get(cv2.CAP_PROP_FPS)
            frame_count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
            width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
            height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
            duration = frame_count / fps if fps > 0 else 0

            return {
                "filename": video_path.name,
                "duration": duration,
                "fps": fps,
                "frame_count": frame_count,
                "width": width,
                "height": height,
                "size_bytes": video_path.stat().st_size
            }
        finally:
            cap.release()

    # =============== Utility functions from algo.py ===============
    def _ensure_dir(self, p: Path) -> Path:
        p.mkdir(parents=True, exist_ok=True)
        return p

    def _natural_key(self, p: Path) -> int:
        m = re.search(r'(\d+)', p.stem)
        return int(m.group(1)) if m else 0

    def _frame_sharpness(self, bgr):
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        return cv2.Laplacian(gray, cv2.CV_64F).var()

    def _cosine(self, a: np.ndarray, b: np.ndarray) -> float:
        return float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-8))

    def _img_to_dataurl(self, p: Path) -> str:
        """Convert image to base64 data URL for OpenAI"""
        from PIL import Image
        img = Image.open(p).convert("RGB")
        buf = BytesIO()
        img.save(buf, format="JPEG", quality=90, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("utf-8")
        return f"data:image/jpeg;base64,{b64}"

    # =============== Step 1: Extract 1fps best frames ===============
    async def _extract_1fps_best(self, video_path: Path, out_dir: Path) -> int:
        """Extract sharpest frame per second"""
        out_dir = self._ensure_dir(out_dir)
        cap = cv2.VideoCapture(str(video_path))

        try:
            fps = cap.get(cv2.CAP_PROP_FPS)
            per_sec = int(round(fps)) or 1

            sec, saved = 0, 0
            while True:
                frames = []
                for _ in range(per_sec):
                    ret, frame = cap.read()
                    if not ret:
                        break
                    frames.append(frame)

                if not frames:
                    break

                # Select sharpest frame
                scores = [self._frame_sharpness(f) for f in frames]
                best = frames[int(np.argmax(scores))]

                out_path = out_dir / f"frame_{sec:05d}.jpg"
                cv2.imwrite(str(out_path), best)

                sec += 1
                saved += 1

                # Async yield every 10 seconds
                if sec % 10 == 0:
                    await asyncio.sleep(0.01)

            logger.info(f"Extracted {saved} best frames -> {out_dir}")
            return saved

        finally:
            cap.release()

    # =============== Step 2: Select representative frames using CLIP ===============
    async def _load_clip(self):
        """Load CLIP model"""
        try:
            import torch
            import open_clip
            device = "cuda" if torch.cuda.is_available() else "cpu"
            model, _, preprocess = open_clip.create_model_and_transforms(
                "ViT-L-14", pretrained="openai", device=device
            )
            model.eval()
            return model, preprocess, device
        except ImportError:
            logger.warning("CLIP not available, using fallback similarity")
            return None, None, None

    async def _embed_image(self, pil_img, model, preprocess, device):
        """Get CLIP embedding for image"""
        if model is None:
            # Fallback to simple color histogram
            img_array = np.array(pil_img.resize((224, 224)))
            hist = np.histogram(img_array.flatten(), bins=256)[0]
            return hist / hist.sum()

        import torch
        with torch.inference_mode():
            x = preprocess(pil_img).unsqueeze(0).to(device)
            feat = model.encode_image(x)
            feat = feat / feat.norm(dim=-1, keepdim=True)
            return feat.squeeze(0).cpu().numpy()

    async def _select_representative_frames(self, frames_dir: Path, output_dir: Path):
        """Select representative frames using CLIP embeddings"""
        from PIL import Image

        output_dir = self._ensure_dir(output_dir)
        files = sorted(frames_dir.glob("*.jpg"), key=self._natural_key)

        if not files:
            return [], []

        # Load CLIP model
        model, preprocess, device = await self._load_clip()

        groups = []
        reps = []
        last_idx, last_emb = None, None
        group_id = 1
        current_group = []

        logger.info(f"Processing {len(files)} frames with CLIP embeddings...")

        for i, fp in enumerate(files):
            sec = self._natural_key(fp)
            pil_img = Image.open(fp).convert("RGB")
            emb = await self._embed_image(pil_img, model, preprocess, device)

            if last_idx is None:
                # First frame
                current_group = [(sec, fp, emb)]
                last_idx, last_emb = sec, emb
                continue

            # Calculate similarity
            sim = self._cosine(emb, last_emb)
            gap = sec - last_idx
            is_different = (sim < self.change_threshold and gap >= self.min_gap_sec) or gap >= self.max_gap_sec

            if is_different:
                # End current group, select representative
                if current_group:
                    # Select sharpest frame as representative
                    best = max(current_group, key=lambda x: self._frame_sharpness(cv2.imread(str(x[1]))))
                    out_path = output_dir / f"rep_{group_id:03d}_{best[0]:05d}.jpg"
                    Image.open(best[1]).save(out_path)
                    reps.append((group_id, best[0], out_path))
                    groups.append(current_group)
                    group_id += 1

                # Start new group
                current_group = [(sec, fp, emb)]
                last_idx, last_emb = sec, emb
            else:
                # Add to current group
                current_group.append((sec, fp, emb))

            # Async yield periodically
            if i % 20 == 0:
                await asyncio.sleep(0.01)

        # Handle last group
        if current_group:
            best = max(current_group, key=lambda x: self._frame_sharpness(cv2.imread(str(x[1]))))
            out_path = output_dir / f"rep_{group_id:03d}_{best[0]:05d}.jpg"
            Image.open(best[1]).save(out_path)
            reps.append((group_id, best[0], out_path))
            groups.append(current_group)

        logger.info(f"Selected {len(reps)} representative frames from {len(groups)} groups")
        return groups, reps

    # =============== Step 3: OpenAI Analysis ===============
    async def _call_openai(self, reps: List, results_jsonl: Path):
        """Analyze frames with OpenAI vision model"""
        api_key = os.getenv("OPENAI_API_KEY")
        if not api_key:
            logger.warning("OPENAI_API_KEY not found, creating dummy results")
            await self._create_dummy_results(reps, results_jsonl)
            return

        try:
            from openai import OpenAI
            client = OpenAI(api_key=api_key)
        except ImportError:
            logger.warning("OpenAI not available, creating dummy results")
            await self._create_dummy_results(reps, results_jsonl)
            return

        # OpenAI prompts from algo.py
        SYSTEM_FIRST = """You are a veteran home inspector analyzing first-person photos captured while walking through a single-family house.
Your task: identify the room type of the CURRENT image using only visible evidence. Be conservative; if uncertain, say "unknown".

Use the fixed label set:
- bedroom, kitchen, dining_room, living_room, bathroom, hallway, unknown

Return only valid JSON (no prose)."""

        USER_FIRST = """CURRENT image is attached.

Respond in compact JSON with this schema:
{
  "room_type": "bedroom|kitchen|dining_room|living_room|bathroom|hallway|unknown",
  "room_confidence": 0.0-1.0,
  "evidence": ["short visual cues"],
  "notes": "≤15 words, optional"
}"""

        SYSTEM_NEXT = """You are a veteran home inspector analyzing consecutive first-person photos while walking through a single-family house.

For the CURRENT image, decide:
1) Are PREVIOUS and CURRENT the same physical room? (same_room vs different_room vs unsure)
2) What is the CURRENT image's room type?

Return JSON only (no prose)."""

        USER_NEXT = """PREVIOUS and CURRENT images are attached.

Respond in compact JSON with this schema:
{
  "same_room": "same_room|different_room|unsure",
  "same_room_confidence": 0.0-1.0,
  "room_type": "bedroom|kitchen|dining_room|living_room|bathroom|hallway|unknown",
  "room_confidence": 0.0-1.0,
  "evidence": ["short visual cues"],
  "notes": "≤15 words, optional"
}"""

        def safe_json_loads(text):
            try:
                text = text.strip()
                if text.startswith('```json'):
                    text = text[7:]
                if text.endswith('```'):
                    text = text[:-3]
                text = text.strip()
                return json.loads(text)
            except Exception:
                return {"_parse_error": True, "raw_text": text}

        with open(results_jsonl, "w", encoding="utf-8") as f:
            for i, (gid, sec, p) in enumerate(reps):
                sys_text = SYSTEM_FIRST if i == 0 else SYSTEM_NEXT
                user_text = USER_FIRST if i == 0 else USER_NEXT

                contents = [{"type": "text", "text": user_text}]
                if i == 0:
                    contents.append({"type": "image_url", "image_url": {"url": self._img_to_dataurl(p)}})
                else:
                    contents.append({"type": "image_url", "image_url": {"url": self._img_to_dataurl(reps[i-1][2])}})
                    contents.append({"type": "image_url", "image_url": {"url": self._img_to_dataurl(p)}})

                for retry in range(3):
                    try:
                        resp = client.chat.completions.create(
                            model=self.openai_model,
                            messages=[
                                {"role": "system", "content": sys_text},
                                {"role": "user", "content": contents}
                            ]
                        )
                        text = resp.choices[0].message.content.strip()
                        parsed = safe_json_loads(text)

                        rec = {
                            "group_id": gid,
                            "rep_sec": sec,
                            "image_path": str(p),
                            "response": parsed,
                            "raw": text
                        }
                        f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                        await asyncio.sleep(1)  # Rate limiting
                        break
                    except Exception as e:
                        logger.warning(f"OpenAI API error (retry {retry+1}): {e}")
                        if retry == 2:
                            rec = {
                                "group_id": gid,
                                "rep_sec": sec,
                                "image_path": str(p),
                                "response": {"_api_error": True, "error": str(e)},
                                "raw": ""
                            }
                            f.write(json.dumps(rec, ensure_ascii=False) + "\n")
                        time.sleep(2)

    async def _create_dummy_results(self, reps: List, results_jsonl: Path):
        """Create dummy OpenAI results for testing"""
        room_types = ["bedroom", "kitchen", "dining_room", "living_room", "bathroom", "hallway", "unknown"]

        with open(results_jsonl, "w", encoding="utf-8") as f:
            for i, (gid, sec, p) in enumerate(reps):
                if i == 0:
                    response = {
                        "room_type": np.random.choice(room_types),
                        "room_confidence": np.random.uniform(0.6, 0.9),
                        "evidence": ["dummy evidence"],
                        "notes": "dummy analysis"
                    }
                else:
                    response = {
                        "same_room": np.random.choice(["same_room", "different_room"], p=[0.3, 0.7]),
                        "same_room_confidence": np.random.uniform(0.5, 0.8),
                        "room_type": np.random.choice(room_types),
                        "room_confidence": np.random.uniform(0.6, 0.9),
                        "evidence": ["dummy evidence"],
                        "notes": "dummy analysis"
                    }

                rec = {
                    "group_id": gid,
                    "rep_sec": sec,
                    "image_path": str(p),
                    "response": response,
                    "raw": json.dumps(response)
                }
                f.write(json.dumps(rec, ensure_ascii=False) + "\n")

    # =============== Step 4: Build Timeline ===============
    async def _build_timeline(self, groups, reps, results_jsonl: Path, out_json: Path):
        """Build timeline from OpenAI analysis results"""
        results = {}
        with open(results_jsonl, encoding="utf-8") as f:
            for line in f:
                o = json.loads(line)
                results[o["group_id"]] = o["response"]

        segments = []
        if not groups:
            return segments

        # First segment
        r1 = results.get(1, {})
        seg = {
            "segment_id": 1,
            "start_time": groups[0][0][0],
            "end_time": groups[0][-1][0],
            "room_type": r1.get("room_type", "unknown"),
            "room_label": self._get_room_label(r1.get("room_type", "unknown")),
            "confidence": r1.get("room_confidence", 0.5),
            "source_groups": [1],
            "evidence": r1.get("evidence", []),
            "notes": r1.get("notes", ""),
            "type": "AI Classification",
            "detection_method": "OpenAI GPT-4o Vision"
        }

        # Process remaining groups
        for gid, g in enumerate(groups[1:], 2):
            r = results.get(gid, {})
            decision = r.get("same_room", "different_room")

            if decision == "same_room":
                # Extend current segment
                seg["end_time"] = g[-1][0]
                seg["source_groups"].append(gid)
            else:
                # End current segment and start new one
                segments.append(seg)
                seg = {
                    "segment_id": len(segments) + 1,
                    "start_time": g[0][0],
                    "end_time": g[-1][0],
                    "room_type": r.get("room_type", "unknown"),
                    "room_label": self._get_room_label(r.get("room_type", "unknown")),
                    "confidence": r.get("room_confidence", 0.5),
                    "source_groups": [gid],
                    "evidence": r.get("evidence", []),
                    "notes": r.get("notes", ""),
                    "type": "AI Classification",
                    "detection_method": "OpenAI GPT-4o Vision"
                }

        segments.append(seg)

        # Add duration to each segment
        for seg in segments:
            seg["duration"] = seg["end_time"] - seg["start_time"]

        # Apply intelligent unknown room processing
        segments = await self._process_unknown_segments(segments, results)

        # Save timeline
        with open(out_json, "w", encoding="utf-8") as f:
            json.dump(segments, f, ensure_ascii=False, indent=2)

        logger.info(f"Built timeline with {len(segments)} segments")
        return segments

    async def _process_unknown_segments(self, segments: List[Dict], results: Dict) -> List[Dict]:
        """Apply intelligent processing to unknown room segments"""
        logger.info("Processing unknown segments with intelligent inference...")

        # Step 1: Infer unknown room types using context
        for i, seg in enumerate(segments):
            if seg["room_type"] == "unknown":
                inferred_room, reason = self._infer_unknown_room_type(i, segments, results)
                if inferred_room != "unknown":
                    # Preserve original unknown information
                    seg["original_room_type"] = "unknown"
                    seg["inference_reason"] = reason
                    seg["room_type"] = inferred_room
                    seg["room_label"] = self._get_room_label(inferred_room)
                    logger.info(f"Inferred unknown segment {seg['segment_id']}: unknown -> {inferred_room} ({reason})")

        # Step 2: Handle remaining unknown segments by merging or inheriting
        processed_segments = []
        i = 0
        while i < len(segments):
            seg = segments[i]
            if seg["room_type"] == "unknown":
                if processed_segments:  # Merge to previous segment
                    processed_segments[-1]["end_time"] = seg["end_time"]
                    processed_segments[-1]["duration"] += seg["duration"]
                    processed_segments[-1]["source_groups"].extend(seg["source_groups"])

                    # Preserve unknown region metadata
                    if "unknown_regions" not in processed_segments[-1]:
                        processed_segments[-1]["unknown_regions"] = []
                    processed_segments[-1]["unknown_regions"].append({
                        "start_time": seg["start_time"],
                        "end_time": seg["end_time"],
                        "duration": seg["duration"],
                        "source_groups": seg["source_groups"],
                        "original_room_type": "unknown",
                        "evidence": seg.get("evidence", []),
                        "notes": seg.get("notes", "")
                    })
                    logger.info(f"Merged unknown segment {seg['segment_id']} into {processed_segments[-1]['room_type']} segment")
                else:  # First segment is unknown, keep it
                    processed_segments.append(seg)
            else:
                # Check for cross-unknown fusion with same room type
                if (processed_segments and
                    processed_segments[-1]["room_type"] == seg["room_type"] and
                    processed_segments[-1]["room_type"] != "unknown"):
                    # Fuse across unknown gap
                    processed_segments[-1]["end_time"] = seg["end_time"]
                    processed_segments[-1]["duration"] += seg["duration"]
                    processed_segments[-1]["source_groups"].extend(seg["source_groups"])

                    # Preserve inference metadata
                    if "inference_reason" in seg:
                        if "inferred_regions" not in processed_segments[-1]:
                            processed_segments[-1]["inferred_regions"] = []
                        processed_segments[-1]["inferred_regions"].append({
                            "start_time": seg["start_time"],
                            "end_time": seg["end_time"],
                            "duration": seg["duration"],
                            "source_groups": seg["source_groups"],
                            "inference_reason": seg["inference_reason"],
                            "original_room_type": seg.get("original_room_type", seg["room_type"])
                        })
                    logger.info(f"Fused {seg['room_type']} segment {seg['segment_id']} across unknown gap")
                else:
                    processed_segments.append(seg)
            i += 1

        # Step 3: Merge adjacent segments of same room type
        merged_segments = []
        for seg in processed_segments:
            if (merged_segments and
                merged_segments[-1]["room_type"] == seg["room_type"] and
                merged_segments[-1]["room_type"] != "unknown"):
                # Merge to previous segment
                merged_segments[-1]["end_time"] = seg["end_time"]
                merged_segments[-1]["duration"] += seg["duration"]
                merged_segments[-1]["source_groups"].extend(seg["source_groups"])

                # Merge metadata
                for key in ["unknown_regions", "inferred_regions"]:
                    if key in seg:
                        if key not in merged_segments[-1]:
                            merged_segments[-1][key] = []
                        merged_segments[-1][key].extend(seg[key])
                logger.info(f"Merged adjacent {seg['room_type']} segments")
            else:
                merged_segments.append(seg)

        # Step 4: Fill time gaps and reassign segment IDs
        for i, seg in enumerate(merged_segments, 1):
            seg["segment_id"] = i
            # Fill gaps by extending previous segment (optional)
            if i > 1:
                prev_seg = merged_segments[i-2]
                gap = seg["start_time"] - prev_seg["end_time"]
                if 0 < gap <= 2:  # Fill small gaps (≤2 seconds)
                    prev_seg["end_time"] = seg["start_time"] - 0.1
                    prev_seg["duration"] += gap

        logger.info(f"Unknown processing complete: {len(segments)} -> {len(merged_segments)} segments")
        return merged_segments

    def _infer_unknown_room_type(self, unknown_idx: int, segments: List[Dict], results: Dict) -> Tuple[str, str]:
        """Infer unknown room type based on context and confidence"""
        unknown_seg = segments[unknown_idx]
        if not unknown_seg["source_groups"]:
            return "unknown", "no_source_groups"

        # Get OpenAI result for this unknown segment
        source_group = unknown_seg["source_groups"][0]
        unknown_result = results.get(source_group, {})
        same_room_conf = unknown_result.get("same_room_confidence", 0.0)
        same_room_decision = unknown_result.get("same_room", "different_room")

        # Strategy 1: High same_room confidence - inherit from previous non-unknown room
        if same_room_conf > 0.8 and same_room_decision == "same_room":
            for j in range(unknown_idx - 1, -1, -1):
                if segments[j]["room_type"] != "unknown":
                    return segments[j]["room_type"], "high_same_room_confidence"

        # Strategy 2: Surrounded by same room type
        prev_room = segments[unknown_idx - 1]["room_type"] if unknown_idx > 0 else None
        next_room = segments[unknown_idx + 1]["room_type"] if unknown_idx < len(segments) - 1 else None

        if prev_room and next_room and prev_room == next_room and prev_room != "unknown":
            return prev_room, "surrounded_by_same_room"

        # Strategy 3: Moderate same_room confidence - inherit from previous
        if same_room_conf > 0.6 and same_room_decision == "same_room":
            for j in range(unknown_idx - 1, -1, -1):
                if segments[j]["room_type"] != "unknown":
                    return segments[j]["room_type"], "moderate_same_room_confidence"

        # Strategy 4: Short unknown segment (< 3 seconds) - likely continuation
        if unknown_seg["duration"] < 3.0 and unknown_idx > 0:
            prev_seg = segments[unknown_idx - 1]
            if prev_seg["room_type"] != "unknown":
                return prev_seg["room_type"], "short_duration_continuation"

        return "unknown", "cannot_infer"

    def _get_room_label(self, room_type: str) -> str:
        """Convert room type to display label"""
        labels = {
            "bedroom": "Bedroom",
            "kitchen": "Kitchen",
            "dining_room": "Dining Room",
            "living_room": "Living Room",
            "bathroom": "Bathroom",
            "hallway": "Hallway",
            "unknown": "Unknown"
        }
        return labels.get(room_type, "Unknown")

    # =============== Generate Thumbnails ===============
    async def _generate_thumbnails(
        self,
        video_path: Path,
        segments: List[Dict],
        job_id: str,
        step_suffix: str = "final"
    ) -> List[Dict[str, str]]:
        """Generate segment thumbnails"""
        thumbnails = []
        cap = cv2.VideoCapture(str(video_path))
        fps = cap.get(cv2.CAP_PROP_FPS)

        job_dir = self.storage.get_job_dir(job_id)

        try:
            for segment in segments:
                # Use segment midpoint as thumbnail time
                mid_time = (segment["start_time"] + segment["end_time"]) / 2
                frame_num = int(mid_time * fps)

                cap.set(cv2.CAP_PROP_POS_FRAMES, frame_num)
                ret, frame = cap.read()

                if ret:
                    # Scale thumbnail
                    height, width = frame.shape[:2]
                    if width > 320:
                        scale = 320 / width
                        new_width = int(width * scale)
                        new_height = int(height * scale)
                        frame = cv2.resize(frame, (new_width, new_height))

                    # Save thumbnail
                    thumbnail_filename = f"thumb_{step_suffix}_{segment['segment_id']}.jpg"
                    thumbnail_path = job_dir / thumbnail_filename
                    cv2.imwrite(str(thumbnail_path), frame)

                    thumbnails.append({
                        "segment_id": segment["segment_id"],
                        "filename": thumbnail_filename,
                        "url": f"/api/file/{job_id}/{thumbnail_filename}",
                        "step": step_suffix
                    })

        finally:
            cap.release()

        return thumbnails

    # =============== Cache Management ===============
    def _get_video_hash(self, video_path: Path, video_info: Dict) -> str:
        """Generate a unique hash for video based on path, size, and duration"""
        import hashlib

        # Combine video path, file size, duration, and algorithm parameters
        content = f"{video_path.name}_{video_info['size_bytes']}_{video_info['duration']:.2f}_{self.change_threshold}_{self.min_gap_sec}_{self.max_gap_sec}"
        return hashlib.md5(content.encode()).hexdigest()

    async def _try_load_cached_result(self, video_path: Path, video_info: Dict, job_id: str) -> Optional[Dict]:
        """Try to load cached analysis result"""
        video_hash = self._get_video_hash(video_path, video_info)
        cache_file = self.cache_dir / f"{video_hash}.json"

        if not cache_file.exists():
            logger.info("No cached result found")
            return None

        try:
            with open(cache_file, 'r', encoding='utf-8') as f:
                cached_data = json.load(f)

            # Validate cache data
            if 'result' not in cached_data or 'segments' not in cached_data['result']:
                logger.warning("Invalid cached data structure")
                return None

            # Update job_id and timestamps
            result = cached_data['result'].copy()
            result['job_id'] = job_id
            result['processing_info']['processed_at'] = datetime.now().isoformat()
            result['processing_info']['loaded_from_cache'] = True
            result['processing_info']['original_cache_date'] = cached_data['result']['processing_info'].get('processed_at', 'unknown')

            # Copy cached thumbnails to current job directory
            await self._copy_cached_thumbnails(cached_data['cache_dir'], job_id, result)

            logger.info(f"Loaded cached result from {cache_file}")
            return result

        except Exception as e:
            logger.warning(f"Failed to load cached result: {e}")
            return None

    async def _copy_cached_thumbnails(self, cached_job_dir: str, new_job_id: str, result: Dict):
        """Copy thumbnails from cache to new job directory"""
        try:
            cached_dir = Path(cached_job_dir)
            new_job_dir = self.storage.get_job_dir(new_job_id)

            if not cached_dir.exists():
                logger.warning(f"Cached directory not found: {cached_dir}")
                return

            # Copy thumbnail files and update URLs
            new_thumbnails = []
            for thumb in result.get('thumbnails', []):
                old_filename = thumb['filename']
                cached_thumb_path = cached_dir / old_filename

                if cached_thumb_path.exists():
                    # Copy to new job directory
                    new_thumb_path = new_job_dir / old_filename
                    shutil.copy2(cached_thumb_path, new_thumb_path)

                    # Update URL
                    new_thumbnails.append({
                        **thumb,
                        'url': f"/api/file/{new_job_id}/{old_filename}"
                    })
                else:
                    logger.warning(f"Cached thumbnail not found: {cached_thumb_path}")

            result['thumbnails'] = new_thumbnails
            logger.info(f"Copied {len(new_thumbnails)} thumbnails from cache")

        except Exception as e:
            logger.error(f"Failed to copy cached thumbnails: {e}")
            # Don't fail the whole process, just log the error
            result['thumbnails'] = []

    async def _cache_result(self, video_path: Path, video_info: Dict, result: Dict, job_dir: Path):
        """Cache the analysis result for future reuse"""
        try:
            video_hash = self._get_video_hash(video_path, video_info)
            cache_file = self.cache_dir / f"{video_hash}.json"

            cache_data = {
                'video_path': str(video_path),
                'video_info': video_info,
                'video_hash': video_hash,
                'cache_dir': str(job_dir),
                'algorithm_params': {
                    'change_threshold': self.change_threshold,
                    'min_gap_sec': self.min_gap_sec,
                    'max_gap_sec': self.max_gap_sec,
                    'openai_model': self.openai_model
                },
                'cached_at': datetime.now().isoformat(),
                'result': result
            }

            with open(cache_file, 'w', encoding='utf-8') as f:
                json.dump(cache_data, f, ensure_ascii=False, indent=2)

            logger.info(f"Cached analysis result to {cache_file}")

            # Clean up old cache files (keep only last 50)
            await self._cleanup_old_cache()

        except Exception as e:
            logger.error(f"Failed to cache result: {e}")
            # Don't fail the whole process

    async def _cleanup_old_cache(self):
        """Clean up old cache files to prevent disk space issues"""
        try:
            cache_files = list(self.cache_dir.glob("*.json"))

            if len(cache_files) > 50:
                # Sort by modification time and keep only the 50 most recent
                cache_files.sort(key=lambda x: x.stat().st_mtime, reverse=True)

                for old_file in cache_files[50:]:
                    old_file.unlink()
                    logger.debug(f"Cleaned up old cache file: {old_file}")

        except Exception as e:
            logger.error(f"Failed to cleanup old cache: {e}")

    async def list_cached_analyses(self) -> List[Dict]:
        """List all cached analyses"""
        cached_analyses = []

        try:
            for cache_file in self.cache_dir.glob("*.json"):
                try:
                    with open(cache_file, 'r', encoding='utf-8') as f:
                        cache_data = json.load(f)

                    cached_analyses.append({
                        'video_hash': cache_data['video_hash'],
                        'video_path': cache_data['video_path'],
                        'cached_at': cache_data['cached_at'],
                        'segments_count': len(cache_data['result'].get('segments', [])),
                        'duration': cache_data['video_info'].get('duration', 0),
                        'algorithm_params': cache_data.get('algorithm_params', {})
                    })

                except Exception as e:
                    logger.warning(f"Failed to read cache file {cache_file}: {e}")

        except Exception as e:
            logger.error(f"Failed to list cached analyses: {e}")

        return sorted(cached_analyses, key=lambda x: x['cached_at'], reverse=True)

    async def clear_cache(self):
        """Clear all cached analyses"""
        try:
            for cache_file in self.cache_dir.glob("*.json"):
                cache_file.unlink()
            logger.info("Cleared all cached analyses")
        except Exception as e:
            logger.error(f"Failed to clear cache: {e}")