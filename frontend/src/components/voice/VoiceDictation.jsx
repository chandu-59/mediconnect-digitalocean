import React, { useEffect, useRef, useState } from "react";

export default function VoiceDictation({
  onFinalText,
  onInterimText,
  resetKey = 0
}) {
  const [isListening, setIsListening] = useState(false);
  const [failure, setFailure] = useState(false);
  const [supported, setSupported] = useState(true);
  const recognitionRef = useRef(null);
  const lastResetKeyRef = useRef(resetKey);

  const createRecognition = () => {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      setSupported(false);
      return null;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = "en-IN";
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interimTranscript = "";
      let finalTranscript = "";

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0].transcript;

        if (event.results[i].isFinal) {
          finalTranscript += transcript + " ";
        } else {
          interimTranscript += transcript;
        }
      }

      if (onInterimText) {
        onInterimText(interimTranscript);
      }

      if (finalTranscript && onFinalText) {
        onFinalText(finalTranscript.trim());
      }
    };

    recognition.onend = () => {
      setIsListening(false);
      if (onInterimText) onInterimText(""); // clear interim
    };

    recognition.onerror = () => {
      setFailure(true);
      setIsListening(false);
    };

    return recognition;
  };

  useEffect(() => {
    recognitionRef.current = createRecognition();

    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
    };
  }, []);

  useEffect(() => {
    if (lastResetKeyRef.current === resetKey) return;
    lastResetKeyRef.current = resetKey;

    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    setIsListening(false);
  }, [resetKey]);

  const startListening = () => {
    if (isListening) return;
    recognitionRef.current = createRecognition();
    if (!recognitionRef.current) return;
    setFailure(false);
    try {
      recognitionRef.current.start();
      setIsListening(true);
    } catch {
      setFailure(true);
    }
  };

  const stopListening = () => {
    if (!recognitionRef.current) return;
    recognitionRef.current.stop();
    setIsListening(false);
  };

  if (!supported) {
    return <div>Voice dictation is unavailable here. Type your notes or use keyboard dictation.</div>;
  }

  return (
    <div className="voice-dictation-container">
      {failure && <p role="alert">Dictation stopped. Check microphone permissions or type your notes.</p>}
      {isListening ? (
        <button type="button" className="btn btn-danger" onClick={stopListening}>
          ⏹ Stop Recording
        </button>
      ) : (
        <button type="button" className="btn btn-outline-primary" onClick={startListening}>
          🎤 Start Dictation
        </button>
      )}
    </div>
  );
}
