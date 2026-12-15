import { useCallback, useEffect, useRef, useState } from 'react';
import { transcribeAudioApi } from './api';

interface UseVoiceDictationOptions {
  onTranscript: (text: string) => void;
  onError: (message: string) => void;
  studentId?: string;
  workspaceId?: string;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return 'audio/webm';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
}

export function useVoiceDictation({
  onTranscript,
  onError,
  studentId,
  workspaceId,
}: UseVoiceDictationOptions) {
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const speechRecRef = useRef<any>(null);

  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  const cleanupMedia = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const stopDictation = useCallback(() => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // ignore already stopped recognition
      }
      speechRecRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        cleanupMedia();
        setIsRecording(false);
      }
    } else {
      cleanupMedia();
      setIsRecording(false);
    }
  }, [cleanupMedia]);

  useEffect(() => {
    return () => {
      if (speechRecRef.current) {
        try {
          speechRecRef.current.abort?.();
        } catch {
          // ignore
        }
      }
      if (timerRef.current !== null) {
        window.clearInterval(timerRef.current);
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const startBrowserSpeechFallback = useCallback(() => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      onErrorRef.current(
        'Microphone recording is not supported in this browser context. Please allow microphone permission or type your question.'
      );
      return;
    }

    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const recognition = new (SpeechRec as any)();
      recognition.lang = 'en-US';
      recognition.interimResults = false;
      recognition.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
        const transcript = event.results[0]?.[0]?.transcript?.trim() || '';
        if (transcript) onTranscriptRef.current(transcript);
        setIsRecording(false);
        speechRecRef.current = null;
      };
      recognition.onerror = (event: { error?: string }) => {
        setIsRecording(false);
        speechRecRef.current = null;
        const errType = event?.error || 'unknown';
        if (errType === 'not-allowed' || errType === 'security') {
          onErrorRef.current('Microphone permission was denied. Allow microphone access in your browser site settings.');
        } else if (errType !== 'aborted') {
          onErrorRef.current(`Voice dictation error (${errType}). Check your microphone permissions and try again.`);
        }
      };
      recognition.onend = () => {
        setIsRecording(false);
        speechRecRef.current = null;
      };
      speechRecRef.current = recognition;
      setIsRecording(true);
      recognition.start();
    } catch (err) {
      setIsRecording(false);
      speechRecRef.current = null;
      onErrorRef.current(
        err instanceof Error ? `Could not start microphone: ${err.message}` : 'Could not start microphone.'
      );
    }
  }, []);

  const toggleDictation = useCallback(async () => {
    if (isTranscribing) return;
    if (isRecording) {
      stopDictation();
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      startBrowserSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const mimeType = pickSupportedAudioMime();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (ev: BlobEvent) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const recordedMime = recorder.mimeType || mimeType || 'audio/webm';
        const audioBlob = new Blob(chunksRef.current, { type: recordedMime });
        chunksRef.current = [];
        cleanupMedia();
        setIsRecording(false);
        setRecordingSeconds(0);

        if (audioBlob.size < 100) {
          onErrorRef.current('Recording was too short. Hold and speak clearly, then tap stop.');
          return;
        }

        setIsTranscribing(true);
        try {
          const audioBase64 = await blobToBase64(audioBlob);
          const result = await transcribeAudioApi({
            audioBase64,
            mimeType: recordedMime,
            studentId,
            workspaceId,
          });
          if (result.text?.trim()) {
            onTranscriptRef.current(result.text.trim());
          } else {
            onErrorRef.current('No speech detected in the recording. Please try again closer to your microphone.');
          }
        } catch (err) {
          onErrorRef.current(
            err instanceof Error ? err.message : 'Could not transcribe voice recording. Please try again.'
          );
        } finally {
          setIsTranscribing(false);
        }
      };

      recorder.onerror = () => {
        cleanupMedia();
        setIsRecording(false);
        setRecordingSeconds(0);
        onErrorRef.current('Microphone recording encountered an error. Please check your device settings.');
      };

      setRecordingSeconds(0);
      setIsRecording(true);
      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        setRecordingSeconds((prev) => {
          if (prev + 1 >= 90) {
            stopDictation();
            return prev + 1;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (err) {
      cleanupMedia();
      setIsRecording(false);
      const name = (err as { name?: string })?.name || '';
      if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') {
        onErrorRef.current(
          'Microphone permission was denied or blocked in this iframe/browser. Allow microphone access in site settings and try again.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        onErrorRef.current('No microphone was found on this device. Connect a mic or check audio input settings.');
      } else {
        startBrowserSpeechFallback();
      }
    }
  }, [cleanupMedia, isRecording, isTranscribing, startBrowserSpeechFallback, stopDictation, studentId, workspaceId]);

  return {
    isRecording,
    isTranscribing,
    recordingSeconds,
    toggleDictation,
    stopDictation,
  };
}
