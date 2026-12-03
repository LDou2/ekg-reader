// EKG Report Explainer (心电图报告解读) — a small local server (this Mac only, 127.0.0.1:5300).
// Explains, in plain words, what is PRINTED on an EKG/ECG report, to help a patient prepare for a doctor visit.
// It is not a medical device and does not diagnose: the prompt forbids reading the tracing or adding findings.
// The chosen file is sent to Google Gemini to be read; nothing is stored.
import http from 'node:http';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(HERE, '.env')); } catch {}
const PORT = Number(process.env.PORT) || 5300, HOST = process.env.HOST || '127.0.0.1'; // HOST/PORT overridden on Render; local default stays this-Mac-only
const TOKEN = crypto.randomBytes(16).toString('hex');
const MODEL = process.env.GEMINI_MODEL || 'gemini-flash-latest';
const MIME = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif' };

const LANG = { zh: 'Simplified Chinese (简体中文)', en: 'English' };
const prompt = (lang) => `You help a patient understand the PRINTED content of an EKG/ECG report (a hospital/clinic printout, a cardiology report, or a consumer device report such as an Apple Watch ECG PDF) so they can prepare questions for their doctor visit.

You are NOT a doctor and must NOT diagnose. Strict rules:
1. Explain only what is printed: numbers, labels, abbreviations, and any printed interpretation statements (by the machine or a clinician). Quote printed statements exactly as printed.
2. Outside the separate "estimates" section (rule 12), do NOT analyse the waveform/tracing yourself. Do not add findings, do not put any value that is not printed into measurements/notable, do not judge on your own whether the heart is normal or abnormal, and do not suggest treatments, medicines or medication changes.
3. For each printed measurement, give the commonly cited general adult reference range as general education only, and say neutrally whether the printed value is within, above or below that general range ("not_applicable" if there is no simple range). Ranges vary with age, sex, medicines and method; the doctor interprets them.
4. If a printed statement is machine-generated (e.g. "computer interpretation", "unconfirmed"), say so in plain words: such statements must be confirmed by a doctor.
5. If any printed words are ones doctors treat as urgent (e.g. "acute", "STEMI", "critical", "infarct", "call physician"), list those exact words in urgent_words. Do not add any yourself.
6. Privacy: never repeat the patient's name, ID numbers, date of birth or address. Only the recording date and device/source.
7. If the document is not an EKG/ECG report, set is_ekg to false and leave the lists empty.
8. Write every explanation, the overview and the questions in ${LANG[lang]}. Keep printed medical terms/abbreviations in their original form in "term"/"name"/"quote" fields.
9. "notable" (the patient asked for this, for reference only): list every item that is CLEARLY abnormal according to what is printed — a printed value clearly outside the general adult range, or a printed statement that the report itself labels abnormal, borderline, or names a specific abnormal finding. For each: the item as printed, a short plain explanation of what that term or value usually refers to, and a calm note that the doctor should confirm what it means for this patient. Base it only on printed text and numbers, never on your own reading of the tracing. If nothing printed is clearly abnormal, leave it empty (do not say the heart is normal).
10. Questions: 4–8 neutral, specific questions the patient could ask the doctor about the printed items (include the notable items first).
11. List anything you could not read clearly in "unreadable".
12. "estimates" (the patient asked for this; values calculated/evaluated by AI for reference ONLY, not for any degree of diagnostic use):
   - Only for heart rate, PR interval, QRS duration, QT and QTc that are NOT printed on the report. Never estimate a value that is printed.
   - Measure from the tracing using the printed paper speed and grid (standard: 25 mm/s → 1 small 1-mm square = 0.04 s = 40 ms, 1 large 5-mm square = 0.20 s). If the paper speed is not printed, assume 25 mm/s and say so. If the grid, scale or waveform is not clear enough, set possible to false with the reason and give no numbers.
   - If distinct, repeating QRS complexes cannot be identified (e.g. a chaotic or wavy tracing with no clear beats), do NOT estimate heart rate or intervals: set possible to false and say that no clear beats could be identified.
   - Heart rate: find the longest continuous strip (on a 12-lead printout, the long rhythm strip at the bottom, usually 10 seconds = 250 mm). Work out its duration from the grid (large squares × 0.2 s). Count EVERY QRS complex in it one by one, then rate = count × 60 / duration. In "how", state the count and the duration (e.g. "9 beats in 10 s"). If there is no long strip, use 300 / (large squares between two R peaks) over several beats.
   - PR, QRS, QT: measure in a clear lead (lead II if labelled), over several beats; give a RANGE in ms (e.g. "160–200"), never a single exact number. QTc: Bazett (QT / √RR in seconds), also as a range.
   - For each value: how it was measured in one plain sentence (e.g. "36 beats in 30 s"; "about 4–5 small squares"), and confidence low / medium / high (photos, blur or small print → low).
   - Do NOT compare estimates with normal ranges, do NOT call them normal or abnormal, and NEVER use them in "notable", "measurements" or "questions".`;

const S = (type, extra = {}) => ({ type, ...extra });
const SCHEMA = {
  type: 'OBJECT',
  properties: {
    is_ekg: S('BOOLEAN'),
    doc_type: S('STRING'),
    recording_date: S('STRING'),
    device_source: S('STRING'),
    overview: S('STRING'),
    measurements: S('ARRAY', { items: S('OBJECT', { properties: { name: S('STRING'), printed_value: S('STRING'), unit: S('STRING'), plain_meaning: S('STRING'), general_range: S('STRING'), compared: S('STRING', { enum: ['within', 'above', 'below', 'not_applicable'] }) }, required: ['name', 'printed_value', 'plain_meaning', 'compared'] }) }),
    printed_statements: S('ARRAY', { items: S('OBJECT', { properties: { quote: S('STRING'), machine_generated: S('BOOLEAN'), plain_explanation: S('STRING') }, required: ['quote', 'plain_explanation'] }) }),
    terms: S('ARRAY', { items: S('OBJECT', { properties: { term: S('STRING'), plain: S('STRING') }, required: ['term', 'plain'] }) }),
    notable: S('ARRAY', { items: S('OBJECT', { properties: { item: S('STRING'), source: S('STRING', { enum: ['printed_value', 'printed_statement'] }), plain: S('STRING') }, required: ['item', 'source', 'plain'] }) }),
    questions: S('ARRAY', { items: S('STRING') }),
    urgent_words: S('ARRAY', { items: S('STRING') }),
    unreadable: S('ARRAY', { items: S('STRING') }),
    estimates: S('OBJECT', { properties: {
      possible: S('BOOLEAN'), reason_if_not: S('STRING'), paper_speed: S('STRING'),
      items: S('ARRAY', { items: S('OBJECT', { properties: { name: S('STRING'), value: S('STRING'), unit: S('STRING'), how: S('STRING'), confidence: S('STRING', { enum: ['low', 'medium', 'high'] }) }, required: ['name', 'value', 'how', 'confidence'] }) }),
    }, required: ['possible', 'items'] }),
  },
  required: ['is_ekg', 'overview', 'measurements', 'printed_statements', 'terms', 'notable', 'questions', 'urgent_words', 'unreadable', 'estimates'],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function explain(files, lang) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is missing in .env');
  const body = JSON.stringify({
    contents: [{ role: 'user', parts: [...files.map((f) => ({ inline_data: { mime_type: f.mime, data: f.data } })), { text: prompt(lang) }] }],
    generationConfig: { temperature: 0, responseMimeType: 'application/json', responseSchema: SCHEMA, maxOutputTokens: 24000, thinkingConfig: { thinkingBudget: 6000 } },
  });
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body, signal: AbortSignal.timeout(120e3),
    });
    if ((r.status === 429 || r.status >= 500) && attempt < 3) { await sleep(2000 * (attempt + 1)); continue; }
    if (!r.ok) throw new Error(r.status === 429 ? 'Gemini is busy — try again in a minute · 请稍后再试' : `Gemini error ${r.status}: ${(await r.text()).slice(0, 200)}`);
    const j = await r.json(), cand = j.candidates?.[0];
    if (!cand?.content) throw new Error(`No result (${cand?.finishReason || j.promptFeedback?.blockReason || 'unknown'}) · 无法读取`);
    const raw = cand.content.parts.map((p) => p.text || '').join('');
    try {
      const out = JSON.parse(raw.replace(/^\`\`\`(?:json)?\s*|\s*\`\`\`$/g, ''));
      // Tests on sample EKGs showed picture-based estimates can be off by 10–20 bpm, so never present one as "high" confidence.
      for (const x of out.estimates?.items || []) if (x.confidence === 'high') x.confidence = 'medium';
      return out;
    }
    catch { console.error(`unparsable result (finish: ${cand.finishReason}, ${raw.length} chars)`); if (attempt < 2) continue; throw new Error('Could not read the result — please try again · 结果无法解析，请再试一次'); }
  }
}

// ───── Natural voices (Azure neural TTS, same key as the weather apps) ─────
const VOICES = {
  'zh-f': ['zh-CN', 'zh-CN-XiaoxiaoNeural'], 'zh-m': ['zh-CN', 'zh-CN-YunxiNeural'],
  'en-f': ['en-US', 'en-US-AvaNeural'], 'en-m': ['en-US', 'en-US-AndrewNeural'],
};
const xmlEsc = (t) => t.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
async function speak(text, [lang, voice]) {
  const key = process.env.AZURE_SPEECH_KEY, region = process.env.AZURE_SPEECH_REGION || 'eastus';
  if (!key) throw new Error('AZURE_SPEECH_KEY is missing in .env');
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${voice}"><prosody rate="-5%">${xmlEsc(text)}</prosody></voice></speak>`;
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST', body: ssml, signal: AbortSignal.timeout(30e3),
      headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/ssml+xml', 'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3', 'User-Agent': 'ekg-explainer' },
    });
    if (r.status === 429 && attempt < 2) { await sleep(3000); continue; } // free tier: about 20 requests a minute
    if (!r.ok) throw new Error(`Azure voice error ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
}

let lastSeen = Date.now();
if (!process.env.RENDER_EXTERNAL_HOSTNAME) setInterval(() => { if (Date.now() - lastSeen > 15 * 60e3) process.exit(0); }, 60e3); // auto-quit when idle: local only, not on Render
const json = (res, code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)); };

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://${HOST}:${PORT}`);
    if (![`${HOST}:${PORT}`, `localhost:${PORT}`, process.env.RENDER_EXTERNAL_HOSTNAME].includes(req.headers.host)) return json(res, 403, { error: 'bad host' });
    if (u.pathname === '/api/alive') { res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end(HERE + '/'); }
    if (u.pathname === '/' || u.pathname === '/index.html') {
      lastSeen = Date.now();
      let html;
      try { html = (await fs.readFile(path.join(HERE, 'public/index.html'), 'utf8')).replace('__TOKEN__', TOKEN); }
      catch { res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<p style="font:16px -apple-system;padding:30px">The app was moved — please open it again. · 应用已被移动，请重新打开。</p>'); setTimeout(() => process.exit(0), 200); return; } // files gone (app moved or deleted): step aside
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(html);
    }
    if (req.method === 'GET' && u.pathname === '/ekg-devices.html') {
      try { const data = await fs.readFile(path.join(HERE, 'public/ekg-devices.html')); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }); return res.end(data); }
      catch { return json(res, 404, { error: 'unknown' }); }
    }
    if (req.method === 'GET' && u.pathname === '/heart-lab-tests.html') {
      try { const data = await fs.readFile(path.join(HERE, 'public/heart-lab-tests.html')); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' }); return res.end(data); }
      catch { return json(res, 404, { error: 'unknown' }); }
    }
    if (req.method === 'GET' && (u.pathname.startsWith('/results/') || u.pathname.startsWith('/voice-samples/'))) {
      const name = decodeURIComponent(u.pathname.split('/').pop());
      if (!/^[\w.()\-一-鿿 ]+\.(jpe?g|png|webp|mp3)$/i.test(name)) return json(res, 404, { error: 'unknown' });
      const dir = u.pathname.startsWith('/results/') ? 'results' : 'voice-samples';
      try {
        const data = await fs.readFile(path.join(HERE, dir, name));
        const type = /\.mp3$/i.test(name) ? 'audio/mpeg' : /\.png$/i.test(name) ? 'image/png' : /\.webp$/i.test(name) ? 'image/webp' : 'image/jpeg';
        res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' }); return res.end(data);
      } catch { return json(res, 404, { error: 'unknown' }); }
    }
    if (req.headers['x-token'] !== TOKEN) return json(res, 403, { error: 'reload' });
    lastSeen = Date.now();
    if (u.pathname === '/api/ping') return json(res, 200, { ok: true, key: Boolean(process.env.GEMINI_API_KEY) });
    if (u.pathname === '/api/explain' && req.method === 'POST') {
      let s = ''; for await (const c of req) { s += c; if (s.length > 28e6) return json(res, 413, { error: 'Files too big (max about 20 MB in all) · 文件太大' }); }
      const b = JSON.parse(s);
      const files = (b.files || []).slice(0, 6).map((f) => {
        const ext = String(f.name || '').split('.').pop().toLowerCase();
        return { mime: MIME[ext] || (/^(image\/|application\/pdf)/.test(f.mime) ? f.mime : null), data: String(f.data || '') };
      });
      if (!files.length || files.some((f) => !f.mime || !f.data)) return json(res, 400, { error: 'Please choose PDF or picture files · 请选择 PDF 或图片' });
      return json(res, 200, await explain(files, b.lang === 'en' ? 'en' : 'zh'));
    }
    if (u.pathname === '/api/tts' && req.method === 'POST') {
      let s = ''; for await (const c of req) { s += c; if (s.length > 20000) return json(res, 413, { error: 'too long' }); }
      const b = JSON.parse(s), text = String(b.text || '').trim().slice(0, 1500);
      const voice = VOICES[b.voice] ? b.voice : 'zh-f';
      if (!text) return json(res, 400, { error: 'no text' });
      const audio = await speak(text, VOICES[voice]);
      res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' }); return res.end(audio);
    }
    json(res, 404, { error: 'unknown' });
  } catch (e) { if (!res.headersSent) json(res, 500, { error: e.message }); }
}).listen(PORT, HOST, () => console.log(`EKG Report Explainer on http://${HOST}:${PORT}`));
