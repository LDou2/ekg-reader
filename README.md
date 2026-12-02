# 心电图报告解读 · EKG Report Explainer

A Mac app that explains, in plain words, what is **printed** on an EKG/ECG report (PDF or photo, including Apple Watch ECG PDFs and iPhone HEIC photos), to help prepare for a doctor visit. **Not for diagnosis**: a warning banner sits at the top of the app.

- **App:** `心电图报告解读 EKG Explainer.app` on the Desktop, in ~/Applications and here. Opens in its own Chrome window.
- **Language:** the button at the top right switches the whole page (warning, buttons, results, read-aloud) between 中文 and English; each language's reading is kept, so switching back is instant.
- **Steps:** choose or drag the report (up to 6 files) → tick "I understand" → 🔎 Explain (about 20–40 s).
- **Result:** overview; ⚑ *Worth noting (for reference only)*: printed values clearly outside the general range and printed abnormal statements; measurements table; printed statements (machine-generated ones marked); terms; questions for the doctor (untick to leave out of the printout); "My notes" (symptoms, medicines, own questions; kept on this Mac).
- **📐 AI estimates:** for values NOT on the original EKG (heart rate, PR, QRS, QT/QTc), the AI estimates them from the tracing, shown with the statement "calculated/evaluated by AI for reference ONLY, not for any degree of diagnostic use". Never compared with normal ranges or used in "Worth noting"; no clear beats (e.g. VF) → no estimate; never shown as high confidence. Tested on 11 educational EKGs (results/): heart rate can be off by 10–20 bpm on 12-lead pictures.
- **No printed interpretation →** an amber notice says the app does not check the tracing, so no warning ≠ normal.
- **🖨️ Print / Save as PDF** makes a visit sheet (with the warning). **🔊 Read aloud** uses Azure neural voices (中文 Xiaoxiao/Yunxi, English Ava/Andrew; 女声/男声 choice), same Azure key as the weather apps; falls back to the Mac voice if Azure fails.

## Safety design
- The Gemini prompt only allows explaining printed text and numbers: no reading of the tracing, no own findings, no treatment advice. "Worth noting" is limited to what the report itself prints. Printed urgent words (e.g. "acute", "STEMI") show a red "contact your doctor / call 911" box.
- Privacy: the file is sent to Google Gemini (key in `.env`); the prompt forbids repeating name, ID or date of birth. Nothing is stored.

## Files
- `server.mjs`: local server on `127.0.0.1:5300` (per-run token; stops 15 min after the window closes). Prompt and schema are here.
- `public/index.html`: the page. `.env`: `GEMINI_API_KEY` (same key as PhotoOCR; never upload).
- After changes: copy `server.mjs`, `.env` and `public/` into the app's `Contents/Resources/` (each copy) and run `codesign --force --deep -s - "<app>"`.
- Develop: launch.json name `ekg-reader`. Log: `~/Library/Logs/EKG Report Explainer.log`.
