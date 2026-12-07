import { useCallback, useEffect, useRef, useState } from 'react';
import { decodeAudioMetadata, synthesizeCadenceWav } from '../lib/audio';

export interface RecordedAudioResult {
  blob: Blob;
  fileName: string;
  durationSec: number;
  peaks: number[];
  isSimulated: boolean;
}

const BAR_COUNT = 28;
const IDLE_LEVELS = Array.from({ length: BAR_COUNT }, () => 0.08);

function pickSupportedMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported(type)) return type;
  }
  return '';
}

export function useAudioRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const [isSimulated, setIsSimulated] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [levels, setLevels] = useState<number[]>(IDLE_LEVELS);
  const [permissionError, setPermissionError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const isSimRef = useRef<boolean>(false);

  const cleanupStreams = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;
  }, []);

  useEffect(() => cleanupStreams, [cleanupStreams]);

  const startMeterLoop = useCallback((simulated: boolean) => {
    const draw = () => {
      if (simulated) {
        const t = performance.now() / 1000;
        const next: number[] = [];
        for (let i = 0; i < BAR_COUNT; i++) {
          const wave = Math.abs(Math.sin(t * 5.2 + i * 0.42)) * 0.55;
          const burst = Math.max(0, Math.sin(t * 2.1 + i * 0.15)) * 0.35;
          const jitter = Math.random() * 0.14;
          next.push(Math.min(0.96, Math.max(0.1, wave + burst + jitter)));
        }
        setLevels(next);
      } else if (analyserRef.current) {
        const analyser = analyserRef.current;
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        const step = Math.max(1, Math.floor(data.length / BAR_COUNT));
        const next: number[] = [];
        for (let i = 0; i < BAR_COUNT; i++) {
          let sum = 0;
          for (let j = 0; j < step; j++) {
            sum += data[i * step + j] ?? 0;
          }
          const avg = sum / step / 255;
          next.push(Math.min(1, Math.max(0.08, avg * 1.45)));
        }
        setLevels(next);
      }
      rafRef.current = requestAnimationFrame(draw);
    };
    rafRef.current = requestAnimationFrame(draw);
  }, []);

  const startSimulated = useCallback(() => {
    cleanupStreams();
    setPermissionError(null);
    isSimRef.current = true;
    setIsSimulated(true);
    setIsRecording(true);
    startTimeRef.current = performance.now();
    setElapsedSec(0);
    timerRef.current = window.setInterval(() => {
      setElapsedSec((performance.now() - startTimeRef.current) / 1000);
    }, 100);
    startMeterLoop(true);
  }, [cleanupStreams, startMeterLoop]);

  const startRecording = useCallback(async (): Promise<{ started: boolean; simulated: boolean }> => {
    setPermissionError(null);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function' ||
      typeof MediaRecorder === 'undefined'
    ) {
      setPermissionError('此環境不支援麥克風 API，已可改用模擬錄音測試流程。');
      return { started: false, simulated: false };
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 128;
        analyser.smoothingTimeConstant = 0.72;
        source.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
      }

      const mimeType = pickSupportedMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorderRef.current = recorder;
      recorder.start(200);

      isSimRef.current = false;
      setIsSimulated(false);
      setIsRecording(true);
      startTimeRef.current = performance.now();
      setElapsedSec(0);
      timerRef.current = window.setInterval(() => {
        setElapsedSec((performance.now() - startTimeRef.current) / 1000);
      }, 100);
      startMeterLoop(false);

      return { started: true, simulated: false };
    } catch (err) {
      cleanupStreams();
      const msg =
        err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')
          ? '麥克風權限被拒絕（Android WebView 請開啟 RECORD_AUDIO 權限），您也可點選「模擬麥克風錄音」進行 UI 測試。'
          : '找不到可用的實體麥克風裝置，您可點選「模擬麥克風錄音」體驗完整轉錄流程。';
      setPermissionError(msg);
      return { started: false, simulated: false };
    }
  }, [cleanupStreams, startMeterLoop]);

  const stopRecording = useCallback(async (): Promise<RecordedAudioResult | null> => {
    const duration = Math.max(1.5, Math.round(((performance.now() - startTimeRef.current) / 1000) * 10) / 10);
    const stamp = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const tag = `${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}_${pad(stamp.getHours())}${pad(stamp.getMinutes())}${pad(stamp.getSeconds())}`;

    if (isSimRef.current) {
      cleanupStreams();
      setIsRecording(false);
      setIsSimulated(false);
      setLevels(IDLE_LEVELS);
      setElapsedSec(0);
      isSimRef.current = false;

      const synthDur = Math.max(4.8, Math.min(20, duration < 3 ? 6.4 : duration));
      const synth = synthesizeCadenceWav({
        text: '這是一段透過手機麥克風直接錄製的本地端語音轉錄測試，展示離線語音工作站的完整流程。',
        durationSec: synthDur,
        basePitchHz: 192,
      });

      return {
        blob: synth.blob,
        fileName: `mic_recording_${tag}.wav`,
        durationSec: synth.durationSec,
        peaks: synth.peaks,
        isSimulated: true,
      };
    }

    const recorder = recorderRef.current;
    if (!recorder || recorder.state === 'inactive') {
      cleanupStreams();
      setIsRecording(false);
      setLevels(IDLE_LEVELS);
      return null;
    }

    const blob = await new Promise<Blob>((resolve) => {
      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        resolve(new Blob(chunksRef.current, { type: mime }));
      };
      recorder.stop();
    });

    recorderRef.current = null;
    cleanupStreams();
    setIsRecording(false);
    setLevels(IDLE_LEVELS);
    setElapsedSec(0);

    const ext = blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
    const meta = await decodeAudioMetadata(blob);

    return {
      blob,
      fileName: `mic_recording_${tag}.${ext}`,
      durationSec: Math.max(1.0, meta.durationSec || duration),
      peaks: meta.peaks,
      isSimulated: false,
    };
  }, [cleanupStreams]);

  const cancelRecording = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.onstop = null;
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    isSimRef.current = false;
    cleanupStreams();
    setIsRecording(false);
    setIsSimulated(false);
    setElapsedSec(0);
    setLevels(IDLE_LEVELS);
  }, [cleanupStreams]);

  return {
    isRecording,
    isSimulated,
    elapsedSec,
    levels,
    permissionError,
    clearError: () => setPermissionError(null),
    startRecording,
    startSimulated,
    stopRecording,
    cancelRecording,
  };
}
