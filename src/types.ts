export type Language = 'English' | 'Hindi' | 'Tamil';

export interface Doctor {
  id: string;
  name: string;
  specialty: string;
  availability: string[]; // ISO strings or custom date formats, e.g. "2026-05-22T14:00:00"
}

export interface Patient {
  id: string;
  name: string;
  age: number;
  gender: string;
  phone: string;
  languagePreference: Language;
}

export interface Appointment {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  dateTime: string; // ISO 8601, e.g., '2026-05-22T15:00:00Z'
  status: 'booked' | 'rescheduled' | 'cancelled';
}

export interface Campaign {
  id: string;
  title: string;
  description: string;
  patientId: string;
  patientName: string;
  doctorName: string;
  appointmentDateTime: string;
  status: 'pending' | 'called_confirmed' | 'called_rescheduled' | 'called_cancelled' | 'called_no_reply';
  callHistory: string[];
}

export interface AgentTrace {
  id: string;
  timestamp: string;
  type: 'reasoning' | 'tool_call' | 'tool_output' | 'system' | 'audio_out' | 'tts_init' | 'user_input';
  text: string;
  metadata?: any;
}

export interface WebTiming {
  speechToIntentMs?: number;
  reasoningMs?: number;
  toolExecutionMs?: number;
  ttsMs?: number;
  networkTransitMs?: number;
  totalMs?: number;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'agent' | 'system';
  text: string;
  timestamp: string;
  audioUrl?: string; // base64 or URL
  isVoiceInput?: boolean;
}
