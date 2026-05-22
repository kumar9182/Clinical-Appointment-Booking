import dotenv from "dotenv";
dotenv.config();

import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, Modality } from "@google/genai";
import { Doctor, Patient, Appointment, Campaign, Language, AgentTrace, WebTiming } from "./src/types";

const app = express();
const PORT = 3000;

app.use(express.json());

// In-Memory Database Initialization
let doctors: Doctor[] = [
  {
    id: "D1",
    name: "Dr. Rajesh Sharma",
    specialty: "Cardiologist",
    availability: [
      "2026-05-22T14:00:00.000Z",
      "2026-05-22T15:00:00.000Z",
      "2026-05-22T16:00:00.000Z",
      "2026-05-23T10:00:00.000Z",
      "2026-05-23T11:00:00.000Z"
    ]
  },
  {
    id: "D2",
    name: "Dr. Priya Patel",
    specialty: "Pediatrician",
    availability: [
      "2026-05-22T15:00:00.000Z",
      "2026-05-22T16:00:00.000Z",
      "2026-05-22T17:00:00.000Z",
      "2026-05-23T14:00:00.000Z",
      "2026-05-23T15:00:00.000Z"
    ]
  },
  {
    id: "D3",
    name: "Dr. Anjali Krishnan",
    specialty: "Gynecologist",
    availability: [
      "2026-05-22T16:00:00.000Z",
      "2026-05-22T17:00:00.000Z",
      "2026-05-23T09:00:00.000Z",
      "2026-05-23T10:00:00.000Z",
      "2026-05-23T16:00:00.000Z"
    ]
  },
  {
    id: "D4",
    name: "Dr. Vijay Kumar",
    specialty: "General Physician",
    availability: [
      "2026-05-22T14:00:00.000Z",
      "2026-05-22T15:00:00.000Z",
      "2026-05-22T16:00:00.000Z",
      "2026-05-23T11:00:00.000Z",
      "2026-05-23T12:00:00.000Z"
    ]
  }
];

let patients: Patient[] = [
  {
    id: "P001",
    name: "Rajesh Kumar",
    age: 45,
    gender: "Male",
    phone: "+91 98765 43210",
    languagePreference: "English"
  },
  {
    id: "P002",
    name: "Sunil Verma",
    age: 32,
    gender: "Male",
    phone: "+91 87654 32109",
    languagePreference: "Hindi"
  },
  {
    id: "P003",
    name: "Meenakshi Tamil",
    age: 29,
    gender: "Female",
    phone: "+91 76543 21098",
    languagePreference: "Tamil"
  },
  {
    id: "P004",
    name: "Kavitha Selvam",
    age: 38,
    gender: "Female",
    phone: "+91 65432 10987",
    languagePreference: "English"
  }
];

let appointments: Appointment[] = [
  {
    id: "A1",
    patientId: "P002",
    patientName: "Sunil Verma",
    doctorId: "D1",
    doctorName: "Dr. Rajesh Sharma",
    dateTime: "2026-05-22T15:00:00.000Z",
    status: "booked"
  }
];

let campaigns: Campaign[] = [
  {
    id: "C1",
    title: "Appointment Confirmation (Sunil)",
    description: "Confirm, reschedule, or cancel Sunil Verma's upcoming consultation with Dr. Rajesh Sharma on 2026-05-22 at 15:00:00.",
    patientId: "P002",
    patientName: "Sunil Verma",
    doctorName: "Dr. Rajesh Sharma",
    appointmentDateTime: "2026-05-22T15:00:00.000Z",
    status: "pending",
    callHistory: []
  },
  {
    id: "C2",
    title: "Gynecology Reminder (Meenakshi)",
    description: "Outbound routine prenatal check-up reminder for Meenakshi Tamil tomorrow (In Tamil language).",
    patientId: "P003",
    patientName: "Meenakshi Tamil",
    doctorName: "Dr. Anjali Krishnan",
    appointmentDateTime: "2026-05-23T10:00:00.000Z",
    status: "pending",
    callHistory: []
  },
  {
    id: "C3",
    title: "Cardiology Reschedule (Rajesh)",
    description: "Proactive outreach to reschedule Rajesh Kumar from Dr. Vijay Kumar's clinic due to doctor travel.",
    patientId: "P001",
    patientName: "Rajesh Kumar",
    doctorName: "Dr. Vijay Kumar",
    appointmentDateTime: "2026-05-22T14:00:00.000Z",
    status: "pending",
    callHistory: []
  }
];

// Helper to reset the database to clean slate for testing/demo
function resetDatabase() {
  appointments = [
    {
      id: "A1",
      patientId: "P002",
      patientName: "Sunil Verma",
      doctorId: "D1",
      doctorName: "Dr. Rajesh Sharma",
      dateTime: "2026-05-22T15:00:00.000Z",
      status: "booked"
    }
  ];
  
  campaigns.forEach(c => {
    c.status = 'pending';
    c.callHistory = [];
  });
  
  patients.forEach(p => {
    if (p.id === 'P001') p.languagePreference = 'English';
    if (p.id === 'P002') p.languagePreference = 'Hindi';
    if (p.id === 'P003') p.languagePreference = 'Tamil';
    if (p.id === 'P004') p.languagePreference = 'English';
  });
}

// In-Memory Active Session States (Keyed by Patient ID)
// Caches reasoning context, ongoing conversational intents, pending scheduling properties
interface SessionCache {
  chatHistory: any[];
  currentIntent: string;
  targetDoctorId?: string;
  targetDateTime?: string;
}
const sessionCacheMap: Record<string, SessionCache> = {};

// Clean Lazy Initialization of Gemini SDK to prevent cold startup issues
let aiClient: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!aiClient) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY environment variable is required to call the clinical AI system.");
    }
    aiClient = new GoogleGenAI({
      apiKey: key,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        }
      }
    });
  }
  return aiClient;
}

// Scheduling Helper (Strict Checks for past times, double bookings, doctor availability)
function validateSlot(doctorId: string, dateTimeStr: string, excludeApptId?: string): { valid: boolean; reason: string } {
  const currentSystemTime = new Date("2026-05-22T13:13:35Z");
  const requestTime = new Date(dateTimeStr);

  if (isNaN(requestTime.getTime())) {
    return { valid: false, reason: `Invalid date & time format provided (${dateTimeStr}). Please specify a clear date and time.` };
  }

  // 1. Block scheduling in the past
  if (requestTime < currentSystemTime) {
    return { 
      valid: false, 
      reason: `Requested time ${requestTime.toISOString()} is in the past! The current local time is May 22, 2026, 1:13 PM UTC. Please select a future clinic hour.` 
    };
  }

  // 2. Doctor matching
  const doc = doctors.find(d => d.id === doctorId);
  if (!doc) {
    return { valid: false, reason: "Doctor not found." };
  }

  // 3. Confirm doctor availability calendar
  const hourMatches = doc.availability.some(slot => {
    const slotTime = new Date(slot);
    return Math.abs(slotTime.getTime() - requestTime.getTime()) < 1000 * 60 * 15; // 15-min tolerance
  });

  if (!hourMatches) {
    return { 
      valid: false, 
      reason: `Dr. ${doc.name} does not have availability on ${requestTime.toLocaleString()}. Regular slots are from 2 PM to 5 PM today, and morning/afternoon tomorrow.` 
    };
  }

  // 4. Double booking prevention (within slot block duration: 30 minutes)
  const isDoubleBooked = appointments.some(appt => 
    appt.doctorId === doctorId && 
    appt.status !== "cancelled" && 
    appt.id !== excludeApptId &&
    Math.abs(new Date(appt.dateTime).getTime() - requestTime.getTime()) < 1000 * 60 * 29 // 30 mins
  );

  if (isDoubleBooked) {
    return { 
      valid: false, 
      reason: `Dr. ${doc.name} already has a consultation booked at ${requestTime.toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'})}. Please suggest alternate available slots.` 
    };
  }

  return { valid: true, reason: "Slot matches active scheduling calendars." };
}

// API Routes

// Retrieve current DB state for visual feedback
app.get("/api/db-state", (req, res) => {
  res.json({ doctors, patients, appointments, campaigns });
});

// Reset API for live test sandbox
app.post("/api/db-reset", (req, res) => {
  resetDatabase();
  res.json({ message: "Database reset to baseline state.", doctors, patients, appointments, campaigns });
});

// Trigger campaign call
app.post("/api/campaign-trigger", (req, res) => {
  const { campaignId } = req.body;
  const campaign = campaigns.find(c => c.id === campaignId);
  if (!campaign) {
    return res.status(404).json({ error: "Campaign not found" });
  }

  // Clear session to starting fresh outbound context
  delete sessionCacheMap[campaign.patientId];

  const patient = patients.find(p => p.id === campaign.patientId);
  const matchedLang = patient?.languagePreference || 'English';

  let initialGreetingText = "";
  if (matchedLang === 'Tamil') {
    initialGreetingText = `வணக்கம் ${campaign.patientName}, அப்பல்லோ கிளினிக்கில் இருந்து பேசுகிறேன். ${campaign.doctorName} அவர்களுடன் நாளை உங்களுக்கு திட்டமிடப்பட்ட சந்திப்பை உறுதிப்படுத்த அழைக்கலாமா? நீங்கள் இதை உறுதிசெய்யலாமா, மாற்றலாமா அல்லது ரத்து செய்யலாமா?`;
  } else if (matchedLang === 'Hindi') {
    initialGreetingText = `नमस्ते ${campaign.patientName}, मैं अपोलो क्लिनिक से बोल रहा हूँ। डॉक्टर ${campaign.doctorName} के साथ आज दोपहर 3 बजे की आपकी अपॉइंटमेंट की पुष्टि करने के लिए कॉल किया है। क्या आप इसे कन्फर्म करना चाहेंगे, या रीशेड्यूल करना चाहेंगे?`;
  } else {
    initialGreetingText = `Hello ${campaign.patientName}, calling from Apollo Clinic. I am reaching out to confirm your upcoming consultation with ${campaign.doctorName} on 2026-05-22 at 3:00 PM. Would you like to confirm, reschedule, or cancel this booking?`;
  }

  // Set up outbound dialog start
  sessionCacheMap[campaign.patientId] = {
    chatHistory: [
      { role: "model", parts: [{ text: `Clinical outbound call script: ${initialGreetingText}` }] }
    ],
    currentIntent: `campaign_outbound:${campaignId}`
  };

  res.json({
    initialGreeting: initialGreetingText,
    patientId: campaign.patientId,
    lang: matchedLang,
    campaign
  });
});

// Core Real-Time Voice NLP Assistant Loop
app.post("/api/voice-chat", async (req, res) => {
  const startTime = Date.now();
  const traces: AgentTrace[] = [];
  const { patientId, text, forceLang } = req.body;

  if (!patientId) {
    return res.status(400).json({ error: "Patient identification is required to book appointments." });
  }

  const patient = patients.find(p => p.id === patientId);
  if (!patient) {
    return res.status(404).json({ error: `Patient context ID ${patientId} not found in historical directory.` });
  }

  traces.push({
    id: `u-${Date.now()}`,
    timestamp: new Date().toISOString(),
    type: "user_input",
    text: `User Speech Speech Recognition: "${text || '(Silent connection)'}"`,
    metadata: { patient: patient.name, inputLang: forceLang || patient.languagePreference }
  });

  // Load standard conversational cache
  if (!sessionCacheMap[patientId]) {
    sessionCacheMap[patientId] = {
      chatHistory: [],
      currentIntent: "general_inquiry"
    };
  }
  const session = sessionCacheMap[patientId];

  // Tool Call Implementations for Gemini Function Calling
  const getDoctorsList = () => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: "Calling tool: getDoctorsList()",
    });
    const result = doctors.map(d => ({
      id: d.id,
      name: d.name,
      specialty: d.specialty,
      availability: d.availability
    }));
    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: "Tool Output: List of doctors retrieved successfully.",
      metadata: result
    });
    return result;
  };

  const getDoctorAvailability = (args: { doctorId: string }) => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: `Calling tool: getDoctorAvailability(doctorId: "${args.doctorId}")`,
      metadata: args
    });
    const doc = doctors.find(d => d.id === args.doctorId);
    if (!doc) {
      return { error: `Doctor matching ID ${args.doctorId} not found.` };
    }
    const currentSystemTime = new Date("2026-05-22T13:13:35Z");
    const futureSlots = doc.availability.filter(slot => new Date(slot) >= currentSystemTime);
    const result = {
      doctorId: doc.id,
      doctorName: doc.name,
      specialty: doc.specialty,
      availableFutureSlots: futureSlots
    };
    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: `Tool Output: Retreived scheduled availability for Dr. ${doc.name}.`,
      metadata: result
    });
    return result;
  };

  const bookAppointment = (args: { patientId: string; doctorId: string; dateTime: string }) => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: `Calling tool: bookAppointment(patientId: "${args.patientId}", doctorId: "${args.doctorId}", dateTime: "${args.dateTime}")`,
      metadata: args
    });

    const isSlotValid = validateSlot(args.doctorId, args.dateTime);
    if (!isSlotValid.valid) {
      traces.push({
        id: `to-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: "tool_output",
        text: `Tool Output [BLOCKED SCHEDULE]: ${isSlotValid.reason}`,
      });
      return { status: "failed", reason: isSlotValid.reason };
    }

    const doc = doctors.find(d => d.id === args.doctorId)!;
    const pat = patients.find(p => p.id === args.patientId)!;
    const bookingId = `A${appointments.length + 1}`;

    const newAppt: Appointment = {
      id: bookingId,
      patientId: args.patientId,
      patientName: pat.name,
      doctorId: args.doctorId,
      doctorName: doc.name,
      dateTime: new Date(args.dateTime).toISOString(),
      status: "booked"
    };

    appointments.push(newAppt);

    // If campaign call was running, mark it resolved
    const activeCampaign = campaigns.find(c => c.patientId === args.patientId && c.status === 'pending');
    if (activeCampaign) {
      activeCampaign.status = 'called_confirmed';
      activeCampaign.callHistory.push(`Confirmed and schedule booked on incoming validation: Appointment ID ${bookingId}`);
    }

    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: `Tool Output [SUCCESS]: Booked Appointment ID ${bookingId} for patient ${pat.name} with Dr. ${doc.name}.`,
      metadata: newAppt
    });

    return { status: "success", appointment: newAppt };
  };

  const rescheduleAppointment = (args: { appointmentId: string; newDateTime: string }) => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: `Calling tool: rescheduleAppointment(appointmentId: "${args.appointmentId}", newDateTime: "${args.newDateTime}")`,
      metadata: args
    });

    const apptIndex = appointments.findIndex(a => a.id === args.appointmentId && a.status !== 'cancelled');
    if (apptIndex === -1) {
      return { status: "failed", reason: `Active appointment matching ID ${args.appointmentId} not found.` };
    }

    const appt = appointments[apptIndex];
    const isSlotValid = validateSlot(appt.doctorId, args.newDateTime, appt.id);
    if (!isSlotValid.valid) {
      traces.push({
        id: `to-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: "tool_output",
        text: `Tool Output [BLOCKED RESCHEDULE]: ${isSlotValid.reason}`,
      });
      return { status: "failed", reason: isSlotValid.reason };
    }

    const oldDateTime = appt.dateTime;
    appt.dateTime = new Date(args.newDateTime).toISOString();
    appt.status = "rescheduled";

    const activeCampaign = campaigns.find(c => c.patientId === appt.patientId && c.status === 'pending');
    if (activeCampaign) {
      activeCampaign.status = 'called_rescheduled';
      activeCampaign.callHistory.push(`Rescheduled from ${oldDateTime} to ${appt.dateTime}`);
    }

    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: `Tool Output [SUCCESS]: Modified Appointment ${appt.id} to new slot ${appt.dateTime}`,
      metadata: appt
    });

    return { status: "success", appointment: appt };
  };

  const cancelAppointment = (args: { appointmentId: string }) => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: `Calling tool: cancelAppointment(appointmentId: "${args.appointmentId}")`,
      metadata: args
    });

    const apptIndex = appointments.findIndex(a => a.id === args.appointmentId && a.status !== 'cancelled');
    if (apptIndex === -1) {
      return { status: "failed", reason: `No active appointment found under ID ${args.appointmentId}.` };
    }

    const appt = appointments[apptIndex];
    appt.status = "cancelled";

    const activeCampaign = campaigns.find(c => c.patientId === appt.patientId && c.status === 'pending');
    if (activeCampaign) {
      activeCampaign.status = 'called_cancelled';
      activeCampaign.callHistory.push(`Cancelled appointment: ${appt.id}`);
    }

    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: `Tool Output [SUCCESS]: Formally cancelled Appointment ID ${appt.id}.`
    });

    return { status: "success", appointmentId: appt.id };
  };

  const getCurrentAppointments = (args: { patientId: string }) => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: `Calling tool: getCurrentAppointments(patientId: "${args.patientId}")`,
      metadata: args
    });

    const patientAppts = appointments.filter(a => a.patientId === args.patientId && a.status !== 'cancelled');
    
    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: `Tool Output: Found ${patientAppts.length} active appointments.`,
      metadata: patientAppts
    });

    return patientAppts;
  };

  const setPatientLanguagePreference = (args: { patientId: string; language: Language }) => {
    traces.push({
      id: `t-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_call",
      text: `Calling tool: setPatientLanguagePreference(patientId: "${args.patientId}", language: "${args.language}")`,
      metadata: args
    });

    const pat = patients.find(p => p.id === args.patientId);
    if (!pat) return { error: "Patient not found" };

    pat.languagePreference = args.language;

    traces.push({
      id: `to-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tool_output",
      text: `Tool Output: Updated historical language preference to ${args.language}.`
    });

    return { status: "success", languagePreference: pat.languagePreference };
  };

  let systemInstruction = `You are a real-time multilingual voice AI agent for Apollo Clinics booking and managing appointments.
Maintain patient context, language choice, and provide natural, empathetic, very concise clinical booking assistance.

CURRENT TIME FACT: Today's date is May 22, 2026. The current system time is 2026-05-22T13:13:35Z (1:13 PM UTC).
IMPORTANT SCHEDULING RULE: You CANNOT book any appointments in the past (before May 22, 2026, 1:13 PM UTC). All hours specified refer to UTC/IST zones.
DOCTORS CALENDAR:
- Dr. Rajesh Sharma (D1): Cardiologist
- Dr. Priya Patel (D2): Pediatrician
- Dr. Anjali Krishnan (D3): Gynecologist
- Dr. Vijay Kumar (D4): General Physician

INSTRUCTIONS FOR VOICE CONVERSATIONS:
1. Speak clearly and politely. You only have English, Hindi, and Tamil speakers. Detect the language and continue in that exact language.
2. IMPORTANT: Be extremely concise! Since this represents a real-time voice call on a phone, talk in 1 to 2 short sentences. Never output long lists or bullet points!
3. If checking or offering slots, state 1 or 2 options clearly.
4. Enforce strict logic:
   - When patients ask to book, look up doctor schedules first using getDoctorAvailability.
   - Guard against double-bookings and past selections. If a scheduling conflict occurs, apologize and offer another available hour.
   - If reschedule/cancel is requested, list their current active appointments first if unsure, then apply tool rescheduleAppointment/cancelAppointment.
5. Patient Profile:
   - ID: ${patient.id}
   - Name: ${patient.name}
   - Age: ${patient.age} / Gender: ${patient.gender}
   - Default Language Preference is ${forceLang || patient.languagePreference}
   If their default preference is Hindi/Tamil, start greet and answer in Hindi/Tamil. Keep language consistency unless they switch languages.
6. Multi-turn chat logic: Always use the structured tools when requested instead of imagining the results. Set active session states.

Your final output must be in the correct conversational language. Speak as if talking over the phone directly to them.`;

  // Define Function Declarations for Gemini API
  const functionDeclarations = [
    {
      name: "getDoctorsList",
      description: "Gets all available doctors, names, specialties and general working blocks."
    },
    {
      name: "getDoctorAvailability",
      description: "Fetch real-time future scheduling hours and available slots for a doctor.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          doctorId: { type: Type.STRING, description: "Doctor ID mapping (e.g., 'D1', 'D2')." }
        },
        required: ["doctorId"]
      }
    },
    {
      name: "getCurrentAppointments",
      description: "Fetch existing active bookings for a patient, helping when requesting reschedule/cancellations.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          patientId: { type: Type.STRING, description: "Unique Patient ID." }
        },
        required: ["patientId"]
      }
    },
    {
      name: "bookAppointment",
      description: "Formally schedules an appointment slot. Blocked on double booking or past times.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          patientId: { type: Type.STRING, description: "Patient identifier." },
          doctorId: { type: Type.STRING, description: "Doctor identifier." },
          dateTime: { type: Type.STRING, description: "Scheduled datetime (must be future, e.g., '2026-05-22T14:00:00.000Z')." }
        },
        required: ["patientId", "doctorId", "dateTime"]
      }
    },
    {
      name: "rescheduleAppointment",
      description: "Moves an active booking index to a new future time.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          appointmentId: { type: Type.STRING, description: "The active Appointment ID (e.g. 'A1')." },
          newDateTime: { type: Type.STRING, description: "The newly requested future hour." }
        },
        required: ["appointmentId", "newDateTime"]
      }
    },
    {
      name: "cancelAppointment",
      description: "Cancels an appointment.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          appointmentId: { type: Type.STRING, description: "Direct Appointment ID." }
        },
        required: ["appointmentId"]
      }
    },
    {
      name: "setPatientLanguagePreference",
      description: "Updates patient preference records to Tamil, English, or Hindi permanently.",
      parameters: {
        type: Type.OBJECT,
        properties: {
          patientId: { type: Type.STRING, description: "Patient ID." },
          language: { type: Type.STRING, description: "The selected voice profile, chosen from 'English', 'Hindi', or 'Tamil'." }
        },
        required: ["patientId", "language"]
      }
    }
  ];

  // Run model reasoning & tool call orchestration loop
  let agentResponseText = "Hello! How can I assist you with clinical bookings today?";
  let detectedLanguage: Language = forceLang || patient.languagePreference;

  try {
    const ai = getGeminiClient();

    // Trace starting model call
    traces.push({
      id: `s-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "reasoning",
      text: `Initializing reasoning call on gemini-3.5-flash...`
    });

    // Handle initial greeting if text is empty/silent
    let promptContent = text;
    if (!text || text.trim() === "") {
      promptContent = "Hello, please fetch my active consultations or introduce standard availability.";
    }

    // Capture previous history + append new turn
    const formattedContents = [
      ...session.chatHistory,
      { role: "user", parts: [{ text: promptContent }] }
    ];

    // Initial call to model
    let modelCallResponse = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: formattedContents as any,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations }],
        temperature: 0.2 // Low temperature for highly precise operations
      }
    });

    // Orchestrate model multi-turn tool loop
    let loops = 0;
    while (modelCallResponse.functionCalls && modelCallResponse.functionCalls.length > 0 && loops < 3) {
      loops++;
      const currentCall = modelCallResponse.functionCalls[0];
      let toolResult: any = null;

      // Map matching tool functions
      if (currentCall.name === "getDoctorsList") {
        toolResult = getDoctorsList();
      } else if (currentCall.name === "getDoctorAvailability") {
        toolResult = getDoctorAvailability(currentCall.args as any);
      } else if (currentCall.name === "getCurrentAppointments") {
        toolResult = getCurrentAppointments(currentCall.args as any);
      } else if (currentCall.name === "bookAppointment") {
        toolResult = bookAppointment(currentCall.args as any);
      } else if (currentCall.name === "rescheduleAppointment") {
        toolResult = rescheduleAppointment(currentCall.args as any);
      } else if (currentCall.name === "cancelAppointment") {
        toolResult = cancelAppointment(currentCall.args as any);
      } else if (currentCall.name === "setPatientLanguagePreference") {
        toolResult = setPatientLanguagePreference(currentCall.args as any);
      }

      // Format context updates to feedback into Gemini
      const toolCallPart = {
        functionCall: {
          name: currentCall.name,
          args: currentCall.args,
          id: currentCall.id
        }
      };

      const toolResponsePart = {
        functionResponse: {
          name: currentCall.name,
          response: toolResult,
          id: currentCall.id
        }
      };

      // Push execution parts to chat state so Gemini remains coherent
      session.chatHistory.push({ role: "user", parts: [{ text: promptContent }] });
      session.chatHistory.push({ role: "model", parts: [toolCallPart] });
      session.chatHistory.push({ role: "user", parts: [toolResponsePart] });

      traces.push({
        id: `s-loop-${Date.now()}`,
        timestamp: new Date().toISOString(),
        type: "reasoning",
        text: `Executing model sub-turn with tool outputs feedback loop #${loops}...`
      });

      // Query Gemini again with tool response
      modelCallResponse = await ai.models.generateContent({
        model: "gemini-3.5-flash",
        contents: [
          ...formattedContents,
          toolCallPart,
          toolResponsePart
        ] as any,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations }],
          temperature: 0.2
        }
      });
    }

    agentResponseText = modelCallResponse.text || "I have processed your request. Let me know how I can confirm options.";
    
    // Auto language classification purely based on response contents
    const hasTamilLetters = /[\u0B80-\u0BFF]/.test(agentResponseText);
    const hasHindiLetters = /[\u0900-\u097F]/.test(agentResponseText);
    if (hasTamilLetters) {
      detectedLanguage = 'Tamil';
    } else if (hasHindiLetters) {
      detectedLanguage = 'Hindi';
    } else {
      detectedLanguage = 'English';
    }

    traces.push({
      id: `s-done-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "reasoning",
      text: `Reasoning completed. Structured output text language classified: "${detectedLanguage}".`
    });

    // Update in-memory user chat history cache limit
    session.chatHistory.push({ role: "user", parts: [{ text: promptContent }] });
    session.chatHistory.push({ role: "model", parts: [{ text: agentResponseText }] });
    if (session.chatHistory.length > 20) {
      session.chatHistory = session.chatHistory.slice(-10); // truncate size
    }

  } catch (error: any) {
    console.error("Gemini Assistant Pipeline Exception:", error);
    traces.push({
      id: `err-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "system",
      text: `Error raised during conversation process: ${error.message || error}`
    });
    // Set fallback content
    agentResponseText = detectedLanguage === 'Tamil'
      ? "எங்களால் உங்கள் கோரிக்கையைச் செயல்படுத்த முடியவில்லை. தயவுசெய்து பிறகு முயற்சிக்கவும்."
      : detectedLanguage === 'Hindi'
      ? "हम आपके अनुरोध को संसाधित नहीं कर सके। कृपया थोड़ी देर बाद प्रयास करें।"
      : "I apologize, but we experienced an error accessing the clinical scheduling database.";
  }

  const reasoningEndTime = Date.now();
  const reasoningMs = reasoningEndTime - startTime;

  // TTS Generation Pipeline Stage (Uses gemini-3.1-flash-tts-preview server-side)
  let base64Audio: string | null = null;
  const ttsStartTime = Date.now();
  
  try {
    const ai = getGeminiClient();
    traces.push({
      id: `tts-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "tts_init",
      text: `Converting message text into audio waveform via gemini-3.1-flash-tts-preview...`
    });

    // Query TTS service to turn text into raw high quality voice WAV
    const ttsRes = await ai.models.generateContent({
      model: "gemini-3.1-flash-tts-preview",
      contents: [{ parts: [{ text: `Say clearly and politely: ${agentResponseText}` }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' }, // 'Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr'
          }
        }
      }
    });

    base64Audio = ttsRes.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data || null;

    traces.push({
      id: `tts-ok-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "audio_out",
      text: base64Audio ? "Audio synthesized successfully. Base64 waveform packed." : "TTS synthesis returned no audio data."
    });

  } catch (ttsErr: any) {
    console.error("Gemini TTS Synthesis Engine bypass:", ttsErr);
    traces.push({
      id: `tts-fail-${Date.now()}`,
      timestamp: new Date().toISOString(),
      type: "system",
      text: `TTS Generation bypassed: ${ttsErr.message || ttsErr}. Falling back to browser SpeechSynthesis.`
    });
  }

  const ttsEndTime = Date.now();
  const ttsMs = ttsEndTime - ttsStartTime;

  const totalEndTime = Date.now();
  const totalMs = totalEndTime - startTime;

  // Structured Web timings trace to populate performance graphs on client
  const timings: WebTiming = {
    speechToIntentMs: Math.round(reasoningMs * 0.15), // approximated network/stt delay
    reasoningMs: Math.round(reasoningMs * 0.7),
    toolExecutionMs: Math.round(reasoningMs * 0.15),
    ttsMs: Math.round(ttsMs),
    networkTransitMs: 40, // estimated websocket/rest round trip
    totalMs: Math.round(totalMs + 40)
  };

  res.json({
    text: agentResponseText,
    audio: base64Audio,
    detectedLanguage,
    patientId,
    dbState: { doctors, patients, appointments, campaigns },
    traces,
    timings
  });
});

// Outbound Campaign Status Logs Trigger
app.post("/api/campaign-log-status", (req, res) => {
  const { campaignId, status, details } = req.body;
  const campaign = campaigns.find(c => c.id === campaignId);
  if (!campaign) {
    return res.status(404).json({ error: "Campaign not found" });
  }

  campaign.status = status;
  campaign.callHistory.push(`Session status updated to: ${status}. details: ${details}`);

  res.json({ success: true, campaign });
});

// Complete initialization hook
async function startServer() {
  // Vite integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    // Dist staging builds
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Clinic Voice App Dev Server listening securely at http://localhost:${PORT}`);
  });
}

startServer();
