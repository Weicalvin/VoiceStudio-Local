#!/usr/bin/env python3
"""
VoiceStudio Local — Termux / Localhost FastAPI Bridge Skeleton

Runs an OpenAI-compatible local HTTP server on http://127.0.0.1:8000 for the
VoiceStudio Local Android WebView app.

Quick start inside Termux (Android):
    termux-setup-storage
    pkg install python ffmpeg -y
    pip install fastapi uvicorn python-multipart
    python termux_server.py --host 127.0.0.1 --port 8000 \
        --stt-dir /sdcard/VoiceStudio/models/stt \
        --tts-dir /sdcard/VoiceStudio/models/tts

Swap the placeholder handlers in `transcribe()` and `synthesize()` with your
preferred local engine (e.g. faster-whisper, whisper.cpp CLI, sherpa-onnx,
Kokoro-ONNX, CosyVoice2, or Piper).
"""

import argparse
import io
import math
import os
import struct
import wave
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel

app = FastAPI(title="VoiceStudio Local Termux API", version="1.0.0")

# Allow Android WebViewAssetLoader (https://appassets.androidplatform.net),
# file:// origins, and local dev servers.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

STT_DIR = Path(os.environ.get("VS_STT_DIR", "/sdcard/VoiceStudio/models/stt"))
TTS_DIR = Path(os.environ.get("VS_TTS_DIR", "/sdcard/VoiceStudio/models/tts"))


class SpeechRequest(BaseModel):
    model: str = "kokoro-82m-zh-v1.1"
    input: str
    voice: str = "zh-tw-chenxi"
    speed: float = 1.0
    pitch: float = 0.0
    response_format: str = "wav"
    reference_audio_base64: Optional[str] = None


def _scan_models(folder: Path) -> list[str]:
    if not folder.exists():
        return []
    found: list[str] = []
    for entry in sorted(folder.iterdir()):
        if entry.name.startswith("."):
            continue
        if entry.is_dir() or entry.suffix.lower() in {".bin", ".onnx", ".gguf", ".pt", ".safetensors"}:
            found.append(entry.name)
    return found


def _build_demo_wav(duration_sec: float = 2.0, freq_hz: float = 220.0, sample_rate: int = 22050) -> bytes:
    total = max(1, int(duration_sec * sample_rate))
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(total):
            t = i / sample_rate
            env = min(1.0, t / 0.08, max(0.0, (duration_sec - t) / 0.12))
            val = int(math.sin(2 * math.pi * freq_hz * t) * 0.22 * env * 32767)
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "voicestudio-local-termux",
        "stt_dir": str(STT_DIR),
        "tts_dir": str(TTS_DIR),
    }


@app.get("/v1/models")
def list_models():
    return {
        "stt": _scan_models(STT_DIR),
        "tts": _scan_models(TTS_DIR),
    }


@app.post("/v1/audio/transcriptions")
async def transcribe(
    file: UploadFile = File(...),
    model: str = Form("whisper-large-v3-turbo-q4"),
    language: Optional[str] = Form(None),
    response_format: str = Form("verbose_json"),
):
    raw = await file.read()
    size_kb = round(len(raw) / 1024, 1)

    # TODO: Replace with whisper.cpp / faster-whisper / sherpa-onnx inference.
    segments = [
        {
            "start": 0.0,
            "end": 3.2,
            "text": f"[Termux API 已接收 {file.filename} ({size_kb} KB)]",
        },
        {
            "start": 3.4,
            "end": 7.0,
            "text": f"目前為範本回應，請於 scripts/termux_server.py 接入 {model} 推論引擎。",
        },
    ]
    return {
        "language": language or "zh-TW",
        "duration": 7.2,
        "text": "\n".join(s["text"] for s in segments),
        "segments": segments,
    }


@app.post("/v1/audio/speech")
async def synthesize(req: SpeechRequest):
    # TODO: Replace with Kokoro-ONNX / CosyVoice2 / GPT-SoVITS / Piper inference.
    est_dur = max(1.5, min(20.0, len(req.input.strip()) / (4.2 * max(0.5, req.speed))))
    freq = 220.0 * (2 ** (max(-12.0, min(12.0, req.pitch)) / 12.0))
    wav_bytes = _build_demo_wav(duration_sec=est_dur, freq_hz=freq)
    return Response(content=wav_bytes, media_type="audio/wav")


def main():
    global STT_DIR, TTS_DIR
    parser = argparse.ArgumentParser(description="VoiceStudio Local Termux Bridge Server")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--stt-dir", default=str(STT_DIR))
    parser.add_argument("--tts-dir", default=str(TTS_DIR))
    args = parser.parse_args()

    STT_DIR = Path(args.stt_dir)
    TTS_DIR = Path(args.tts_dir)

    import uvicorn

    uvicorn.run(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
