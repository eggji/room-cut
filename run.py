#!/usr/bin/env python3
"""
Room Cut Video Processing System
Startup script with full logging configuration
"""

import os
import sys
import logging
from pathlib import Path

# Load environment variables from .env file
try:
    from dotenv import load_dotenv
    load_dotenv()
    print("✓ Loaded environment variables from .env file")
except ImportError:
    print("⚠ python-dotenv not installed, using system environment variables only")

# Add project root directory to Python path
project_root = Path(__file__).parent
sys.path.insert(0, str(project_root))

def setup_environment():
    """Setup runtime environment"""

    # Create necessary directories
    directories = [".uploads", ".runs", ".cache", ".logs", "static", "templates"]
    for directory in directories:
        os.makedirs(directory, exist_ok=True)
        print(f"✓ Created directory: {directory}")

def check_dependencies():
    """Check package dependencies"""
    required = [
        ("fastapi", "FastAPI web framework"),
        ("uvicorn", "ASGI server"),
        ("cv2", "OpenCV (opencv-python)"),
        ("numpy", "NumPy"),
        ("PIL", "Pillow")
    ]

    optional = [
        ("torch", "PyTorch (for CLIP)"),
        ("open_clip", "OpenCLIP (open-clip-torch)"),
        ("openai", "OpenAI API client")
    ]

    print("📦 Checking dependencies...")

    # Check required dependencies
    missing_required = []
    for module, description in required:
        try:
            __import__(module)
            print(f"✓ {description}")
        except ImportError:
            print(f"✗ {description} - MISSING")
            missing_required.append(module)

    # Check optional dependencies
    for module, description in optional:
        try:
            __import__(module)
            print(f"✓ {description}")
        except ImportError:
            print(f"⚠ {description} - OPTIONAL (fallback will be used)")

    if missing_required:
        print(f"\n❌ Missing required dependencies: {missing_required}")
        print("Install with: pip install fastapi uvicorn opencv-python numpy pillow")
        return False

    return True

def main():
    """Main startup function"""
    print("🚀 Video Room Segmentation System")
    print("=" * 50)

    # Setup environment
    setup_environment()

    # Check dependencies
    if not check_dependencies():
        sys.exit(1)

    # Set environment variable defaults
    os.environ.setdefault("LOG_LEVEL", "INFO")
    os.environ.setdefault("LOG_FILE", ".logs/app.log")
    os.environ.setdefault("HOST", "0.0.0.0")
    os.environ.setdefault("PORT", "8000")
    os.environ.setdefault("DEBUG", "true")

    print("\n📊 Configuration:")
    print(f"  Log Level: {os.getenv('LOG_LEVEL')}")
    print(f"  Log File: {os.getenv('LOG_FILE')}")
    print(f"  Host: {os.getenv('HOST')}")
    print(f"  Port: {os.getenv('PORT')}")
    print(f"  Debug: {os.getenv('DEBUG')}")
    print(f"  OpenAI API Key: {'Configured' if os.getenv('OPENAI_API_KEY') else 'Not set (will use fallback)'}")

    print("\n🔥 Starting server...")
    print("=" * 50)

    # Start application
    try:
        from app.main import app
        import uvicorn

        uvicorn.run(
            "app.main:app",
            host=os.getenv("HOST", "0.0.0.0"),
            port=int(os.getenv("PORT", 8000)),
            reload=os.getenv("DEBUG", "false").lower() == "true",
            log_level=os.getenv("LOG_LEVEL", "info").lower(),
            access_log=True
        )
    except KeyboardInterrupt:
        print("\n\n👋 Server stopped by user")
    except Exception as e:
        print(f"\n❌ Server failed to start: {e}")
        sys.exit(1)

if __name__ == "__main__":
    main()