import { useCallback, useEffect, useRef, useState } from 'react';

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

export function markdownToSpokenText(raw: string): string {
  if (!raw) return '';

  return raw
    // Remove ApexStudy interactive fenced blocks and code blocks
    .replace(/```[\s\S]*?```/g, ' ')
    // Remove HTML tags if any
    .replace(/<[^>]+>/g, ' ')
    // Replace markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    // Replace common LaTeX expressions with spoken equivalents
    .replace(/\$\$([\s\S]*?)\$\$/g, ' $1 ')
    .replace(/\$([^$]+)\$/g, ' $1 ')
    .replace(/\\frac\{([^}]+)\}\{([^}]+)\}/g, '$1 over $2')
    .replace(/\\sqrt\{([^}]+)\}/g, 'square root of $1')
    .replace(/\\times/g, ' times ')
    .replace(/\\div/g, ' divided by ')
    .replace(/\\pm/g, ' plus or minus ')
    .replace(/\\approx/g, ' approximately ')
    .replace(/\\neq/g, ' is not equal to ')
    .replace(/\\leq/g, ' is less than or equal to ')
    .replace(/\\geq/g, ' is greater than or equal to ')
    .replace(/\\rightarrow|\\to/g, ' leads to ')
    .replace(/\\[a-zA-Z]+/g, ' ')
    // Strip markdown formatting characters
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*>\s*/gm, '')
    .replace(/[*_`~|]/g, '')
    // Add gentle pause punctuation at line breaks
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '. ')
    .replace(/\.\s*\./g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

// Coordinate active reader ID globally so only one message or slide speaks at a time
type Listener = (activeId: string | null, paused: boolean) => void;
let currentActiveId: string | null = null;
let currentPaused = false;
const listeners = new Set<Listener>();

function notifyListeners() {
  for (const listener of listeners) {
    listener(currentActiveId, currentPaused);
  }
}

export function stopGlobalSpeech(): void {
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser quirks
    }
  }
  currentActiveId = null;
  currentPaused = false;
  notifyListeners();
}

function splitIntoChunks(text: string, maxLen = 240): string[] {
  const clean = text.trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks: string[] = [];
  let buffer = '';

  for (const sentence of sentences) {
    if (!sentence.trim()) continue;
    if ((buffer + ' ' + sentence).trim().length <= maxLen) {
      buffer = (buffer + ' ' + sentence).trim();
    } else {
      if (buffer) chunks.push(buffer);
      if (sentence.length <= maxLen) {
        buffer = sentence.trim();
      } else {
        // Hard wrap overly long sentences
        const words = sentence.trim().split(/\s+/);
        let sub = '';
        for (const word of words) {
          if ((sub + ' ' + word).trim().length <= maxLen) {
            sub = (sub + ' ' + word).trim();
          } else {
            if (sub) chunks.push(sub);
            sub = word;
          }
        }
        buffer = sub;
      }
    }
  }

  if (buffer) chunks.push(buffer);
  return chunks;
}

function pickPreferredVoice(): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;

  const englishVoices = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  if (englishVoices.length === 0) return voices[0] || null;

  return (
    englishVoices.find((v) => /natural|google|samantha|aria|jenny|daniel|uk|ng/i.test(v.name)) ||
    englishVoices.find((v) => v.default) ||
    englishVoices[0] ||
    null
  );
}

export function useSpeechReader(speechId: string) {
  const supported = isSpeechSynthesisSupported();
  const [activeId, setActiveId] = useState<string | null>(currentActiveId);
  const [isPausedGlobal, setIsPausedGlobal] = useState<boolean>(currentPaused);
  const [rate, setRateState] = useState<number>(1.0);
  const rateRef = useRef<number>(1.0);
  const runTokenRef = useRef<number>(0);

  useEffect(() => {
    const listener: Listener = (id, paused) => {
      setActiveId(id);
      setIsPausedGlobal(paused);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (currentActiveId === speechId) {
        stopGlobalSpeech();
      }
    };
  }, [speechId]);

  const stop = useCallback(() => {
    runTokenRef.current += 1;
    if (currentActiveId === speechId) {
      stopGlobalSpeech();
    }
  }, [speechId]);

  const speak = useCallback(
    (rawText: string, overrideRate?: number, onComplete?: () => void) => {
      if (!supported) return;
      const spoken = markdownToSpokenText(rawText);
      if (!spoken) {
        onComplete?.();
        return;
      }

      const chunks = splitIntoChunks(spoken);
      if (chunks.length === 0) {
        onComplete?.();
        return;
      }

      const effectiveRate = overrideRate ?? rateRef.current;

      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }

      runTokenRef.current += 1;
      const myToken = runTokenRef.current;
      currentActiveId = speechId;
      currentPaused = false;
      notifyListeners();

      const preferredVoice = pickPreferredVoice();

      const speakChunkAt = (index: number) => {
        if (runTokenRef.current !== myToken || currentActiveId !== speechId) {
          return;
        }
        if (index >= chunks.length) {
          if (currentActiveId === speechId) {
            currentActiveId = null;
            currentPaused = false;
            notifyListeners();
            onComplete?.();
          }
          return;
        }

        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.rate = effectiveRate;
        utterance.pitch = 1.0;
        utterance.lang = preferredVoice?.lang || 'en-GB';
        if (preferredVoice) {
          utterance.voice = preferredVoice;
        }

        utterance.onend = () => {
          if (runTokenRef.current === myToken && currentActiveId === speechId) {
            speakChunkAt(index + 1);
          }
        };

        utterance.onerror = () => {
          if (runTokenRef.current === myToken && currentActiveId === speechId) {
            currentActiveId = null;
            currentPaused = false;
            notifyListeners();
          }
        };

        window.speechSynthesis.speak(utterance);
      };

      speakChunkAt(0);
    },
    [speechId, supported]
  );

  const pause = useCallback(() => {
    if (!supported || currentActiveId !== speechId) return;
    try {
      window.speechSynthesis.pause();
      currentPaused = true;
      notifyListeners();
    } catch {
      stop();
    }
  }, [speechId, stop, supported]);

  const resume = useCallback(() => {
    if (!supported || currentActiveId !== speechId) return;
    try {
      window.speechSynthesis.resume();
      currentPaused = false;
      notifyListeners();
    } catch {
      // Ignore
    }
  }, [speechId, supported]);

  const toggle = useCallback(
    (rawText: string) => {
      if (!supported) return;
      if (currentActiveId === speechId) {
        if (currentPaused) {
          resume();
        } else {
          pause();
        }
      } else {
        speak(rawText);
      }
    },
    [pause, resume, speak, speechId, supported]
  );

  const setRate = useCallback((nextRate: number, restartWithText?: string) => {
    const clamped = Math.min(1.5, Math.max(0.75, nextRate));
    rateRef.current = clamped;
    setRateState(clamped);
    if (restartWithText && currentActiveId === speechId) {
      speak(restartWithText, clamped);
    }
  }, [speak, speechId]);

  const isThisActive = activeId === speechId;
  return {
    supported,
    isSpeaking: isThisActive && !isPausedGlobal,
    isPaused: isThisActive && isPausedGlobal,
    isActive: isThisActive,
    rate,
    setRate,
    speak,
    pause,
    resume,
    toggle,
    stop,
  };
}
