from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from fastapi.requests import Request
from fastapi.middleware.cors import CORSMiddleware
import uvicorn
import os
import logging

# Load environment variables from .env file
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass  # python-dotenv not installed

from app.routes.api import router as api_router

# Configure logging
def setup_logging():
    log_level = os.getenv("LOG_LEVEL", "INFO").upper()
    log_file = os.getenv("LOG_FILE", ".logs/app.log")

    # Create logs directory
    os.makedirs(os.path.dirname(log_file), exist_ok=True)

    # Configure logging
    logging.basicConfig(
        level=getattr(logging, log_level),
        format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
        handlers=[
            logging.FileHandler(log_file, encoding='utf-8'),
            logging.StreamHandler()  # Also log to console
        ]
    )

    logger = logging.getLogger(__name__)
    logger.info(f"Logging configured: level={log_level}, file={log_file}")
    return logger

logger = setup_logging()

app = FastAPI(title="Video Room Segmentation System")

# Add CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # In production, specify actual origins
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.include_router(api_router)

# Mount static files and templates
from fastapi.responses import Response
import os

class NoCacheStaticFiles(StaticFiles):
    def is_not_modified(self, response_headers, request_headers):
        return False

# Use no-cache static files in development
if os.getenv("ENV") != "production":
    app.mount("/static", NoCacheStaticFiles(directory="static"), name="static")
else:
    app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")

@app.get("/")
async def index(request: Request):
    """Homepage"""
    return templates.TemplateResponse("index.html", {"request": request})

if __name__ == "__main__":
    # Create necessary directories
    os.makedirs(".uploads", exist_ok=True)
    os.makedirs(".runs", exist_ok=True)
    os.makedirs(".cache", exist_ok=True)
    os.makedirs(".logs", exist_ok=True)
    os.makedirs("static", exist_ok=True)
    os.makedirs("templates", exist_ok=True)

    host = os.getenv("HOST", "0.0.0.0")
    port = int(os.getenv("PORT", 8000))
    debug = os.getenv("DEBUG", "false").lower() == "true"

    logger.info(f"Starting Video Room Segmentation System")
    logger.info(f"Server: http://{host}:{port}")
    logger.info(f"Debug mode: {debug}")
    logger.info(f"OpenAI API Key configured: {'Yes' if os.getenv('OPENAI_API_KEY') else 'No (will use fallback)'}")

    uvicorn.run(
        app,
        host=host,
        port=port,
        log_level="info" if debug else "warning",
        access_log=debug
    )