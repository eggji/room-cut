// Global state
let currentJobId = null;
let currentResult = null;
let timelineZoom = 1.0;
let selectedSegmentId = null;
let videoPlayer = null;
let isDragging = false;
let dragType = null; // 'left', 'right', 'move'
let dragStartX = 0;
let dragStartTime = 0;

// Room type label mapping
const roomLabels = {
    'living_room': 'Living Room',
    'bedroom': 'Bedroom',
    'kitchen': 'Kitchen',
    'bathroom': 'Bathroom',
    'dining_room': 'Dining Room',
    'study_room': 'Study Room',
    'balcony': 'Balcony',
    'corridor': 'Corridor',
    'hallway': 'Hallway',
    'other': 'Other'
};

// Initialize after DOM loaded
document.addEventListener('DOMContentLoaded', function() {
    initializeApp();
});

function initializeApp() {
    console.log('Initializing app...');
    
    // File upload handling
    const videoInput = document.getElementById('videoInput');
    const uploadArea = document.getElementById('uploadArea');
    const uploadBtn = document.getElementById('uploadBtn');
    
    console.log('Video input element:', videoInput);
    console.log('Upload area element:', uploadArea);
    console.log('Upload button element:', uploadBtn);
    
    if (videoInput) {
        videoInput.addEventListener('change', handleFileSelect);
        console.log('Added change listener to video input');
    } else {
        console.error('Video input element not found!');
    }
    
    if (uploadBtn) {
        // Click upload button
        uploadBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            console.log('Upload button clicked');
            if (videoInput) {
                videoInput.click();
            }
        });
        console.log('Added click listener to upload button');
    } else {
        console.error('Upload button element not found!');
    }
    
    if (uploadArea) {
        // Drag and drop upload
        uploadArea.addEventListener('dragover', handleDragOver);
        uploadArea.addEventListener('dragleave', handleDragLeave);
        uploadArea.addEventListener('drop', handleDrop);
        
        // Click upload area (but not the button)
        uploadArea.addEventListener('click', (e) => {
            // Only trigger if not clicking on the button
            if (e.target !== uploadBtn && !uploadBtn.contains(e.target)) {
                console.log('Upload area clicked (not button)');
                if (videoInput) {
                    videoInput.click();
                }
            }
        });
        console.log('Added event listeners to upload area');
    } else {
        console.error('Upload area element not found!');
    }
    
    
    console.log('App initialization complete');
}

// File handling functions
function handleFileSelect(event) {
    console.log('File selected:', event.target.files);
    const file = event.target.files[0];
    if (file) {
        console.log('File details:', {
            name: file.name,
            type: file.type,
            size: file.size
        });
        uploadVideo(file);
    } else {
        console.log('No file selected');
    }
    
    // Clear input value to ensure change event triggers for same file
    event.target.value = '';
}

function handleDragOver(event) {
    event.preventDefault();
    event.currentTarget.classList.add('drag-over');
}

function handleDragLeave(event) {
    event.currentTarget.classList.remove('drag-over');
}

function handleDrop(event) {
    event.preventDefault();
    event.currentTarget.classList.remove('drag-over');
    
    const files = event.dataTransfer.files;
    if (files.length > 0 && files[0].type.startsWith('video/')) {
        uploadVideo(files[0]);
    } else {
        showError('Please upload a video file');
    }
}

// Upload video
async function uploadVideo(file) {
    try {
        console.log('=== Starting upload process ===');
        console.log('File info:', {
            name: file.name,
            type: file.type,
            size: file.size,
            lastModified: file.lastModified
        });

        // Validate file type
        if (!file.type.startsWith('video/') && !file.name.match(/\.(mp4|mov|avi|mkv|webm|m4v)$/i)) {
            throw new Error('Please select a video file (MP4, MOV, AVI, MKV, WEBM, M4V)');
        }

        console.log('File validation passed, showing processing interface');
        showSection('processingSection');
        updateProgress(0, 'Uploading video...');

        // Clear any previous job ID display
        let jobIdDisplay = document.getElementById('jobIdDisplay');
        if (jobIdDisplay) {
            jobIdDisplay.textContent = 'Generating...';
        }
        
        const formData = new FormData();
        formData.append('file', file);
        
        
        console.log('Sending request to /api/upload');
        const response = await fetch('/api/upload', {
            method: 'POST',
            body: formData
        });
        
        console.log('Response status:', response.status);
        console.log('Response headers:', Object.fromEntries(response.headers.entries()));
        
        if (!response.ok) {
            const errorText = await response.text();
            console.error('Upload failed:', response.status, errorText);
            throw new Error(`Server error: ${response.status} - ${errorText}`);
        }
        
        const data = await response.json();
        console.log('Upload successful, response data:', data);

        if (!data.job_id) {
            console.error('Server response missing job_id:', data);
            throw new Error('Server did not return job ID');
        }

        currentJobId = data.job_id;
        console.log('Current job ID set to:', currentJobId);

        const jobIdElement = document.getElementById('jobIdDisplay');
        if (jobIdElement) {
            jobIdElement.textContent = currentJobId;
            console.log('Job ID displayed in UI:', currentJobId);
        } else {
            console.error('Job ID display element not found!');
        }

        // Update progress to show job created
        updateProgress(5, 'Job created, starting processing...');

        console.log('Starting job status polling for job:', currentJobId);
        // Start polling job status immediately
        setTimeout(() => {
            console.log('Initiating first poll...');
            pollJobStatus();
        }, 500);
        
    } catch (error) {
        console.error('=== Upload Error ===');
        console.error('Error details:', error);
        console.error('Error stack:', error.stack);
        showError('Upload failed: ' + error.message);
        showSection('uploadSection');
    }
}

// Poll job status
async function pollJobStatus() {
    if (!currentJobId) {
        console.error('No job ID for polling');
        return;
    }

    try {
        console.log(`Polling status for job: ${currentJobId}`);
        const response = await fetch(`/api/status/${currentJobId}`);

        if (!response.ok) {
            throw new Error(`HTTP ${response.status}: ${response.statusText}`);
        }

        let data;
        try {
            data = await response.json();
            console.log('Poll response:', data);
        } catch (jsonError) {
            console.error('JSON parsing error:', jsonError);
            console.error('Response text:', await response.text());
            showError('Invalid response from server');
            return;
        }

        // Update progress with received data
        updateProgressBar(data.progress || 0, data.message || 'Processing...');

        if (data.status === 'completed') {
            console.log('Job completed, result data:', data.result);
            currentResult = data.result;
            showResults();
        } else if (data.status === 'failed') {
            showError('Processing failed: ' + data.message);
            showSection('uploadSection');
        } else {
            // Continue polling
            setTimeout(pollJobStatus, 1000);
        }

    } catch (error) {
        console.error('Polling status failed:', error);
        setTimeout(pollJobStatus, 2000); // Extend polling interval on error
    }
}

// Update progress bar
function updateProgressBar(progress, message) {
    console.log(`Updating progress: ${progress}% - ${message}`);

    const progressFill = document.getElementById('progressFill');
    const progressText = document.getElementById('progressText');

    if (progressFill) {
        progressFill.style.width = progress + '%';
    }

    if (progressText) {
        progressText.textContent = message;
    }
}

// Show results
function showResults() {
    if (!currentResult) {
        console.error('No current result available');
        showError('No result data available');
        return;
    }
    
    console.log('Showing results:', currentResult);
    
    showSection('resultsSection');
    
    // Initialize video player
    initializeVideoPlayer();
    
    // Display video information
    if (currentResult.video_info) {
    displayVideoInfo(currentResult.video_info);
    } else {
        console.error('No video_info in currentResult:', currentResult);
        showError('Invalid video information received');
        return;
    }
    
    // FORCE: Use single container for clean UI
    console.log('FORCE: Using single timeline editor container');
    displaySingleTimelineEditor(currentResult);
}

// Display single unified timeline editor with integrated segment details
function displaySingleTimelineEditor(result) {
    console.log('Creating single timeline editor container');

    const container = document.getElementById('timelineEditorContainer');
    if (!container) {
        console.error('timelineEditorContainer not found');
        return;
    }

    // Clear container completely
    container.innerHTML = '';

    // Check if result and video_info exist
    if (!result || !result.video_info) {
        console.error('Invalid result data:', result);
        container.innerHTML = '<div class="error-message">Error: Invalid video data received</div>';
        return;
    }

    // Only show final segments if available
    if (result.segments && result.segments.length > 0) {
        const videoDuration = result.video_info.duration;

        // Create timeline section
        const timelineSection = document.createElement('div');
        timelineSection.className = 'timeline-editor';
        timelineSection.innerHTML = `
            <h3>Timeline Editor</h3>
            <div class="timeline-controls">
                <button class="btn btn-small" onclick="zoomIn()">Zoom In</button>
                <button class="btn btn-small" onclick="zoomOut()">Zoom Out</button>
                <button class="btn btn-small" onclick="resetZoom()">Reset</button>
                <span class="zoom-level">Zoom: <span id="zoomLevel">100%</span></span>
            </div>
            <div class="timeline-container" id="timelineContainer"></div>
        `;

        // Create segment details section
        const detailsSection = document.createElement('div');
        detailsSection.className = 'segments-details';
        detailsSection.innerHTML = `
            <h3>Segment Details</h3>
            <div class="segments-list" id="segmentsList"></div>
        `;

        // Add both sections to container
        container.appendChild(timelineSection);
        container.appendChild(detailsSection);

        // Create interactive timeline
        const timelineContainer = container.querySelector('#timelineContainer');
        const timeline = createInteractiveTimeline(result.segments, videoDuration, 'final');
        timelineContainer.appendChild(timeline);

        // Generate segment details HTML
        const segmentsList = container.querySelector('#segmentsList');
        console.log('Creating segment details for', result.segments.length, 'segments');
        segmentsList.innerHTML = createSegmentDetailsHTML(result.segments);
        console.log('Segment details HTML created successfully');

        // Set up click handlers for segments after DOM is updated
        setTimeout(() => {
            setupSegmentClickHandlers(result.segments);
        }, 100);
    } else {
        container.innerHTML = '<div class="error-message">No segments available</div>';
    }
}

// Display simple timeline editor with final results only
function displayTimelineEditor(result) {
    const container = document.getElementById('timelineContainer');
    container.innerHTML = '';

    // Check if result and video_info exist
    if (!result || !result.video_info) {
        console.error('Invalid result data:', result);
        container.innerHTML = '<div class="error-message">Error: Invalid video data received</div>';
        return;
    }

    // Only show final segments (Step 3) if available
    if (result.segments && result.segments.length > 0) {
        const videoDuration = result.video_info.duration;

        // Create simple timeline view
        const timelineView = document.createElement('div');
        timelineView.className = 'simple-timeline-view';

        // Create interactive timeline
        const timeline = createInteractiveTimeline(result.segments, videoDuration, 'final');
        timelineView.appendChild(timeline);

        // Create segment details section
        const detailsSection = document.createElement('div');
        detailsSection.className = 'segment-details-section';
        detailsSection.id = 'segmentDetailsContainer';

        // Initially show first segment details
        if (result.segments.length > 0) {
            console.log('Creating segment details for', result.segments.length, 'segments');
            detailsSection.innerHTML = createSegmentDetailsHTML(result.segments);
            console.log('Segment details HTML:', detailsSection.innerHTML);
        } else {
            console.log('No segments found in result');
        }

        container.appendChild(timelineView);
        container.appendChild(detailsSection);

        // Set up click handlers for segments after DOM is updated
        setTimeout(() => {
            setupSegmentClickHandlers(result.segments);
        }, 100);
    } else {
        container.innerHTML = '<div class="error-message">No segments available</div>';
    }
}

// Display unified results with all processing steps
function displayUnifiedResults(result) {
    // DISABLED: Use displayTimelineEditor instead
    console.log('displayUnifiedResults is disabled - using displayTimelineEditor');
    return;

    const container = document.getElementById('timelineContainer');
    container.innerHTML = '';
    
    // Check if result and video_info exist
    if (!result || !result.video_info) {
        console.error('Invalid result data:', result);
        container.innerHTML = '<div class="error-message">Error: Invalid video data received</div>';
        return;
    }
    
    const videoDuration = result.video_info.duration;
    
    // Step 1: Scene Transitions
    if (result.scene_transitions && result.scene_transitions.length > 0) {
        const step1Section = createProcessingStep(
            'Step 1: Scene Transition Detection',
            result.scene_transitions,
            videoDuration,
            'transition',
            {
                count: result.scene_transitions.length,
                method: 'Traditional CV',
                description: 'Raw scene transitions detected using computer vision'
            }
        );
        container.appendChild(step1Section);
    }
    
    // Step 2: Merged Segments (if available)
    if (result.merged_segments && result.merged_segments.length > 0) {
        const step2Section = createProcessingStep(
            'Step 2: Segment Merging',
            result.merged_segments,
            videoDuration,
            'merged',
            {
                count: result.merged_segments.length,
                method: 'Room Similarity',
                description: 'Adjacent segments merged based on room similarity',
                originalCount: result.scene_transitions ? result.scene_transitions.length : 0
            }
        );
        container.appendChild(step2Section);
    }
    
    // Step 3: Final Segments (Room Classification)
    if (result.segments && result.segments.length > 0) {
        const step3Section = createProcessingStep(
            'Step 3: Room Classification',
            result.segments,
            videoDuration,
            'classified',
            {
                count: result.segments.length,
                method: 'AI Classification',
                description: 'Final segments with room type classification',
                roomStats: result.processing_info?.room_stats
            }
        );
        container.appendChild(step3Section);
    }
}

// Create a processing step section with zoom and progress controls
function createProcessingStep(title, segments, videoDuration, type, info) {
    const section = document.createElement('div');
    section.className = 'processing-step-section';
    
    // Create header with controls
    const header = document.createElement('div');
    header.className = 'step-header';
    header.innerHTML = `
        <div class="step-title">
            <h3>${title}</h3>
            <div class="step-info">
                <span class="segment-count">${info.count} segments</span>
                <span class="step-method">${info.method}</span>
            </div>
        </div>
        <div class="step-controls">
            <div class="zoom-controls">
                <button class="zoom-btn" onclick="zoomOut('${type}')">-</button>
                <span class="zoom-level" id="zoom-${type}">100%</span>
                <button class="zoom-btn" onclick="zoomIn('${type}')">+</button>
            </div>
            <div class="progress-controls">
                <input type="range" class="progress-slider" id="progress-${type}" 
                       min="0" max="100" value="0" 
                       oninput="updateProgress('${type}', this.value)">
                <span class="progress-time" id="time-${type}">0.00s</span>
            </div>
        </div>
    `;
    section.appendChild(header);
    
    // Create description
    const description = document.createElement('div');
    description.className = 'step-description';
    description.innerHTML = `
        <p>${info.description}</p>
        ${info.originalCount ? `<p>Reduced from ${info.originalCount} to ${info.count} segments (${Math.round((1 - info.count / info.originalCount) * 100)}% reduction)</p>` : ''}
        ${info.roomStats ? `<p>Room types: ${Object.entries(info.roomStats.room_types).map(([room, count]) => `${room}(${count})`).join(', ')}</p>` : ''}
    `;
    section.appendChild(description);
    
    // Create timeline container
    const timelineContainer = document.createElement('div');
    timelineContainer.className = 'step-timeline-container';
    timelineContainer.id = `timeline-${type}`;
    
    // Create timeline
    const timeline = createInteractiveTimeline(segments, videoDuration, type);
    timelineContainer.appendChild(timeline);
    
    // Create progress bar
    const progressBar = createProgressBar(videoDuration, type);
    timelineContainer.appendChild(progressBar);
    
    section.appendChild(timelineContainer);
    
    // Create detailed list
    const detailsContainer = createDetailedList(segments, type);
    section.appendChild(detailsContainer);
    
    return section;
}

// Create interactive timeline with zoom functionality
function createInteractiveTimeline(segments, videoDuration, type) {
    const timelineDiv = document.createElement('div');
    timelineDiv.className = 'interactive-timeline';
    timelineDiv.id = `timeline-${type}`;
    timelineDiv.style.cssText = `
        position: relative;
        height: 80px;
        background: #f0f0f0;
        border: 1px solid #ddd;
        border-radius: 4px;
        margin: 10px 0;
        overflow: hidden;
        cursor: pointer;
    `;
    
    // Add segments
    segments.forEach((segment, index) => {
        const segmentDiv = document.createElement('div');
        const startPercent = (segment.start_time / videoDuration) * 100;
        const widthPercent = ((segment.end_time - segment.start_time) / videoDuration) * 100;
        
        let backgroundColor = '#4CAF50';
        if (type === 'merged') backgroundColor = '#2196F3';
        if (type === 'classified') backgroundColor = getRoomColor(segment.room_type);
        
        segmentDiv.className = 'timeline-segment';
        segmentDiv.style.cssText = `
            position: absolute;
            left: ${startPercent}%;
            width: ${widthPercent}%;
            height: 100%;
            background: ${backgroundColor};
            border: 1px solid #2E7D32;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-size: 12px;
            font-weight: bold;
            transition: all 0.2s;
        `;
        
        segmentDiv.innerHTML = `
            <div style="text-align: center;">
                <div>${segment.segment_id}</div>
                <div style="font-size: 10px;">${segment.duration.toFixed(1)}s</div>
            </div>
        `;
        
        segmentDiv.addEventListener('click', () => showSegmentDetails(segment, type));
        segmentDiv.addEventListener('mouseenter', () => {
            segmentDiv.style.transform = 'scaleY(1.1)';
            segmentDiv.style.zIndex = '10';
        });
        segmentDiv.addEventListener('mouseleave', () => {
            segmentDiv.style.transform = 'scaleY(1)';
            segmentDiv.style.zIndex = '1';
        });
        
        timelineDiv.appendChild(segmentDiv);
    });
    
    // Add click handler for timeline
    timelineDiv.addEventListener('click', (e) => {
        if (e.target === timelineDiv) {
            const rect = timelineDiv.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const percent = x / rect.width;
            const time = percent * videoDuration;
            updateProgress(type, (time / videoDuration) * 100);
        }
    });
    
    return timelineDiv;
}

// Create progress bar
function createProgressBar(videoDuration, type) {
    const progressContainer = document.createElement('div');
    progressContainer.className = 'progress-container';
    progressContainer.innerHTML = `
        <div class="progress-bar" id="progress-bar-${type}">
            <div class="progress-fill" id="progress-fill-${type}"></div>
            <div class="progress-handle" id="progress-handle-${type}"></div>
        </div>
        <div class="time-labels">
            <span class="start-time">0.00s</span>
            <span class="end-time">${videoDuration.toFixed(2)}s</span>
        </div>
    `;
    return progressContainer;
}

// Create detailed list
function createDetailedList(segments, type) {
    const detailsContainer = document.createElement('div');
    detailsContainer.className = 'step-details';
    detailsContainer.innerHTML = `
        <h4>Segment Details:</h4>
        <div class="details-list" id="details-${type}">
            ${segments.map(segment => createSegmentCard(segment, type)).join('')}
        </div>
    `;
    return detailsContainer;
}

// Create segment card
function createSegmentCard(segment, type) {
    let extraInfo = '';
    if (type === 'merged' && segment.merge_reason) {
        extraInfo = `<div class="extra-info">Merge: ${segment.merge_reason}</div>`;
    }
    if (type === 'classified' && segment.room_type) {
        extraInfo = `<div class="extra-info">Room: ${segment.room_type}</div>`;
    }
    
    return `
        <div class="segment-card" onclick="showSegmentDetails(${JSON.stringify(segment)}, '${type}')">
            <div class="card-content">
                <div class="segment-info">
                    <strong>Segment ${segment.segment_id}</strong>
                    <div class="time-range">
                        ${segment.start_time.toFixed(2)}s - ${segment.end_time.toFixed(2)}s 
                        (${segment.duration.toFixed(2)}s)
                    </div>
                    ${extraInfo}
                </div>
                <div class="segment-meta">
                    <div>Type: ${segment.type || 'N/A'}</div>
                    <div>Method: ${segment.detection_method || 'N/A'}</div>
                    <div>Confidence: ${(segment.confidence * 100).toFixed(1)}%</div>
                </div>
            </div>
        </div>
    `;
}

// Zoom functions
function zoomIn(type) {
    const timeline = document.getElementById(`timeline-${type}`);
    const currentZoom = parseFloat(timeline.dataset.zoom || 1);
    const newZoom = Math.min(currentZoom * 1.2, 5);
    timeline.dataset.zoom = newZoom;
    timeline.style.transform = `scaleX(${newZoom})`;
    document.getElementById(`zoom-${type}`).textContent = Math.round(newZoom * 100) + '%';
}

function zoomOut(type) {
    const timeline = document.getElementById(`timeline-${type}`);
    const currentZoom = parseFloat(timeline.dataset.zoom || 1);
    const newZoom = Math.max(currentZoom / 1.2, 0.1);
    timeline.dataset.zoom = newZoom;
    timeline.style.transform = `scaleX(${newZoom})`;
    document.getElementById(`zoom-${type}`).textContent = Math.round(newZoom * 100) + '%';
}

// Progress functions
function updateProgress(type, value) {
    if (!currentResult || !currentResult.video_info) {
        console.error('Cannot update progress: no video info available');
        return;
    }
    
    const videoDuration = currentResult.video_info.duration;
    const time = (value / 100) * videoDuration;
    
    // Update progress bar
    const progressFill = document.getElementById(`progress-fill-${type}`);
    const progressHandle = document.getElementById(`progress-handle-${type}`);
    const timeDisplay = document.getElementById(`time-${type}`);
    
    if (progressFill) {
        progressFill.style.width = value + '%';
    }
    if (progressHandle) {
        progressHandle.style.left = value + '%';
    }
    if (timeDisplay) {
        timeDisplay.textContent = time.toFixed(2) + 's';
    }
    
    // Update video player if available
    if (window.videoPlayer) {
        window.videoPlayer.currentTime = time;
    }
}

// Display debug results based on step
function displayDebugResults(result) {
    const container = document.getElementById('timelineContainer');
    container.innerHTML = '';
    
    const debugStep = result.processing_info.debug_step;
    const stepName = result.processing_info.step_name;
    
    // Create debug header
    const debugHeader = document.createElement('div');
    debugHeader.className = 'debug-header';
    debugHeader.innerHTML = `
        <h3>🔍 Debug Mode - ${stepName}</h3>
        <p>Step ${debugStep} of 3: ${stepName}</p>
        <div class="step-selector">
            <button onclick="reprocessWithStep(1)" class="step-btn ${debugStep === 1 ? 'active' : ''}">Step 1: Raw Transitions</button>
            <button onclick="reprocessWithStep(2)" class="step-btn ${debugStep === 2 ? 'active' : ''}">Step 2: Merge Segments</button>
            <button onclick="reprocessWithStep(3)" class="step-btn ${debugStep === 3 ? 'active' : ''}">Step 3: Room Classification</button>
        </div>
    `;
    container.appendChild(debugHeader);
    
    // Display based on step
    switch(debugStep) {
        case 1:
            displayStep1Results(result);
            break;
        case 2:
            displayStep2Results(result);
            break;
        case 3:
            displayStep3Results(result);
            break;
        default:
            displaySceneTransitions(result.scene_transitions, result.video_info.duration);
    }
}

// Display Step 1: Raw scene transitions
function displayStep1Results(result) {
    const container = document.getElementById('timelineContainer');
    const sceneTransitions = result.scene_transitions;
    const totalDuration = result.video_info.duration;
    
    // Create timeline for raw transitions
    const timeline = createTimeline('Raw Scene Transitions', sceneTransitions, totalDuration, 'transition');
    container.appendChild(timeline);
    
    // Create detailed list
    const detailsContainer = createDetailsList('Raw Transitions', sceneTransitions, 'transition');
    container.appendChild(detailsContainer);
}

// Display Step 2: Merged segments
function displayStep2Results(result) {
    const container = document.getElementById('timelineContainer');
    const mergedSegments = result.segments;
    const originalTransitions = result.scene_transitions;
    const totalDuration = result.video_info.duration;
    const mergeStats = result.processing_info.merge_stats;
    
    // Show merge statistics
    const statsDiv = document.createElement('div');
    statsDiv.className = 'merge-stats';
    statsDiv.innerHTML = `
        <h4>Merge Statistics:</h4>
        <p>Original segments: ${mergeStats.original_count} → Merged segments: ${mergeStats.merged_count}</p>
        <p>Reduction: ${mergeStats.reduction_percent}%</p>
    `;
    container.appendChild(statsDiv);
    
    // Create comparison view
    const comparisonDiv = document.createElement('div');
    comparisonDiv.className = 'comparison-view';
    comparisonDiv.innerHTML = `
        <div class="comparison-section">
            <h4>Original Transitions (${originalTransitions.length})</h4>
            <div class="mini-timeline" id="originalTimeline"></div>
        </div>
        <div class="comparison-section">
            <h4>Merged Segments (${mergedSegments.length})</h4>
            <div class="mini-timeline" id="mergedTimeline"></div>
        </div>
    `;
    container.appendChild(comparisonDiv);
    
    // Create mini timelines
    createMiniTimeline('originalTimeline', originalTransitions, totalDuration, 'transition');
    createMiniTimeline('mergedTimeline', mergedSegments, totalDuration, 'merged');
    
    // Create detailed list for merged segments
    const detailsContainer = createDetailsList('Merged Segments', mergedSegments, 'merged');
    container.appendChild(detailsContainer);
}

// Display Step 3: Room classification
function displayStep3Results(result) {
    const container = document.getElementById('timelineContainer');
    const classifiedSegments = result.segments;
    const totalDuration = result.video_info.duration;
    const roomStats = result.processing_info.room_stats;
    
    // Show room statistics
    const statsDiv = document.createElement('div');
    statsDiv.className = 'room-stats';
    statsDiv.innerHTML = `
        <h4>Room Classification Statistics:</h4>
        <p>Total segments: ${roomStats.total_segments}</p>
        <p>Unique room types: ${roomStats.unique_rooms}</p>
        <div class="room-breakdown">
            ${Object.entries(roomStats.room_types).map(([room, count]) => 
                `<span class="room-tag">${room}: ${count}</span>`
            ).join('')}
        </div>
    `;
    container.appendChild(statsDiv);
    
    // Create timeline for classified segments
    const timeline = createTimeline('Room Classification', classifiedSegments, totalDuration, 'classified');
    container.appendChild(timeline);
    
    // Create detailed list
    const detailsContainer = createDetailsList('Classified Segments', classifiedSegments, 'classified');
    container.appendChild(detailsContainer);
}

// Helper function to create timeline
function createTimeline(title, segments, totalDuration, type) {
    const timelineDiv = document.createElement('div');
    timelineDiv.className = 'debug-timeline';
    timelineDiv.innerHTML = `<h4>${title}</h4>`;
    
    const timeline = document.createElement('div');
    timeline.className = 'timeline';
    timeline.style.cssText = `
        position: relative;
        height: 60px;
        background: #f0f0f0;
        border: 1px solid #ddd;
        border-radius: 4px;
        margin: 10px 0;
        overflow: hidden;
    `;
    
    segments.forEach((segment, index) => {
        const segmentDiv = document.createElement('div');
        const startPercent = (segment.start_time / totalDuration) * 100;
        const widthPercent = ((segment.end_time - segment.start_time) / totalDuration) * 100;
        
        let backgroundColor = '#4CAF50';
        if (type === 'merged') backgroundColor = '#2196F3';
        if (type === 'classified') backgroundColor = getRoomColor(segment.room_type);
        
        segmentDiv.style.cssText = `
            position: absolute;
            left: ${startPercent}%;
            width: ${widthPercent}%;
            height: 100%;
            background: ${backgroundColor};
            border: 1px solid #2E7D32;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-size: 12px;
            font-weight: bold;
            transition: all 0.2s;
        `;
        
        segmentDiv.innerHTML = `
            <div style="text-align: center;">
                <div>${segment.segment_id}</div>
                <div style="font-size: 10px;">${segment.duration.toFixed(1)}s</div>
            </div>
        `;
        
        segmentDiv.addEventListener('click', () => showSegmentDetails(segment, type));
        timeline.appendChild(segmentDiv);
    });
    
    timelineDiv.appendChild(timeline);
    return timelineDiv;
}

// Helper function to create mini timeline
function createMiniTimeline(containerId, segments, totalDuration, type) {
    const container = document.getElementById(containerId);
    const timeline = document.createElement('div');
    timeline.style.cssText = `
        position: relative;
        height: 30px;
        background: #f0f0f0;
        border: 1px solid #ddd;
        border-radius: 2px;
        overflow: hidden;
    `;
    
    segments.forEach((segment) => {
        const segmentDiv = document.createElement('div');
        const startPercent = (segment.start_time / totalDuration) * 100;
        const widthPercent = ((segment.end_time - segment.start_time) / totalDuration) * 100;
        
        let backgroundColor = '#4CAF50';
        if (type === 'merged') backgroundColor = '#2196F3';
        if (type === 'classified') backgroundColor = getRoomColor(segment.room_type);
        
        segmentDiv.style.cssText = `
            position: absolute;
            left: ${startPercent}%;
            width: ${widthPercent}%;
            height: 100%;
            background: ${backgroundColor};
            border-right: 1px solid #fff;
        `;
        
        timeline.appendChild(segmentDiv);
    });
    
    container.appendChild(timeline);
}

// Helper function to create details list
function createDetailsList(title, segments, type) {
    const detailsContainer = document.createElement('div');
    detailsContainer.className = 'debug-details';
    detailsContainer.innerHTML = `<h4>${title} Details:</h4>`;
    
    const list = document.createElement('div');
    list.className = 'segment-list';
    
    segments.forEach((segment, index) => {
        const segmentCard = document.createElement('div');
        segmentCard.className = 'segment-card';
        segmentCard.style.cssText = `
            background: white;
            border: 1px solid #ddd;
            border-radius: 4px;
            padding: 10px;
            margin: 5px 0;
            cursor: pointer;
            transition: all 0.2s;
        `;
        
        let extraInfo = '';
        if (type === 'merged' && segment.merge_reason) {
            extraInfo = `<div style="font-size: 11px; color: #888;">Merge reason: ${segment.merge_reason}</div>`;
        }
        if (type === 'classified' && segment.room_type) {
            extraInfo = `<div style="font-size: 11px; color: #888;">Room: ${segment.room_type}</div>`;
        }
        
        segmentCard.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong>Segment ${segment.segment_id}</strong>
                    <div style="font-size: 12px; color: #666;">
                        ${segment.start_time.toFixed(2)}s - ${segment.end_time.toFixed(2)}s 
                        (Duration: ${segment.duration.toFixed(2)}s)
                    </div>
                    ${extraInfo}
                </div>
                <div style="text-align: right; font-size: 12px; color: #666;">
                    <div>Type: ${segment.type || 'N/A'}</div>
                    <div>Method: ${segment.detection_method || 'N/A'}</div>
                    <div>Confidence: ${(segment.confidence * 100).toFixed(1)}%</div>
                </div>
            </div>
        `;
        
        segmentCard.addEventListener('click', () => showSegmentDetails(segment, type));
        list.appendChild(segmentCard);
    });
    
    detailsContainer.appendChild(list);
    return detailsContainer;
}

// Helper function to get room color
function getRoomColor(roomType) {
    const colors = {
        'kitchen': '#fd7e14',
        'living_room': '#28a745',
        'bedroom': '#6f42c1',
        'bathroom': '#17a2b8',
        'dining_room': '#ffc107',
        'study_room': '#6c757d',
        'balcony': '#20c997',
        'corridor': '#e83e8c',
        'hallway': '#795548',
        'other': '#6f42c1',
        'unknown': '#9E9E9E'
    };
    return colors[roomType] || colors['unknown'];
}

// Show segment details
function showSegmentDetails(segment, type) {
    let details = `Segment ${segment.segment_id}:\n\n`;
    details += `Time Range: ${segment.start_time.toFixed(2)}s - ${segment.end_time.toFixed(2)}s\n`;
    details += `Duration: ${segment.duration.toFixed(2)}s\n`;
    details += `Type: ${segment.type || 'N/A'}\n`;
    details += `Detection Method: ${segment.detection_method || 'N/A'}\n`;
    details += `Confidence: ${(segment.confidence * 100).toFixed(1)}%\n`;
    
    if (type === 'merged' && segment.merge_reason) {
        details += `Merge Reason: ${segment.merge_reason}\n`;
    }
    if (type === 'classified' && segment.room_type) {
        details += `Room Type: ${segment.room_type}\n`;
    }
    
    alert(details);
}

// Reprocess with specific step
function reprocessWithStep(step) {
    if (currentJobId) {
        // Show confirmation
        if (confirm(`Reprocess video with Step ${step}? This will start a new processing job.`)) {
            // This would need to be implemented to call the API with debug_step parameter
            console.log(`Would reprocess with step ${step}`);
            // For now, just show an alert
            alert(`Step ${step} reprocessing not yet implemented. Please upload the video again with the desired step.`);
        }
    }
}

// Display scene transitions info in normal mode
function displaySceneTransitionsInfo(sceneTransitions, totalDuration) {
    const container = document.getElementById('timelineContainer');
    
    // Create scene transitions section
    const sceneSection = document.createElement('div');
    sceneSection.className = 'scene-transitions-section';
    sceneSection.innerHTML = `
        <div class="section-header">
            <h3>🎬 Scene Transitions Detected</h3>
            <p>Total segments: <strong>${sceneTransitions.length}</strong> | Video duration: <strong>${totalDuration.toFixed(2)}s</strong></p>
        </div>
    `;
    
    // Create timeline for scene transitions
    const timeline = createTimeline('Scene Transitions', sceneTransitions, totalDuration, 'transition');
    sceneSection.appendChild(timeline);
    
    // Create summary table
    const summaryTable = document.createElement('div');
    summaryTable.className = 'scene-summary';
    summaryTable.innerHTML = `
        <h4>Segment Summary:</h4>
        <div class="summary-table">
            <div class="summary-header">
                <span>Segment</span>
                <span>Start Time</span>
                <span>End Time</span>
                <span>Duration</span>
                <span>Confidence</span>
            </div>
            ${sceneTransitions.map((segment, index) => `
                <div class="summary-row" onclick="showSegmentDetails(${JSON.stringify(segment)}, 'transition')">
                    <span>${segment.segment_id}</span>
                    <span>${segment.start_time.toFixed(2)}s</span>
                    <span>${segment.end_time.toFixed(2)}s</span>
                    <span>${segment.duration.toFixed(2)}s</span>
                    <span>${(segment.confidence * 100).toFixed(1)}%</span>
                </div>
            `).join('')}
        </div>
    `;
    sceneSection.appendChild(summaryTable);
    
    // Insert after the main timeline
    container.appendChild(sceneSection);
}

// Display scene transitions for debugging (legacy function)
function displaySceneTransitions(sceneTransitions, totalDuration) {
    const container = document.getElementById('timelineContainer');
    container.innerHTML = '';
    
    // Create debug info header
    const debugHeader = document.createElement('div');
    debugHeader.className = 'debug-header';
    debugHeader.innerHTML = `
        <h3>🔍 Scene Transition Detection (Debug Mode)</h3>
        <p>Total segments detected: <strong>${sceneTransitions.length}</strong></p>
        <p>Video duration: <strong>${totalDuration.toFixed(2)}s</strong></p>
    `;
    container.appendChild(debugHeader);
    
    // Create timeline for scene transitions
    const timeline = document.createElement('div');
    timeline.className = 'scene-timeline';
    timeline.style.cssText = `
        position: relative;
        height: 60px;
        background: #f0f0f0;
        border: 1px solid #ddd;
        border-radius: 4px;
        margin: 10px 0;
        overflow: hidden;
    `;
    
    // Add segments to timeline
    sceneTransitions.forEach((segment, index) => {
        const segmentDiv = document.createElement('div');
        const startPercent = (segment.start_time / totalDuration) * 100;
        const widthPercent = ((segment.end_time - segment.start_time) / totalDuration) * 100;
        
        segmentDiv.className = 'scene-segment';
        segmentDiv.style.cssText = `
            position: absolute;
            left: ${startPercent}%;
            width: ${widthPercent}%;
            height: 100%;
            background: linear-gradient(45deg, #4CAF50, #45a049);
            border: 1px solid #2E7D32;
            cursor: pointer;
            display: flex;
            align-items: center;
            justify-content: center;
            color: white;
            font-size: 12px;
            font-weight: bold;
            transition: all 0.2s;
        `;
        
        segmentDiv.innerHTML = `
            <div style="text-align: center;">
                <div>Segment ${segment.segment_id}</div>
                <div style="font-size: 10px;">${segment.duration.toFixed(1)}s</div>
            </div>
        `;
        
        // Add hover effect
        segmentDiv.addEventListener('mouseenter', () => {
            segmentDiv.style.transform = 'scaleY(1.1)';
            segmentDiv.style.zIndex = '10';
        });
        
        segmentDiv.addEventListener('mouseleave', () => {
            segmentDiv.style.transform = 'scaleY(1)';
            segmentDiv.style.zIndex = '1';
        });
        
        // Add click handler to show details
        segmentDiv.addEventListener('click', () => {
            showSceneSegmentDetails(segment, index);
        });
        
        timeline.appendChild(segmentDiv);
    });
    
    container.appendChild(timeline);
    
    // Create detailed list
    const detailsContainer = document.createElement('div');
    detailsContainer.className = 'scene-details';
    detailsContainer.innerHTML = `
        <h4>Scene Transition Details:</h4>
        <div class="scene-list"></div>
    `;
    
    const sceneList = detailsContainer.querySelector('.scene-list');
    sceneTransitions.forEach((segment, index) => {
        const segmentCard = document.createElement('div');
        segmentCard.className = 'scene-card';
        segmentCard.style.cssText = `
            background: white;
            border: 1px solid #ddd;
            border-radius: 4px;
            padding: 10px;
            margin: 5px 0;
            cursor: pointer;
            transition: all 0.2s;
        `;
        
        segmentCard.innerHTML = `
            <div style="display: flex; justify-content: space-between; align-items: center;">
                <div>
                    <strong>Segment ${segment.segment_id}</strong>
                    <div style="font-size: 12px; color: #666;">
                        ${segment.start_time.toFixed(2)}s - ${segment.end_time.toFixed(2)}s 
                        (Duration: ${segment.duration.toFixed(2)}s)
                    </div>
                </div>
                <div style="text-align: right; font-size: 12px; color: #666;">
                    <div>Type: ${segment.type}</div>
                    <div>Method: ${segment.detection_method}</div>
                    <div>Confidence: ${(segment.confidence * 100).toFixed(1)}%</div>
                </div>
            </div>
        `;
        
        segmentCard.addEventListener('click', () => {
            showSceneSegmentDetails(segment, index);
        });
        
        segmentCard.addEventListener('mouseenter', () => {
            segmentCard.style.background = '#f5f5f5';
        });
        
        segmentCard.addEventListener('mouseleave', () => {
            segmentCard.style.background = 'white';
        });
        
        sceneList.appendChild(segmentCard);
    });
    
    container.appendChild(detailsContainer);
}

// Show detailed information for a scene segment
function showSceneSegmentDetails(segment, index) {
    const details = `
        Scene Segment ${segment.segment_id}:
        
        Time Range: ${segment.start_time.toFixed(2)}s - ${segment.end_time.toFixed(2)}s
        Duration: ${segment.duration.toFixed(2)}s
        Type: ${segment.type}
        Detection Method: ${segment.detection_method}
        Confidence: ${(segment.confidence * 100).toFixed(1)}%
        
        Index: ${index}
    `;
    
    alert(details);
}

// Display video information
function displayVideoInfo(videoInfo) {
    if (!videoInfo) {
        console.error('displayVideoInfo called with null videoInfo');
        return;
    }
    
    const grid = document.getElementById('videoInfoGrid');
    if (!grid) {
        console.error('videoInfoGrid element not found');
        return;
    }
    
    const formatFileSize = (bytes) => {
        const mb = bytes / (1024 * 1024);
        return mb.toFixed(2) + ' MB';
    };
    
    const formatDuration = (seconds) => {
        const minutes = Math.floor(seconds / 60);
        const remainingSeconds = Math.floor(seconds % 60);
        return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
    };
    
    const infoItems = [
        { label: 'Filename', value: videoInfo.filename },
        { label: 'Duration', value: formatDuration(videoInfo.duration) },
        { label: 'Frame Rate', value: videoInfo.fps.toFixed(2) + ' FPS' },
        { label: 'Resolution', value: `${videoInfo.width} × ${videoInfo.height}` },
        { label: 'File Size', value: formatFileSize(videoInfo.size_bytes) },
        { label: 'Total Frames', value: videoInfo.frame_count.toLocaleString() }
    ];
    
    grid.innerHTML = infoItems.map(item => `
        <div class="info-item">
            <span class="info-label">${item.label}:</span>
            <span class="info-value">${item.value}</span>
        </div>
    `).join('');
}

// Render timeline
function renderTimeline(segments, totalDuration) {
    const container = document.getElementById('timelineContainer');
    
    const timeline = document.createElement('div');
    timeline.className = 'timeline';
    timeline.style.width = (totalDuration * timelineZoom * 20) + 'px'; // 20px per second
    
    // Add time ruler
    const ruler = document.createElement('div');
    ruler.className = 'timeline-ruler';
    timeline.appendChild(ruler);
    
    // Add time scale
    const step = Math.max(1, Math.floor(totalDuration / 20)); // Maximum 20 scale marks
    for (let i = 0; i <= totalDuration; i += step) {
        const marker = document.createElement('div');
        marker.className = 'time-marker';
        marker.style.left = (i * timelineZoom * 20) + 'px';
        marker.textContent = formatTime(i);
        ruler.appendChild(marker);
    }
    
    // Add segments
    segments.forEach((segment, index) => {
        const segmentDiv = document.createElement('div');
        segmentDiv.className = `segment ${segment.room_type}`;
        segmentDiv.dataset.segmentId = segment.segment_id;
        
        const startPos = segment.start_time * timelineZoom * 20;
        const width = (segment.end_time - segment.start_time) * timelineZoom * 20;
        
        segmentDiv.style.left = startPos + 'px';
        segmentDiv.style.width = width + 'px';
        segmentDiv.textContent = segment.room_label;
        
        // Add drag handles
        const leftHandle = document.createElement('div');
        leftHandle.className = 'segment-resize-handle left';
        segmentDiv.appendChild(leftHandle);
        
        const rightHandle = document.createElement('div');
        rightHandle.className = 'segment-resize-handle right';
        segmentDiv.appendChild(rightHandle);
        
        // Click to select segment
        segmentDiv.addEventListener('click', (e) => {
            e.stopPropagation();
            selectSegment(segment.segment_id);
        });
        
        // Double click to edit segment
        segmentDiv.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            openEditModal(segment);
        });
        
        timeline.appendChild(segmentDiv);
    });
    
    container.innerHTML = '';
    container.appendChild(timeline);
    
    // Click timeline to deselect
    timeline.addEventListener('click', () => {
        selectSegment(null);
    });
}

// Display segments list
function displaySegmentsList(segments, thumbnails) {
    const container = document.getElementById('segmentsList');
    
    container.innerHTML = segments.map(segment => {
        const thumbnail = thumbnails.find(t => t.segment_id === segment.segment_id);
        const confidence = Math.round(segment.classification_confidence * 100) || Math.round(segment.confidence * 100);
        
        return `
            <div class="segment-card" data-segment-id="${segment.segment_id}">
                <div class="segment-header">
                    <div class="segment-title">
                        <span class="room-type-badge ${segment.room_type}">${segment.room_label}</span>
                        Segment ${segment.segment_id + 1}
                    </div>
                    <div class="segment-actions">
                        <button class="action-btn edit" onclick="openEditModal(getSegmentById(${segment.segment_id}))">Edit</button>
                        <button class="action-btn delete" onclick="confirmDeleteSegment(${segment.segment_id})">Delete</button>
                    </div>
                </div>
                
                ${thumbnail ? `<img class="segment-thumbnail" src="${thumbnail.url}" alt="Thumbnail">` : ''}
                
                <div class="segment-info">
                    <div><strong>Start Time:</strong> ${formatTime(segment.start_time)}</div>
                    <div><strong>End Time:</strong> ${formatTime(segment.end_time)}</div>
                    <div><strong>Duration:</strong> ${formatTime(segment.end_time - segment.start_time)}</div>
                    <div><strong>Confidence:</strong> ${confidence}%</div>
                </div>
                
                <div class="confidence-bar">
                    <div class="confidence-fill" style="width: ${confidence}%"></div>
                </div>
                
                ${segment.evidence && segment.evidence.length > 0 ? `
                    <div style="margin-top: 10px;">
                        <strong style="font-size: 11px; color: #555;">Evidence:</strong>
                        <div style="font-size: 11px; color: #666; margin-top: 2px;">
                            ${segment.evidence.join(', ')}
                        </div>
                    </div>
                ` : ''}
                ${segment.notes ? `
                    <div style="margin-top: 8px;">
                        <strong style="font-size: 11px; color: #555;">Notes:</strong>
                        <div style="font-size: 11px; color: #666; margin-top: 2px;">
                            ${segment.notes}
                        </div>
                    </div>
                ` : ''}
                ${segment.reasoning ? `<p style="font-size: 12px; color: #666; margin-top: 10px;">${segment.reasoning}</p>` : ''}
            </div>
        `;
    }).join('');
}

// Utility functions
function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
}

function showSection(sectionId) {
    const sections = ['uploadSection', 'processingSection', 'resultsSection'];
    sections.forEach(id => {
        const element = document.getElementById(id);
        if (element) {
            element.style.display = id === sectionId ? 'block' : 'none';
        }
    });
}

function showError(message) {
    console.error('Error:', message);
    // Create a better error display
    const errorDiv = document.createElement('div');
    errorDiv.className = 'error-message';
    errorDiv.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background: #ff4444;
        color: white;
        padding: 15px;
        border-radius: 5px;
        z-index: 1000;
        max-width: 300px;
        box-shadow: 0 4px 6px rgba(0,0,0,0.1);
    `;
    errorDiv.innerHTML = `
        <strong>Upload Error:</strong><br>
        ${message}
        <button onclick="this.parentElement.remove()" style="
            background: none;
            border: none;
            color: white;
            float: right;
            font-size: 18px;
            cursor: pointer;
            margin-left: 10px;
        ">&times;</button>
    `;
    document.body.appendChild(errorDiv);
    
    // Auto remove after 5 seconds
    setTimeout(() => {
        if (errorDiv.parentElement) {
            errorDiv.remove();
        }
    }, 5000);
}

// Segment selection
function selectSegment(segmentId) {
    // Clear previous selection
    document.querySelectorAll('.segment.selected').forEach(el => {
        el.classList.remove('selected');
    });
    
    document.querySelectorAll('.segment-card.selected').forEach(el => {
        el.classList.remove('selected');
    });
    
    selectedSegmentId = segmentId;
    
    if (segmentId !== null) {
        // Select segment on timeline
        const timelineSegment = document.querySelector(`[data-segment-id="${segmentId}"]`);
        if (timelineSegment) {
            timelineSegment.classList.add('selected');
        }
        
        // Select segment card
        const segmentCard = document.querySelector(`.segment-card[data-segment-id="${segmentId}"]`);
        if (segmentCard) {
            segmentCard.classList.add('selected');
            segmentCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    }
}

function getSegmentById(segmentId) {
    return currentResult.segments.find(s => s.segment_id === segmentId);
}

// Timeline zoom
function zoomIn() {
    timelineZoom = Math.min(timelineZoom * 1.5, 5.0);
    updateZoom();
}

function zoomOut() {
    timelineZoom = Math.max(timelineZoom / 1.5, 0.2);
    updateZoom();
}

function resetZoom() {
    timelineZoom = 1.0;
    updateZoom();
}

function updateZoom() {
    document.getElementById('zoomLevel').textContent = Math.round(timelineZoom * 100) + '%';
    if (currentResult) {
        renderTimeline(currentResult.segments, currentResult.video_info.duration);
    }
}

// Modal operations
function openEditModal(segment) {
    if (!segment) return;
    
    document.getElementById('editRoomType').value = segment.room_type;
    document.getElementById('editStartTime').value = segment.start_time.toFixed(1);
    document.getElementById('editEndTime').value = segment.end_time.toFixed(1);
    
    const modal = document.getElementById('editModal');
    modal.style.display = 'flex';
    modal.dataset.editingSegmentId = segment.segment_id;
}

function closeEditModal() {
    document.getElementById('editModal').style.display = 'none';
}

function saveSegmentEdit() {
    const modal = document.getElementById('editModal');
    const segmentId = parseInt(modal.dataset.editingSegmentId);
    
    const roomType = document.getElementById('editRoomType').value;
    const startTime = parseFloat(document.getElementById('editStartTime').value);
    const endTime = parseFloat(document.getElementById('editEndTime').value);
    
    if (startTime >= endTime) {
        alert('Start time must be less than end time');
        return;
    }
    
    // Update segment data
    const segment = getSegmentById(segmentId);
    if (segment) {
        segment.room_type = roomType;
        segment.room_label = roomLabels[roomType];
        segment.start_time = startTime;
        segment.end_time = endTime;
        
        // Re-render
        renderTimeline(currentResult.segments, currentResult.video_info.duration);
        displaySegmentsList(currentResult.segments, currentResult.thumbnails);
        
        // Save to server
        saveResultToServer();
    }
    
    closeEditModal();
}

function deleteSegment() {
    const modal = document.getElementById('editModal');
    const segmentId = parseInt(modal.dataset.editingSegmentId);
    
    if (confirm('Are you sure you want to delete this segment?')) {
        // Delete segment
        currentResult.segments = currentResult.segments.filter(s => s.segment_id !== segmentId);
        
        // Re-number
        currentResult.segments.forEach((segment, index) => {
            segment.segment_id = index;
        });
        
        // Re-render
        renderTimeline(currentResult.segments, currentResult.video_info.duration);
        displaySegmentsList(currentResult.segments, currentResult.thumbnails);
        
        // Save to server
        saveResultToServer();
        
        closeEditModal();
    }
}

function confirmDeleteSegment(segmentId) {
    if (confirm('Are you sure you want to delete this segment?')) {
        // Delete segment
        currentResult.segments = currentResult.segments.filter(s => s.segment_id !== segmentId);
        
        // Re-number
        currentResult.segments.forEach((segment, index) => {
            segment.segment_id = index;
        });
        
        // Re-render
        renderTimeline(currentResult.segments, currentResult.video_info.duration);
        displaySegmentsList(currentResult.segments, currentResult.thumbnails);
        
        // Save to server
        saveResultToServer();
    }
}

// Save results to server
async function saveResultToServer() {
    if (!currentJobId || !currentResult) return;
    
    try {
        const response = await fetch(`/api/result/${currentJobId}`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify(currentResult)
        });
        
        if (!response.ok) {
            throw new Error('Save failed');
        }
        
        console.log('Results saved to server');
        
    } catch (error) {
        console.error('Save failed:', error);
        showError('Save failed: ' + error.message);
    }
}

// Export results
function exportResults() {
    if (!currentResult) return;
    
    const dataStr = JSON.stringify(currentResult, null, 2);
    const dataBlob = new Blob([dataStr], {type: 'application/json'});
    
    const link = document.createElement('a');
    link.href = URL.createObjectURL(dataBlob);
    link.download = `video_segments_${currentJobId}.json`;
    link.click();
}

// Reset application
function resetApp() {
    currentJobId = null;
    currentResult = null;
    selectedSegmentId = null;
    timelineZoom = 1.0;
    
    document.getElementById('videoInput').value = '';
    showSection('uploadSection');
}

// Video Player Functions
function initializeVideoPlayer() {
    videoPlayer = document.getElementById('videoPlayer');
    if (!videoPlayer) return;
    
    // Set video source
    const videoSource = document.getElementById('videoSource');
    if (currentResult && currentJobId) {
        videoSource.src = `/api/file/${currentJobId}/${currentResult.video_info.filename}`;
        videoPlayer.load();
    }
    
    // Add event listeners
    videoPlayer.addEventListener('timeupdate', updateVideoTime);
    videoPlayer.addEventListener('loadedmetadata', () => {
        updateVideoTime();
    });
    
    // Sync timeline with video
    videoPlayer.addEventListener('timeupdate', () => {
        updateTimelinePosition();
    });
}

function updateVideoTime() {
    if (!videoPlayer) return;
    
    const current = formatTime(videoPlayer.currentTime);
    const duration = formatTime(videoPlayer.duration || 0);
    document.getElementById('videoTime').textContent = `${current} / ${duration}`;
}

function updateTimelinePosition() {
    if (!videoPlayer || !currentResult) return;
    
    const currentTime = videoPlayer.currentTime;
    const timeline = document.querySelector('.timeline');
    if (!timeline) return;
    
    // Update timeline position indicator
    let indicator = document.getElementById('timelineIndicator');
    if (!indicator) {
        indicator = document.createElement('div');
        indicator.id = 'timelineIndicator';
        indicator.style.cssText = `
            position: absolute;
            top: 0;
            width: 4px;
            height: 100%;
            background: linear-gradient(to bottom, #ff0000 0%, #cc0000 100%);
            z-index: 10;
            cursor: ew-resize;
            border-radius: 2px;
            box-shadow: 0 0 8px rgba(255,0,0,0.6);
            transition: all 0.1s ease;
        `;
        
        // Add a larger invisible drag area
        const dragArea = document.createElement('div');
        dragArea.className = 'timeline-indicator-drag-area';
        dragArea.style.left = '-8px';
        
        // Add hover effect
        dragArea.addEventListener('mouseenter', () => {
            indicator.style.width = '6px';
            indicator.style.boxShadow = '0 0 12px rgba(255,0,0,0.8)';
        });
        
        dragArea.addEventListener('mouseleave', () => {
            indicator.style.width = '4px';
            indicator.style.boxShadow = '0 0 8px rgba(255,0,0,0.6)';
        });
        
        // Add drag functionality
        addIndicatorDragListeners(dragArea, timeline);
        
        timeline.appendChild(indicator);
        timeline.appendChild(dragArea);
    }
    
    const position = currentTime * timelineZoom * 20;
    indicator.style.left = position + 'px';
    
    // Update drag area position
    const dragArea = timeline.querySelector('#timelineIndicator').nextElementSibling;
    if (dragArea) {
        dragArea.style.left = (position - 8) + 'px';
    }
}

function playPause() {
    if (!videoPlayer) return;
    
    if (videoPlayer.paused) {
        videoPlayer.play();
    } else {
        videoPlayer.pause();
    }
}

function seekToStart() {
    if (!videoPlayer) return;
    videoPlayer.currentTime = 0;
}

function seekToEnd() {
    if (!videoPlayer) return;
    videoPlayer.currentTime = videoPlayer.duration || 0;
}

function seekToTime(time) {
    if (!videoPlayer) return;
    videoPlayer.currentTime = time;
}

// Enhanced Timeline with Drag Functionality
function renderTimeline(segments, totalDuration) {
    const container = document.getElementById('timelineContainer');
    
    const timeline = document.createElement('div');
    timeline.className = 'timeline';
    timeline.style.width = (totalDuration * timelineZoom * 20) + 'px';
    
    // Add time ruler
    const ruler = document.createElement('div');
    ruler.className = 'timeline-ruler';
    timeline.appendChild(ruler);
    
    // Add time scale
    const step = Math.max(1, Math.floor(totalDuration / 20));
    for (let i = 0; i <= totalDuration; i += step) {
        const marker = document.createElement('div');
        marker.className = 'time-marker';
        marker.style.left = (i * timelineZoom * 20) + 'px';
        marker.textContent = formatTime(i);
        ruler.appendChild(marker);
    }
    
    // Add segments with drag functionality
    segments.forEach((segment, index) => {
        const segmentDiv = createDraggableSegment(segment, totalDuration);
        timeline.appendChild(segmentDiv);
    });
    
    container.innerHTML = '';
    container.appendChild(timeline);
    
    // Click timeline to seek video
    timeline.addEventListener('click', (e) => {
        if (e.target === timeline || e.target.classList.contains('timeline-ruler')) {
            const rect = timeline.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const time = x / (timelineZoom * 20);
            seekToTime(Math.max(0, Math.min(time, totalDuration)));
        }
        selectSegment(null);
    });
    
    // Add timeline scrubbing (drag to seek)
    addTimelineScrubbing(timeline, totalDuration);
}

function createDraggableSegment(segment, totalDuration) {
    const segmentDiv = document.createElement('div');
    segmentDiv.className = `segment ${segment.room_type}`;
    segmentDiv.dataset.segmentId = segment.segment_id;
    
    const startPos = segment.start_time * timelineZoom * 20;
    const width = (segment.end_time - segment.start_time) * timelineZoom * 20;
    
    segmentDiv.style.left = startPos + 'px';
    segmentDiv.style.width = width + 'px';
    segmentDiv.textContent = segment.room_label;
    
    // Add drag handles
    const leftHandle = document.createElement('div');
    leftHandle.className = 'segment-resize-handle left';
    segmentDiv.appendChild(leftHandle);
    
    const rightHandle = document.createElement('div');
    rightHandle.className = 'segment-resize-handle right';
    segmentDiv.appendChild(rightHandle);
    
    // Event listeners
    segmentDiv.addEventListener('click', (e) => {
        e.stopPropagation();
        selectSegment(segment.segment_id);
        seekToTime(segment.start_time);
    });
    
    segmentDiv.addEventListener('dblclick', (e) => {
        e.stopPropagation();
        openEditModal(segment);
    });
    
    // Drag functionality
    addDragListeners(segmentDiv, segment, totalDuration);
    
    return segmentDiv;
}

function addDragListeners(segmentDiv, segment, totalDuration) {
    const leftHandle = segmentDiv.querySelector('.segment-resize-handle.left');
    const rightHandle = segmentDiv.querySelector('.segment-resize-handle.right');
    
    // Left handle (start time)
    leftHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startDrag('left', e, segment, segmentDiv, totalDuration);
    });
    
    // Right handle (end time)
    rightHandle.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        startDrag('right', e, segment, segmentDiv, totalDuration);
    });
    
    // Move segment
    segmentDiv.addEventListener('mousedown', (e) => {
        if (e.target === segmentDiv || e.target.textContent === segment.room_label) {
            e.preventDefault();
            e.stopPropagation();
            startDrag('move', e, segment, segmentDiv, totalDuration);
        }
    });
}

function startDrag(type, e, segment, segmentDiv, totalDuration) {
    isDragging = true;
    dragType = type;
    dragStartX = e.clientX;
    dragStartTime = type === 'left' ? segment.start_time : 
                   type === 'right' ? segment.end_time : segment.start_time;
    
    document.addEventListener('mousemove', handleDrag);
    document.addEventListener('mouseup', stopDrag);
    
    segmentDiv.style.zIndex = '1000';
    segmentDiv.style.opacity = '0.8';
}

function handleDrag(e) {
    if (!isDragging) return;
    
    const deltaX = e.clientX - dragStartX;
    const deltaTime = deltaX / (timelineZoom * 20);
    const newTime = Math.max(0, Math.min(dragStartTime + deltaTime, currentResult.video_info.duration));
    
    const segment = currentResult.segments.find(s => s.segment_id == selectedSegmentId);
    if (!segment) return;
    
    const segmentDiv = document.querySelector(`[data-segment-id="${segment.segment_id}"]`);
    if (!segmentDiv) return;
    
    if (dragType === 'left') {
        const newStartTime = Math.min(newTime, segment.end_time - 0.1);
        segment.start_time = newStartTime;
        updateSegmentPosition(segmentDiv, segment);
        // Update video playback position to new start time
        seekToTime(newStartTime);
    } else if (dragType === 'right') {
        const newEndTime = Math.max(newTime, segment.start_time + 0.1);
        segment.end_time = newEndTime;
        updateSegmentPosition(segmentDiv, segment);
        // Update video playback position to new end time
        seekToTime(newEndTime);
    } else if (dragType === 'move') {
        const duration = segment.end_time - segment.start_time;
        const newStartTime = Math.max(0, Math.min(newTime, currentResult.video_info.duration - duration));
        const newEndTime = newStartTime + duration;
        
        segment.start_time = newStartTime;
        segment.end_time = newEndTime;
        updateSegmentPosition(segmentDiv, segment);
        // Update video playback position to new start time
        seekToTime(newStartTime);
    }
}

function stopDrag() {
    isDragging = false;
    dragType = null;
    
    document.removeEventListener('mousemove', handleDrag);
    document.removeEventListener('mouseup', stopDrag);
    
    // Reset segment styling
    const segmentDiv = document.querySelector(`[data-segment-id="${selectedSegmentId}"]`);
    if (segmentDiv) {
        segmentDiv.style.zIndex = '';
        segmentDiv.style.opacity = '';
    }
    
    // Save changes
    if (selectedSegmentId !== null) {
        saveSegmentChanges();
    }
}

function updateSegmentPosition(segmentDiv, segment) {
    const startPos = segment.start_time * timelineZoom * 20;
    const width = (segment.end_time - segment.start_time) * timelineZoom * 20;
    
    segmentDiv.style.left = startPos + 'px';
    segmentDiv.style.width = width + 'px';
}

function saveSegmentChanges() {
    if (!currentJobId || !currentResult) return;
    
    // Update the result with modified segments
    const updatedResult = {
        ...currentResult,
        segments: currentResult.segments,
        updated_at: new Date().toISOString()
    };
    
    // Send update to server
    fetch(`/api/result/${currentJobId}`, {
        method: 'PUT',
        headers: {
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(updatedResult)
    })
    .then(response => response.json())
    .then(data => {
        console.log('Segment changes saved');
    })
    .catch(error => {
        console.error('Failed to save changes:', error);
        showError('Failed to save changes: ' + error.message);
    });
}

// Timeline Scrubbing (Drag to Seek)
function addTimelineScrubbing(timeline, totalDuration) {
    let isScrubbing = false;
    let scrubIndicator = null;
    
    // Create scrub indicator
    function createScrubIndicator() {
        if (scrubIndicator) return;
        
        scrubIndicator = document.createElement('div');
        scrubIndicator.id = 'scrubIndicator';
        scrubIndicator.style.cssText = `
            position: absolute;
            top: 0;
            width: 3px;
            height: 100%;
            background: #007bff;
            z-index: 15;
            pointer-events: none;
            border-radius: 1px;
            box-shadow: 0 0 5px rgba(0,123,255,0.5);
        `;
        timeline.appendChild(scrubIndicator);
    }
    
    // Mouse down on timeline ruler
    timeline.addEventListener('mousedown', (e) => {
        if (e.target.classList.contains('timeline-ruler') || e.target === timeline) {
            e.preventDefault();
            isScrubbing = true;
            createScrubIndicator();
            
            // Calculate initial time
            const rect = timeline.getBoundingClientRect();
            const x = e.clientX - rect.left;
            const time = Math.max(0, Math.min(x / (timelineZoom * 20), totalDuration));
            
            // Update scrub indicator position
            scrubIndicator.style.left = x + 'px';
            
            // Seek video to this time
            seekToTime(time);
            
            // Add global mouse events
            document.addEventListener('mousemove', handleScrub);
            document.addEventListener('mouseup', stopScrub);
        }
    });
    
    function handleScrub(e) {
        if (!isScrubbing || !scrubIndicator) return;
        
        const rect = timeline.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const time = Math.max(0, Math.min(x / (timelineZoom * 20), totalDuration));
        
        // Update scrub indicator position
        scrubIndicator.style.left = x + 'px';
        
        // Seek video to this time
        seekToTime(time);
    }
    
    function stopScrub() {
        isScrubbing = false;
        document.removeEventListener('mousemove', handleScrub);
        document.removeEventListener('mouseup', stopScrub);
        
        // Remove scrub indicator after a short delay
        if (scrubIndicator) {
            setTimeout(() => {
                if (scrubIndicator && scrubIndicator.parentElement) {
                    scrubIndicator.remove();
                    scrubIndicator = null;
                }
            }, 1000);
        }
    }
}

// Enhanced video player with timeline sync
function initializeVideoPlayer() {
    videoPlayer = document.getElementById('videoPlayer');
    if (!videoPlayer) return;
    
    // Set video source
    const videoSource = document.getElementById('videoSource');
    if (currentResult && currentJobId) {
        videoSource.src = `/api/file/${currentJobId}/${currentResult.video_info.filename}`;
        videoPlayer.load();
    }
    
    // Add event listeners
    videoPlayer.addEventListener('timeupdate', updateVideoTime);
    videoPlayer.addEventListener('loadedmetadata', () => {
        updateVideoTime();
    });
    
    // Sync timeline with video
    videoPlayer.addEventListener('timeupdate', () => {
        updateTimelinePosition();
    });
    
    // Add keyboard controls
    videoPlayer.addEventListener('keydown', (e) => {
        switch(e.key) {
            case ' ':
                e.preventDefault();
                playPause();
                break;
            case 'ArrowLeft':
                e.preventDefault();
                videoPlayer.currentTime = Math.max(0, videoPlayer.currentTime - 5);
                break;
            case 'ArrowRight':
                e.preventDefault();
                videoPlayer.currentTime = Math.min(videoPlayer.duration, videoPlayer.currentTime + 5);
                break;
        }
    });
    
    // Make video focusable for keyboard controls
    videoPlayer.tabIndex = 0;
}

// Add drag functionality to timeline indicator
function addIndicatorDragListeners(dragArea, timeline) {
    let isDraggingIndicator = false;
    let dragStartX = 0;
    let dragStartTime = 0;
    
    dragArea.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        
        isDraggingIndicator = true;
        dragStartX = e.clientX;
        dragStartTime = videoPlayer ? videoPlayer.currentTime : 0;
        
        // Add visual feedback
        const indicator = document.getElementById('timelineIndicator');
        if (indicator) {
            indicator.classList.add('dragging');
        }
        
        // Add global mouse events
        document.addEventListener('mousemove', handleIndicatorDrag);
        document.addEventListener('mouseup', stopIndicatorDrag);
    });
    
    function handleIndicatorDrag(e) {
        if (!isDraggingIndicator) return;
        
        const deltaX = e.clientX - dragStartX;
        const deltaTime = deltaX / (timelineZoom * 20);
        const newTime = Math.max(0, Math.min(dragStartTime + deltaTime, videoPlayer.duration || 0));
        
        // Update video position
        if (videoPlayer) {
            videoPlayer.currentTime = newTime;
        }
        
        // Update indicator position
        const position = newTime * timelineZoom * 20;
        const indicator = document.getElementById('timelineIndicator');
        if (indicator) {
            indicator.style.left = position + 'px';
        }
        
        // Update drag area position
        dragArea.style.left = (position - 8) + 'px';
    }
    
    function stopIndicatorDrag() {
        isDraggingIndicator = false;
        
        // Remove global mouse events
        document.removeEventListener('mousemove', handleIndicatorDrag);
        document.removeEventListener('mouseup', stopIndicatorDrag);
        
        // Reset visual feedback
        const indicator = document.getElementById('timelineIndicator');
        if (indicator) {
            indicator.classList.remove('dragging');
        }
    }
}

// Create segment details HTML for Timeline Editor
function createSegmentDetailsHTML(segments) {
    return segments.map(segment => {
        const confidence = Math.round(segment.confidence * 100);
        return `
            <div class="segment-detail-item" data-segment-id="${segment.segment_id}">
                <div class="segment-detail-header">
                    <strong>Segment ${segment.segment_id}</strong>
                    <span class="segment-time">${segment.start_time.toFixed(2)}s - ${segment.end_time.toFixed(2)}s (${segment.duration.toFixed(2)}s)</span>
                </div>
                <div class="segment-detail-content">
                    <div class="segment-room-info">
                        <div><strong>Room:</strong> ${segment.room_label || segment.room_type}</div>
                        <div><strong>Type:</strong> ${segment.type || 'AI Classification'}</div>
                        <div><strong>Method:</strong> ${segment.detection_method || 'OpenAI GPT-4o Vision'}</div>
                        <div><strong>Confidence:</strong> ${confidence}%</div>
                    </div>
                    ${segment.evidence && segment.evidence.length > 0 ? `
                        <div class="segment-evidence">
                            <strong>Evidence:</strong> ${segment.evidence.join(', ')}
                        </div>
                    ` : ''}
                    ${segment.notes ? `
                        <div class="segment-notes">
                            <strong>Notes:</strong> ${segment.notes}
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }).join('');
}

// Setup click handlers for segment selection
function setupSegmentClickHandlers(segments) {
    // Add click handlers to timeline segments
    document.querySelectorAll('.timeline-segment').forEach((segmentEl, index) => {
        segmentEl.addEventListener('click', () => {
            // Highlight selected segment
            document.querySelectorAll('.segment-detail-item').forEach(item => {
                item.classList.remove('selected');
            });

            const detailItem = document.querySelector(`[data-segment-id="${segments[index].segment_id}"]`);
            if (detailItem) {
                detailItem.classList.add('selected');
                detailItem.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
        });
    });
}