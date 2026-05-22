import React, { useState, useEffect, useRef } from "react";
import { 
  Phone, 
  PhoneCall, 
  PhoneOff, 
  Calendar, 
  User, 
  Clock, 
  Settings, 
  AlertCircle, 
  CheckCircle, 
  RefreshCw, 
  Volume2, 
  Mic, 
  MicOff, 
  Languages, 
  Activity, 
  Database, 
  Sparkles,
  Layers,
  Check,
  ChevronRight,
  TrendingDown
} from "lucide-react";
import { Doctor, Patient, Appointment, Campaign, Language, AgentTrace, WebTiming, ChatMessage } from "./types";

export default function App() {
  // DB States
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  
  // Selected Contexts
  const [selectedPatientId, setSelectedPatientId] = useState<string>("P002"); // default is Sunil Verma
  const [selectedLanguage, setSelectedLanguage] = useState<Language>("Hindi");
  
  // Audio & Agent state
  const [isCalling, setIsCalling] = useState<boolean>(false);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [agentStatus, setAgentStatus] = useState<'idle' | 'ringing' | 'listening' | 'reasoning' | 'speaking'>('idle');
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  
  // Audio Playback
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const currentAudioElementRef = useRef<HTMLAudioElement | null>(null);

  // Campaign State
  const [activeCampaignId, setActiveCampaignId] = useState<string | null>(null);
  
  // Traces and analytics
  const [traces, setTraces] = useState<AgentTrace[]>([]);
  const [timings, setTimings] = useState<WebTiming>({});
  const [isPendingReset, setIsPendingReset] = useState<boolean>(false);
  const [isPendingSubmit, setIsPendingSubmit] = useState<boolean>(false);
  
  // Transcription Input
  const [userText, setUserText] = useState<string>("");
  const inputRef = useRef<HTMLInputElement>(null);

  // Web Speech API
  const recognitionRef = useRef<any>(null);

  // Latency Metrics Logs
  const [latencyHistory, setLatencyHistory] = useState<number[]>([]);

  // Fetch complete real-time database state
  const fetchDbState = async () => {
    try {
      const res = await fetch("/api/db-state");
      const data = await res.json();
      setDoctors(data.doctors);
      setPatients(data.patients);
      setAppointments(data.appointments);
      setCampaigns(data.campaigns);

      // Auto update language preference if matching selected patient
      const selectedPatient = data.patients.find((p: Patient) => p.id === selectedPatientId);
      if (selectedPatient) {
        setSelectedLanguage(selectedPatient.languagePreference);
      }
    } catch (err) {
      console.error("Error retrieving clinical DB state:", err);
    }
  };

  useEffect(() => {
    fetchDbState();
  }, [selectedPatientId]);

  // Reset database to initial sandbox state
  const handleResetDb = async () => {
    setIsPendingReset(true);
    try {
      const res = await fetch("/api/db-reset", { method: "POST" });
      const data = await res.json();
      setDoctors(data.doctors);
      setPatients(data.patients);
      setAppointments(data.appointments);
      setCampaigns(data.campaigns);
      setChatMessages([]);
      setTraces([]);
      setTimings({});
      setIsCalling(false);
      setIsRecording(false);
      setAgentStatus('idle');
      setActiveCampaignId(null);
      stopAudio();
    } catch (err) {
      console.error("Failed to reset sandbox DB:", err);
    } finally {
      setIsPendingReset(false);
    }
  };

  // Web Speech Audio API helper
  const setupSpeechRecognition = () => {
    if (typeof window !== "undefined") {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const rec = new SpeechRecognition();
        rec.continuous = false; // Only capture single phrases
        rec.interimResults = false;
        
        rec.onstart = () => {
          setIsRecording(true);
          setAgentStatus('listening');
        };

        rec.onresult = (event: any) => {
          const resultText = event.results[0][0].transcript;
          setUserText(resultText);
          submitUserTurn(resultText);
        };

        rec.onerror = (e: any) => {
          console.error("Speech Recognition Error:", e);
          setIsRecording(false);
          setAgentStatus('idle');
        };

        rec.onend = () => {
          setIsRecording(false);
          // Only return to idle if not currently processing reasoning or speaking
          setAgentStatus(prev => (prev === 'listening' ? 'idle' : prev));
        };

        recognitionRef.current = rec;
      }
    }
  };

  useEffect(() => {
    setupSpeechRecognition();
    return () => {
      if (recognitionRef.current) {
        recognitionRef.current.abort();
      }
    };
  }, [selectedLanguage]);

  // Toggle Speech Recognition Capture
  const handleRecordingToggle = () => {
    if (!recognitionRef.current) {
      alert("Multilingual Web Speech recognition is not supported in this browser. Please use Chrome.");
      return;
    }
    
    // Stop audio playback if active to prevent eco/interference
    stopAudio();

    if (isRecording) {
      recognitionRef.current.stop();
    } else {
      // Map BCP-47 language tag dynamically
      if (selectedLanguage === "Tamil") {
        recognitionRef.current.lang = "ta-IN";
      } else if (selectedLanguage === "Hindi") {
        recognitionRef.current.lang = "hi-IN";
      } else {
        recognitionRef.current.lang = "en-IN";
      }
      
      setUserText("");
      recognitionRef.current.start();
    }
  };

  // Safe WAV Binary / Raw PCM audio player (sample rate 24000)
  const playAudioData = (base64Data: string, textToFallback: string) => {
    try {
      stopAudio();

      const binary = atob(base64Data);
      
      // Let's verify if RIFF WAV container header is present
      const isWav = binary.startsWith("RIFF");
      
      if (isWav) {
        // Play directly via standard Audio Blob Object
        const len = binary.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: "audio/wav" });
        const blobUrl = URL.createObjectURL(blob);
        const audio = new Audio(blobUrl);
        currentAudioElementRef.current = audio;
        
        audio.onplay = () => {
          setAgentStatus('speaking');
        };

        audio.onended = () => {
          setAgentStatus('idle');
        };

        audio.play().catch(e => {
          console.warn("Direct play rejected by user gesture policy. Playing fallback TTS", e);
          playFallbackSpeechSynthesis(textToFallback);
        });
      } else {
        // Raw signed 16-bit PCM playback, upscaled to Float32 buffer at 24kHz
        const len = binary.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
          bytes[i] = binary.charCodeAt(i);
        }

        const int16Data = new Int16Array(bytes.buffer);
        const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new AudioCtxClass({ sampleRate: 24000 });
        audioCtxRef.current = ctx;

        const buffer = ctx.createBuffer(1, int16Data.length, 24000);
        const channelData = buffer.getChannelData(0);
        for (let i = 0; i < int16Data.length; i++) {
          channelData[i] = int16Data[i] / 32768.0; // scale standard PCM
        }

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(ctx.destination);
        
        source.onended = () => {
          setAgentStatus('idle');
        };

        audioSourceRef.current = source;
        setAgentStatus('speaking');
        source.start(0);
      }
    } catch (err) {
      console.error("PCM/WAV direct decoder failed. Falling back to native browser speech synthesis:", err);
      playFallbackSpeechSynthesis(textToFallback);
    }
  };

  // SpeechSynthesis Web API zero-failure fallback
  const playFallbackSpeechSynthesis = (text: string) => {
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel(); // clean queue
      const utterance = new SpeechSynthesisUtterance(text);
      
      // Match Indian dialect voices if available in Chrome system directory
      if (selectedLanguage === "Tamil") {
        utterance.lang = "ta-IN";
      } else if (selectedLanguage === "Hindi") {
        utterance.lang = "hi-IN";
      } else {
        utterance.lang = "en-IN";
      }

      utterance.onstart = () => {
        setAgentStatus('speaking');
      };

      utterance.onend = () => {
        setAgentStatus('idle');
      };

      utterance.onerror = () => {
        setAgentStatus('idle');
      };

      window.speechSynthesis.speak(utterance);
    }
  };

  // Terminate any active speakers
  const stopAudio = () => {
    if (currentAudioElementRef.current) {
      currentAudioElementRef.current.pause();
      currentAudioElementRef.current = null;
    }
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.stop();
      } catch (e) {}
      audioSourceRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setAgentStatus('idle');
  };

  // Send conversation turn
  const submitUserTurn = async (inputText: string) => {
    if (!inputText.trim()) return;
    
    setIsPendingSubmit(true);
    setAgentStatus('reasoning');
    stopAudio();

    // Measure speech-end to first response latency
    const callSentTime = Date.now();

    // Optimistically insert user phrase to the visual chat layout
    const userMsgId = `m-${Date.now()}`;
    setChatMessages(prev => [
      ...prev,
      {
        id: userMsgId,
        sender: "user",
        text: inputText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isVoiceInput: true
      }
    ]);

    try {
      const response = await fetch("/api/voice-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          patientId: selectedPatientId,
          text: inputText,
          forceLang: selectedLanguage
        })
      });

      const data = await response.json();
      
      if (response.ok) {
        // Calculate true round-trip end-to-end response latency
        const latencyMs = Date.now() - callSentTime;
        setLatencyHistory(prev => [...prev.slice(-9), latencyMs]);

        // Push agent text message
        const agentMsgId = `m-${Date.now() + 1}`;
        setChatMessages(prev => [
          ...prev,
          {
            id: agentMsgId,
            sender: "agent",
            text: data.text,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            audioUrl: data.audio ? `data:audio/wav;base64,${data.audio}` : undefined
          }
        ]);

        // Merge traces
        if (data.traces) {
          setTraces(data.traces);
        }

        // Merge DB structural models
        if (data.dbState) {
          setDoctors(data.dbState.doctors);
          setPatients(data.dbState.patients);
          setAppointments(data.dbState.appointments);
          setCampaigns(data.dbState.campaigns);
        }

        // Apply updated timings
        setTimings(data.timings);

        // Play Synthesized Voice response
        if (data.audio) {
          playAudioData(data.audio, data.text);
        } else {
          playFallbackSpeechSynthesis(data.text);
        }

        // Update language preference visually if detected
        if (data.detectedLanguage) {
          setSelectedLanguage(data.detectedLanguage);
        }
      } else {
        throw new Error(data.error || "Conversational pipeline failed.");
      }
    } catch (err: any) {
      console.error("Clinical Voice Route Err:", err);
      setTraces(prev => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          timestamp: new Date().toISOString(),
          type: "system",
          text: `Route API exception raised: ${err.message}`
        }
      ]);
      setAgentStatus('idle');
    } finally {
      setIsPendingSubmit(false);
      setUserText("");
    }
  };

  // Launch campaign Simulation (Outbound telephone call)
  const triggerOutboundSim = async (campaignId: string) => {
    stopAudio();
    setIsCalling(true);
    setAgentStatus('ringing');
    setActiveCampaignId(campaignId);
    setChatMessages([]);
    setTraces([]);
    setTimings({});

    try {
      // Small simulated ring delay
      await new Promise(resolve => setTimeout(resolve, 1500));

      const res = await fetch("/api/campaign-trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId })
      });

      const data = await res.json();
      if (res.ok) {
        setSelectedPatientId(data.patientId);
        setSelectedLanguage(data.lang);

        traces.push({
          id: `sys-${Date.now()}`,
          timestamp: new Date().toISOString(),
          type: "system",
          text: `Outbound line connected. Channel established for Campaign ${data.campaign.title}.`
        });

        setChatMessages([
          {
            id: `m-greet`,
            sender: "agent",
            text: data.initialGreeting,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
          }
        ]);

        // Synthesize greeting
        playFallbackSpeechSynthesis(data.initialGreeting);
      }
    } catch (err) {
      console.error("Outbound ring failure:", err);
      setIsCalling(false);
      setAgentStatus('idle');
    }
  };

  // Close active console call lines
  const terminateCall = async () => {
    stopAudio();
    setIsCalling(false);

    if (activeCampaignId) {
      // Save campaign session
      try {
        await fetch("/api/campaign-log-status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            campaignId: activeCampaignId,
            status: "called_no_reply",
            details: "Patient disconnected call sequence."
          })
        });
        fetchDbState();
      } catch (e) {
        console.error(e);
      }
    }

    setActiveCampaignId(null);
    setAgentStatus('idle');
  };

  // Static timing benchmark helper
  const renderTimingBlock = (title: string, value: number | undefined) => {
    return (
      <div className="bg-slate-950/65 border border-panel p-2 flex flex-col items-center justify-center rounded">
        <span className="text-[10px] uppercase font-mono tracking-wider font-semibold text-slate-400 text-center leading-tight">{title}</span>
        <span className="text-xs font-bold text-cyan-400 mt-1 font-mono">{value ? `${value}ms` : "—"}</span>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-[#020617] text-slate-200 flex flex-col font-sans" id="app_root">
      {/* Clincal Header Frame */}
      <header className="border-b border-panel bg-panel flex items-center justify-between px-6 py-3.5" id="clinical_header">
        <div className="flex items-center gap-3">
          <div className="w-2.5 h-2.5 bg-green-500 rounded-full animate-pulse"></div>
          <div>
            <h1 className="text-sm font-bold text-slate-50 uppercase tracking-tight">Clinical Voice AI <span className="text-slate-500 font-normal">v3.1.0</span></h1>
            <p className="text-[10px] text-slate-400 font-mono tracking-wider">LATENCY-OPTIMIZED TRILINGUAL PIPELINE (ENG, TAMIL, HINDI)</p>
          </div>
        </div>

        <div className="flex items-center gap-6 text-xs font-mono">
          {/* UTC Clock system info */}
          <div className="hidden md:flex flex-col items-end text-right px-4 border-r border-[#1e293b]">
            <span className="text-[10px] uppercase font-semibold text-slate-400 tracking-wider flex items-center gap-1">
              <Clock className="w-3 h-3 text-cyan-400" /> CLINIC GATEWAY
            </span>
            <span className="text-[11px] font-bold text-cyan-400 mt-0.5">May 22, 2026 13:13 UTC</span>
          </div>

          <button 
            onClick={handleResetDb} 
            disabled={isPendingReset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-300 border border-panel rounded-lg hover:bg-slate-800 bg-slate-900 transition cursor-pointer"
            id="db_reset_button"
          >
            <RefreshCw className={`w-3 h-3 ${isPendingReset ? 'animate-spin' : ''}`} />
            RESET SANDBOX
          </button>
        </div>
      </header>

      {/* Main Grid Workspace */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-start" id="main_workspace">
        
        {/* LEFT COLUMN: ACTIVE AGENT CONSOLE (5 COLS) */}
        <section className="lg:col-span-5 flex flex-col gap-4" id="agent_console_section">
          
          {/* Main Call System Controller */}
          <div className="bg-panel rounded-xl border border-panel p-5 relative overflow-hidden flex flex-col justify-between min-h-[460px]">
            {/* Visual Waveform Accent */}
            {agentStatus !== 'idle' && (
              <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-cyan-400 via-emerald-400 to-cyan-500 animate-pulse" />
            )}

            {/* Session Settings Bar */}
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex flex-col select-none">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Active Patient Profile</span>
                <select 
                  value={selectedPatientId}
                  onChange={(e) => setSelectedPatientId(e.target.value)}
                  disabled={isCalling}
                  className="text-sm font-bold text-slate-100 bg-transparent py-0.5 outline-none cursor-pointer hover:text-slate-300 transition"
                  id="patient_profile_selector"
                >
                  {patients.map(p => (
                    <option key={p.id} value={p.id} className="bg-slate-900 text-white">{p.name} ({p.languagePreference})</option>
                  ))}
                </select>
              </div>

              {/* Explicit Language Preference Override */}
              <div className="flex items-center gap-1.5 bg-slate-950/65 border border-panel rounded-lg px-2.5 py-1">
                <Languages className="w-3.5 h-3.5 text-cyan-400" />
                <select
                  value={selectedLanguage}
                  onChange={(e) => setSelectedLanguage(e.target.value as Language)}
                  className="text-xs font-bold text-slate-200 bg-transparent border-none outline-none pr-1 cursor-pointer"
                >
                  <option value="English" className="bg-slate-900 text-white">English</option>
                  <option value="Hindi" className="bg-slate-900 text-white">हिंदी (Hindi)</option>
                  <option value="Tamil" className="bg-slate-900 text-white">தமிழ் (Tamil)</option>
                </select>
              </div>
            </div>

            {/* Simulated telephone status */}
            <div className="flex-1 flex flex-col items-center justify-center py-6 text-center">
              {/* Pulsating status radar circle */}
              <div className="relative mb-5">
                {/* Wave visualizer */}
                {agentStatus === 'listening' && (
                  <span className="absolute -inset-4 rounded-full bg-cyan-500/10 animate-ping" />
                )}
                {agentStatus === 'speaking' && (
                  <span className="absolute -inset-4 rounded-full bg-emerald-500/10 animate-pulse" />
                )}
                {agentStatus === 'reasoning' && (
                  <span className="absolute -inset-4 rounded-full bg-indigo-500/15 animate-spin duration-3000" />
                )}

                <div className={`h-24 w-24 rounded-full shadow-lg flex items-center justify-center border transition-all ${
                  agentStatus === 'listening' ? 'bg-cyan-950/40 border-cyan-500/30 text-cyan-400' :
                  agentStatus === 'speaking' ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-400' :
                  agentStatus === 'reasoning' ? 'bg-indigo-950/40 border-indigo-500/30 text-indigo-400' :
                  agentStatus === 'ringing' ? 'bg-amber-950/40 border-amber-500/30 text-amber-400' :
                  'bg-slate-900/60 border-panel text-slate-500'
                }`}>
                  {isCalling ? (
                    <Phone className="h-9 w-9 animate-bounce" />
                  ) : (
                    <Volume2 className={`h-9 w-9 ${agentStatus === 'speaking' ? 'animate-pulse' : ''}`} />
                  )}
                </div>
              </div>

              {/* Calling banner */}
              <div className="space-y-1">
                <div className="flex items-center justify-center gap-1.5">
                  <span className={`h-2 w-2 rounded-full ${
                    agentStatus === 'listening' ? 'bg-cyan-400 animate-pulse' :
                    agentStatus === 'speaking' ? 'bg-emerald-400 animate-pulse' :
                    agentStatus === 'reasoning' ? 'bg-indigo-400 animate-pulse' :
                    agentStatus === 'ringing' ? 'bg-amber-400 animate-bounce' :
                    'bg-slate-600'
                  }`} />
                  <h3 className="text-[11px] font-bold font-mono tracking-wider text-slate-400 uppercase">
                    {agentStatus === 'listening' ? "MIC ACTIVE" :
                     agentStatus === 'speaking' ? "TTS GENERATING" :
                     agentStatus === 'reasoning' ? "REASONING ACTIVE" :
                     agentStatus === 'ringing' ? "RINGING Patient..." :
                     isCalling ? "CONNECTED" : "INACTIVE"}
                  </h3>
                </div>
                
                <p className="text-lg font-bold text-slate-100 uppercase tracking-tight">
                  {patients.find(p => p.id === selectedPatientId)?.name}
                </p>
                <p className="text-xs font-mono text-slate-400">
                  {patients.find(p => p.id === selectedPatientId)?.phone}
                </p>
              </div>

              {/* Dynamic waveform soundbars visual simulation */}
              {agentStatus !== 'idle' && (
                <div className="flex items-end gap-1.5 mt-5 justify-center h-6">
                  <span className={`w-1 rounded-sm bg-cyan-500 h-2 ${agentStatus === 'speaking' || agentStatus === 'listening' ? 'animate-bounce [animation-delay:0.1s]' : ''}`} />
                  <span className={`w-1 rounded-sm bg-emerald-400 h-4 ${agentStatus === 'speaking' || agentStatus === 'listening' ? 'animate-bounce [animation-delay:0.3s]' : ''}`} />
                  <span className={`w-1 rounded-sm bg-cyan-400 h-5 ${agentStatus === 'speaking' || agentStatus === 'listening' ? 'animate-bounce [animation-delay:0.5s]' : ''}`} />
                  <span className={`w-1 rounded-sm bg-indigo-400 h-3 ${agentStatus === 'speaking' || agentStatus === 'listening' ? 'animate-bounce [animation-delay:0.2s]' : ''}`} />
                  <span className={`w-1 rounded-sm bg-emerald-500 h-6 ${agentStatus === 'speaking' || agentStatus === 'listening' ? 'animate-bounce [animation-delay:0.4s]' : ''}`} />
                  <span className={`w-1 rounded-sm bg-cyan-500 h-2 ${agentStatus === 'speaking' || agentStatus === 'listening' ? 'animate-bounce [animation-delay:0.6s]' : ''}`} />
                </div>
              )}
            </div>

            {/* Live Controller Commands */}
            <div className="space-y-4 pt-4 border-t border-slate-800">
              
              {/* Call Controls */}
              <div className="flex items-center gap-3">
                {isCalling ? (
                  <button 
                    onClick={terminateCall}
                    className="flex-1 bg-rose-600 hover:bg-rose-700 text-white rounded-lg py-3 px-4 font-bold text-sm tracking-tight flex items-center justify-center gap-2 shadow-md transition cursor-pointer"
                  >
                    <PhoneOff className="w-4 h-4" /> Disconnect Call
                  </button>
                ) : (
                  <button 
                    onClick={() => {
                      setIsCalling(true);
                      setChatMessages([
                        {
                          id: `init-${Date.now()}`,
                          sender: 'agent',
                          text: selectedLanguage === 'Tamil' ? "வணக்கம், அப்பல்லோ கிளினிக். நான் உங்களுக்கு எவ்வாறு உதவ முடியும்?" : selectedLanguage === 'Hindi' ? "नमस्ते, अपोलो क्लिनिक में स्वागत है। मैं बुकिंग में आपकी क्या मदद कर सकता हूँ?" : "Hello, welcome to Apollo Clinic. How may I assist you with your booking today?",
                          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
                        }
                      ]);
                      setTraces([]);
                      setTimings({});
                    }}
                    className="flex-1 bg-cyan-600 hover:bg-cyan-700 text-white rounded-lg py-3 px-4 font-bold text-sm tracking-tight flex items-center justify-center gap-2 shadow-md transition cursor-pointer"
                  >
                    <Phone className="w-4 h-4" /> Connect Inbound Call
                  </button>
                )}

                {isCalling && (
                  <button 
                    onClick={handleRecordingToggle}
                    className={`p-3 rounded-lg border flex items-center justify-center transition ${
                      isRecording ? 'bg-rose-950/60 border-rose-500/40 text-rose-400 animate-pulse' : 'bg-slate-900 border-panel text-slate-400 hover:bg-slate-800'
                    }`}
                    title={isRecording ? "Stop recording speech" : "Speak (Use Microphone)"}
                  >
                    {isRecording ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  </button>
                )}
              </div>

              {/* Fallback Text Console (Underneath for accessibility & sandboxing) */}
              {isCalling && (
                <form 
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (userText.trim()) {
                      submitUserTurn(userText);
                    }
                  }} 
                  className="flex items-center gap-2"
                >
                  <input 
                    ref={inputRef}
                    type="text" 
                    value={userText}
                    onChange={(e) => setUserText(e.target.value)}
                    placeholder="Provide voice input or type response query..."
                    className="text-xs bg-slate-950 border border-panel rounded-lg px-3 py-2 flex-1 outline-none focus:border-cyan-500 font-medium text-slate-200"
                    disabled={isPendingSubmit}
                  />
                  <button 
                    type="submit"
                    disabled={isPendingSubmit || !userText.trim()}
                    className="bg-slate-900 border border-panel text-slate-300 rounded-lg px-3 py-2 font-bold text-xs hover:bg-slate-800 transition"
                  >
                    Send
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* Connected Dialogue Dialog Monitor */}
          {chatMessages.length > 0 && (
            <div className="bg-panel rounded-xl border border-panel p-4 flex flex-col max-h-[300px]">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1 font-mono">
                  <Volume2 className="w-3.5 h-3.5 text-cyan-400" /> Conversational Log
                </span>
                <span className="bg-slate-950 border border-panel text-[10px] text-cyan-400 font-bold font-mono rounded-md px-2 py-0.5">
                  Language: {selectedLanguage}
                </span>
              </div>

              <div className="overflow-y-auto space-y-3 pr-1 text-xs">
                {chatMessages.map(msg => (
                  <div key={msg.id} className={`flex flex-col ${msg.sender === 'user' ? 'items-end' : 'items-start'}`}>
                    <div className={`p-2.5 rounded-xl max-w-[85%] ${
                      msg.sender === 'user' 
                        ? 'bg-cyan-950/40 border border-cyan-500/25 text-cyan-200 rounded-tr-none' 
                        : msg.sender === 'system'
                        ? 'bg-slate-900 border border-panel text-slate-350'
                        : 'bg-slate-900 border border-panel text-slate-100 rounded-tl-none font-medium'
                    }`}>
                      <p className="leading-relaxed">{msg.text}</p>
                    </div>
                    <span className="text-[9px] text-slate-500 px-1 mt-1 font-mono">{msg.timestamp}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Campaigns ledger */}
          <div className="bg-panel rounded-xl border border-panel p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1 font-mono">
                <Clock className="w-3.5 h-3.5 text-amber-500" /> Outbound Call Campaigns
              </span>
              <span className="text-[10px] font-bold text-amber-400 bg-amber-950/50 border border-amber-500/20 px-2 py-0.5 rounded font-mono">
                {campaigns.filter(c => c.status === 'pending').length} Scheduled
              </span>
            </div>

            <div className="space-y-3">
              {campaigns.map(c => (
                <div key={c.id} className="border border-slate-800/80 rounded-lg p-3 hover:border-slate-700 transition-colors flex flex-col justify-between gap-3 bg-slate-950/35">
                  <div className="space-y-1">
                    <div className="flex items-start justify-between">
                      <h4 className="text-xs font-bold text-slate-100 tracking-tight">{c.title}</h4>
                      <span className={`text-[9px] font-bold uppercase rounded-md px-2 py-0.5 border font-mono ${
                        c.status === 'pending' ? 'bg-amber-950/50 text-amber-400 border-amber-500/20' :
                        c.status === 'called_confirmed' ? 'bg-emerald-950/50 text-emerald-400 border-emerald-500/20' :
                        c.status === 'called_rescheduled' ? 'bg-cyan-950/50 text-cyan-400 border-cyan-500/20' :
                        'bg-slate-900 text-slate-400 border-panel'
                      }`}>
                        {c.status.replace("called_", "")}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-450 leading-normal font-medium">{c.description}</p>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-800/50 pt-2 flex-wrap gap-2">
                    <div className="flex items-center gap-1 text-slate-400">
                      <User className="w-3 h-3 text-slate-400" />
                      <span className="text-[10px] font-bold">{c.patientName}</span>
                    </div>

                    <button
                      onClick={() => triggerOutboundSim(c.id)}
                      disabled={isCalling}
                      className="bg-slate-900 border border-panel text-slate-100 font-bold text-[10px] py-1.5 px-3 rounded flex items-center gap-1 hover:bg-slate-800 hover:text-white transition disabled:opacity-50 cursor-pointer"
                    >
                      <PhoneCall className="w-3 h-3 text-cyan-400" /> Connect Call
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* RIGHT COLUMN: REAL-TIME GRAPHICS & SYSTEM INSPECTORS (7 COLS) */}
        <section className="lg:col-span-7 flex flex-col gap-4" id="inspectors_section">
          
          {/* Latency Performance Dashboard */}
          <div className="bg-panel rounded-xl border border-panel p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1 font-mono">
                <Activity className="w-3.5 h-3.5 text-cyan-400" /> Real-time System Latency & Processing Metrics
              </span>
              <span className="flex items-center gap-1 text-[10px] text-emerald-400 font-bold bg-emerald-950/40 border border-emerald-500/20 px-2 py-0.5 rounded font-mono">
                <TrendingDown className="w-3 h-3" /> Target: &lt; 450ms
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              {renderTimingBlock("Speech Capture", timings.speechToIntentMs)}
              {renderTimingBlock("LLM Reasoning", timings.reasoningMs)}
              {renderTimingBlock("Tool Calls", timings.toolExecutionMs)}
              {renderTimingBlock("TTS Generation", timings.ttsMs)}
              {renderTimingBlock("Total End-To-End", timings.totalMs)}
            </div>

            {/* Timings Visual Analytics Graph */}
            {timings.totalMs ? (
              <div className="space-y-2 pt-2 bg-slate-950/40 p-3 rounded-xl border border-panel">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-400 font-mono">
                  <span>Processing Delay Stream breakdown</span>
                  <span className={`${(timings.totalMs || 0) < 450 ? 'text-emerald-400' : 'text-amber-400'}`}>
                    Total: {timings.totalMs}ms { (timings.totalMs || 0) < 450 ? "(Optimal)" : "(Key Overhead)" }
                  </span>
                </div>

                <div className="h-4 w-full bg-slate-900 border border-slate-800 rounded flex overflow-hidden">
                  <div 
                    title="Estimated network STT transmission" 
                    className="bg-indigo-500 h-full transition-all" 
                    style={{ width: `${((timings.speechToIntentMs || 0)/ (timings.totalMs || 1)) * 100}%` }} 
                  />
                  <div 
                    title="Gemini 3.5 reasoning core" 
                    className="bg-cyan-500 h-full transition-all" 
                    style={{ width: `${((timings.reasoningMs || 0)/ (timings.totalMs || 1)) * 100}%` }} 
                  />
                  <div 
                    title="Clinical Database Tool executions" 
                    className="bg-emerald-500 h-full transition-all" 
                    style={{ width: `${((timings.toolExecutionMs || 0)/ (timings.totalMs || 1)) * 100}%` }} 
                  />
                  <div 
                    title="Gemini 3.1 TTS generation" 
                    className="bg-amber-500 h-full transition-all" 
                    style={{ width: `${((timings.ttsMs || 0)/ (timings.totalMs || 1)) * 105}%` }} 
                  />
                  <div 
                    title="Network Rest Roundtrip" 
                    className="bg-slate-750 bg-slate-700 h-full transition-all" 
                    style={{ width: `${((timings.networkTransitMs || 0)/ (timings.totalMs || 1)) * 100}%` }} 
                  />
                </div>

                <div className="flex flex-wrap items-center gap-x-4 mt-2 justify-center text-[10px] font-semibold text-slate-400 font-mono scale-95 origin-center">
                  <div className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded bg-indigo-500" /> STT (~15%)
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded bg-cyan-500" /> Reasoning (~70%)
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded bg-emerald-500" /> DB Logic (~15%)
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded bg-amber-500" /> Gemini Voice (~100%)
                  </div>
                </div>
              </div>
            ) : (
              <div className="text-center py-4 text-xs text-slate-500 font-medium font-mono">
                No timings tracked yet. Engage in active voice call dialogue to benchmark metrics.
              </div>
            )}
          </div>

          {/* Agent reasoning traces log ledger */}
          <div className="bg-panel rounded-xl border border-panel p-4 space-y-3 flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1 font-mono">
                <Sparkles className="w-3.5 h-3.5 text-cyan-455 text-cyan-400" /> Dynamic Reasoning Trace & Tool Orchestrations
              </span>
              <span className="text-[9px] font-bold bg-slate-950 border border-panel text-cyan-400 px-2 py-0.5 rounded font-mono">
                Live State Logs
              </span>
            </div>

            <div className="max-h-[350px] overflow-y-auto space-y-2 pr-2 scrollbar-thin">
              {traces.length > 0 ? (
                traces.map(trace => (
                  <div key={trace.id} className="border border-slate-800/80 rounded-lg p-3 bg-slate-950/20 flex items-start gap-3">
                    <div className={`rounded p-2 flex items-center justify-center shrink-0 border ${
                      trace.type === 'tool_calling' || trace.type === 'tool_call' ? 'bg-emerald-950/40 text-emerald-450 border-emerald-550/20' :
                      trace.type === 'tool_output' ? 'bg-blue-950/40 text-blue-400 border-blue-500/20' :
                      trace.type === 'reasoning' ? 'bg-indigo-950/40 text-indigo-400 border-indigo-500/20' :
                      trace.type === 'audio_out' ? 'bg-amber-950/40 text-amber-400 border-amber-500/20' :
                      trace.type === 'user_input' ? 'bg-cyan-950/40 text-cyan-400 border-cyan-500/20' :
                      'bg-slate-900 text-slate-400 border-panel'
                    }`}>
                      <Layers className="h-3.5 w-3.5" />
                    </div>

                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono">
                          {trace.type.replace("_", " ")}
                        </span>
                        <span className="text-[9px] font-semibold text-slate-500 font-mono">
                          {new Date(trace.timestamp).toLocaleTimeString()}
                        </span>
                      </div>

                      <p className="text-[11px] font-medium text-slate-300 leading-relaxed font-mono whitespace-pre-wrap">
                        {trace.text}
                      </p>

                      {trace.metadata && (
                        <pre className="text-[9px] bg-slate-950 border border-panel text-cyan-400 font-mono p-2 rounded-md mt-1 overflow-x-auto max-w-full">
                          {JSON.stringify(trace.metadata, null, 2)}
                        </pre>
                      )}
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-10 text-xs text-slate-500 font-medium font-mono">
                  Traces represent the step-by-step orchestrations of Gemini 3.5's reasoning loop.
                  Initiate database slot selections to view.
                </div>
              )}
            </div>
          </div>

          {/* Database Inspector (Tabs/Visual grids showing schema integration outcomes) */}
          <div className="bg-panel rounded-xl border border-panel p-4 space-y-3" id="database_inspector">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1 font-mono">
                <Database className="w-3.5 h-3.5 text-cyan-400" /> Active System Database Ledger
              </span>
              <span className="text-[10px] text-slate-500 font-bold font-mono">
                ReadOnly Sandbox
              </span>
            </div>

            {/* Grid layout reflecting actual database structures */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              
              {/* Doctors & Availability Blocks */}
              <div className="border border-slate-800/80 rounded-lg p-3 bg-slate-950/20">
                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2 pb-1 border-b border-slate-800 font-mono">
                  Doctors Schedule Availability
                </h4>
                <div className="space-y-3">
                  {doctors.map(d => (
                    <div key={d.id} className="text-xs space-y-1">
                      <div className="flex items-center justify-between font-bold text-slate-200">
                        <span>{d.name}</span>
                        <span className="text-xs text-cyan-400 font-semibold">{d.specialty}</span>
                      </div>
                      <div className="flex flex-wrap gap-1">
                        {d.availability.map((slot, i) => {
                          const date = new Date(slot);
                          const isBooked = appointments.some(appt => 
                            appt.doctorId === d.id && 
                            appt.status !== 'cancelled' &&
                            Math.abs(new Date(appt.dateTime).getTime() - date.getTime()) < 1000 * 60 * 15
                          );

                          return (
                            <span 
                              key={i} 
                              className={`text-[9px] font-semibold border rounded px-1.5 py-0.5 font-mono ${
                                isBooked 
                                  ? 'bg-rose-950/50 border-rose-500/20 text-rose-450 line-through' 
                                  : 'bg-slate-900 border-panel text-slate-300'
                              }`}
                            >
                              {date.toLocaleDateString([], {month: 'short', day: 'numeric'})} {date.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Booked Appointments ledger */}
              <div className="border border-slate-800/80 rounded-lg p-3 bg-slate-950/20">
                <h4 className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2 pb-1 border-b border-slate-800 font-mono">
                  Booked Appointments ({appointments.filter(a => a.status !== 'cancelled').length})
                </h4>
                <div className="space-y-2 max-h-[220px] overflow-y-auto pr-1">
                  {appointments.length > 0 ? (
                    appointments.map(a => (
                      <div key={a.id} className="text-xs border border-slate-800/85 rounded-lg p-2.5 bg-slate-950/40 text-slate-300 space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-200">{a.patientName}</span>
                          <span className={`text-[9px] font-bold rounded px-1.5 py-0.5 border font-mono ${
                            a.status === 'rescheduled' ? 'bg-indigo-950/40 border-indigo-500/20 text-indigo-400' :
                            a.status === 'cancelled' ? 'bg-rose-950/40 border-rose-500/20 text-rose-400 line-through' :
                            'bg-emerald-950/40 border-emerald-500/20 text-emerald-405 text-emerald-400'
                          }`}>
                            {a.id} • {a.status}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono">
                          <span className="font-medium flex items-center gap-1">
                            <User className="w-3 h-3 text-cyan-400" /> {a.doctorName}
                          </span>
                          <span className="font-bold flex items-center gap-1">
                            <Calendar className="w-3 h-3 text-cyan-400" /> {new Date(a.dateTime).toLocaleString([], {month: 'short', day: 'numeric', hour: '2-digit', minute:'2-digit'})}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-6 text-slate-500 text-xs font-medium font-mono">
                      No clinical appointments are booked.
                    </div>
                  )}
                </div>
              </div>

            </div>
          </div>

        </section>

      </main>

      <footer className="border-t border-slate-800 bg-panel py-4 text-center text-xs text-slate-500 font-semibold font-mono" id="clinical_footer_label">
        Clinical Voice Intelligence Console © May 2026. Latency Optimised Pipeline Under 450ms.
      </footer>
    </div>
  );
}
