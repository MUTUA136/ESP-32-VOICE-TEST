// server.js
const express = require('express');
const multer  = require('multer');
const fs = require('fs');
const path = require('path');
const { createObjectCsvWriter } = require('csv-writer');

const uploadDir = path.join(__dirname, 'uploads');
if(!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir),
  filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname)
});
const upload = multer({ storage });

const app = express();
app.use(express.json());

const csvWriter = createObjectCsvWriter({
  path: path.join(__dirname, 'results.csv'),
  header: [
    {id:'timestamp', title:'timestamp'},
    {id:'filename', title:'filename'},
    {id:'transcript', title:'transcript'},
    {id:'intent', title:'intent'},
    {id:'slots', title:'slots'},
    {id:'notes', title:'notes'}
  ],
  append: true
});

// --- Simple intent matcher (keyword & regex-based)
function matchIntent(transcriptRaw) {
  const t = (transcriptRaw || '').toLowerCase();
  const out = { intent: 'unknown', slots: {} };

  // lights
  if (/light|lights|lamp|lighting/.test(t)) {
    out.intent = 'control_light';
    if (/\bon\b/.test(t)) out.slots.action = 'on';
    else if (/\boff\b/.test(t)) out.slots.action = 'off';
    else if (/\bdim\b/.test(t) || /\bpercent\b|\%/.test(t)) {
      out.slots.action = 'dim';
      const m = t.match(/(\d{1,3})\s*%?/);
      if (m) out.slots.level = Number(m[1]);
    } else {
      out.slots.action = 'toggle';
    }
    // device/room
    const room = t.match(/(kitchen|living|bedroom|bathroom|office|hall)/);
    if (room) out.slots.device = room[0];
    return out;
  }

  // reminder
  if (/remind|reminder|remind me|set reminder|set an alarm/.test(t)) {
    out.intent = 'set_reminder';
    // very naive extraction for time
    const time = t.match(/(?:for|at|on)\s+([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)/);
    if (time) out.slots.time = time[1];
    const what = t.replace(/.*remind(?: me)?(?: to)?\s*/,'').trim();
    if (what) out.slots.note = what;
    return out;
  }

  // translate
  if (/translate/.test(t)) {
    out.intent = 'translate';
    const m = t.match(/translate\s+['"]?(.+?)['"]?\s+to\s+([a-zA-Z]+)/);
    if (m) { out.slots.text = m[1]; out.slots.lang = m[2]; }
    return out;
  }

  // log observation (e.g., "spotted three dead fish")
  if (/spotted|saw|log|record/.test(t) && /fish|dead fish|dead fish|dead/.test(t)) {
    out.intent = 'field_log';
    out.slots.note = t;
    return out;
  }

  // query / status
  if (/what('s| is) my|when is my|next meeting|what.*meeting/.test(t)) {
    out.intent = 'query_calendar';
    return out;
  }

  // play music
  if (/play music|play song|start music/.test(t)) {
    out.intent = 'play_music';
    return out;
  }

  // fallback: yes/no commands
  if (/\bon\b|\boff\b|\bstart\b|\bstop\b/.test(t)) {
    out.intent = 'generic_switch';
    out.slots.action = /\bon\b/.test(t) ? 'on' : 'off';
    return out;
  }

  return out;
}

// --- STT stub: replace this with your STT integration (Gemini/Whisper/VOSK/etc.)
async function callSTT(filepath) {
  // OPTION A: If you want a quick test without STT, uncomment to prompt human transcription:
  // console.log('Manual transcription required for:', filepath);
  // return '[MANUAL TRANSCRIPTION]';

  // OPTION B: Plug your STT provider here and return a string transcript.
  // Example: call Gemini/OpenAI / local Whisper / VOSK and return the plain text.
  //
  // For now we'll fallback to a naive placeholder (so the flow works).
  // IMPORTANT: Replace this block with a real API call to your STT service.
  const placeholder = 'turn the kitchen light on'; // <-- change for quick tests
  return placeholder;
}

app.post('/upload_audio', upload.single('audio'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).send('No file uploaded');
    const filepath = req.file.path;
    console.log('Received file:', filepath);

    // 1) run STT on the file
    const transcript = await callSTT(filepath);

    // 2) run intent matcher
    const match = matchIntent(transcript || '');

    // 3) save log line
    await csvWriter.writeRecords([{
      timestamp: new Date().toISOString(),
      filename: path.basename(filepath),
      transcript,
      intent: match.intent,
      slots: JSON.stringify(match.slots),
      notes: ''
    }]);

    // 4) respond to client
    res.json({
      ok: true,
      filename: path.basename(filepath),
      transcript,
      intent: match.intent,
      slots: match.slots
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ok:false, error: err.message});
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, ()=>console.log(`Test server listening on http://localhost:${PORT}`));
