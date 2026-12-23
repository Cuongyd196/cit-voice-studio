# CIT Voice Studio - API & AI Agent Integration Guide

> **App version**: `1.1.0` (OpenAPI uses the same version as the app)
> **Default address**: `http://127.0.0.1:8001` (or `http://localhost:8001`)  
> **Vietnamese version**: `/cit-voice-studio.md`  
> **Purpose**: A complete API reference with sample code, so an **AI agent** (Cursor, Claude, ChatGPT, LangChain, AutoGen, CrewAI, Open WebUI, Dify...) or a developer can integrate without any other documentation.

---

## 1. Overview

**CIT Voice Studio** turns text into speech offline, on the user's own computer. It supports:
- **Text-to-speech (TTS)** as a WAV stream. Latency depends on the model and the computer; Supertonic and Kokoro return audio chunk by chunk, not frame by frame like Turbo ONNX.
- **Sample rate**: 48 kHz (VieNeu-TTS v3 Turbo, ZeroTTS), 24 kHz (VieNeu-TTS v3 Nano, Bambu Breeze, Kokoro) or 44.1 kHz (Supertonic 3). For `/stream`, read the WAV header or `GET /health`; that endpoint does not return `X-Sample-Rate`. Endpoints that create a file return the `X-Sample-Rate` header, and the subtitle endpoint returns `sample_rate` in its JSON. Do not hard-code the sample rate.
- **Voices for other languages (since 1.0.3)**: the downloadable **Supertonic 3** model reads 31 languages (English, Japanese, Korean, French, German…) with 10 voices, `F1`-`F5` and `M1`-`M5`. The downloadable **Kokoro** model reads 8 languages (English, Spanish, French, Italian, Portuguese, Hindi; plus Japanese and Chinese once their packs are added) with native voices, and **does not read Vietnamese**. Section 3 explains the `language` parameter.
- **Emotion tags**: `[chuckle]`, `[clear throat]`, `[sigh]`.
- **Saved cloned voices**: in the app, the user records or imports a sample of their own voice, or one they have permission to use, and confirms their right to use it. The API can then use that voice through `voice_id`. There is no public API that clones from a file; voices and confirmations stay on the computer.
- **Multi-speaker conversations & podcasts**: turns by different speakers are joined automatically.
- **Pause tag `[pause 2s]`**: inserts a silence of an exact length, with every model.
- **Pronunciation dictionary**: how to read abbreviations and names, set by the user in the app (`KTX` → "ký túc xá"), is applied automatically to every speech API.
- **SRT subtitles**: audio plus subtitles timed sentence by sentence, for video editing.
- **CORS**: browsers may call from another origin. The headers with duration and sample rate are not exposed through CORS yet, so cross-origin JavaScript should read the sample rate from `/health` or the WAV header.
- **Calls from other computers (LAN)**: by default only the computer running the app can call the API. Once enabled in Settings, other computers can call the APIs in section 4, always with an API key (see section 4.0).

**Language of messages**: error text (`detail`), the `message` field of `/health` and some descriptions are in Vietnamese. Rely on HTTP status codes, `status`, `id` and language codes rather than on that text.

---

## 2. Built-in Voices

Always get the exact list from `GET /voices` (it includes the user's saved cloned voices). A `voice_id` is the **voice name**, and Vietnamese accents matter.

### VieNeu-TTS v3 Turbo (default, 48 kHz) - 25 voices

These voices read Vietnamese, including English words mixed into it.

| ID / Voice name | Gender | Vietnamese accent | Style |
| :--- | :--- | :--- | :--- |
| `Hải Đăng` *(default)* | Male | Northern | Natural |
| `Adam bựa` | Male | Northern | Natural |
| `Trúc Ly` | Female | Northern | Natural |
| `Thiện Minh` | Male | Northern | Storytelling |
| `Mai Anh` | Female | Northern | News |
| `Thùy Dung` | Female | Southern | News |
| `Thiền Tâm Đức` | Male | Northern | Storytelling |
| `Ngọc Huyền` | Female | Northern | Natural |
| `Quang Sơn` | Male | Central | Natural |
| `Ngọc Trân` | Female | Central | Natural |
| `Minh Đức` | Male | Northern | News |
| `Phạm Tuyên` | Male | Northern | Natural |
| `Thái Sơn` | Male | Southern | Storytelling |
| `Xuân Vĩnh` | Male | Northern | Natural |
| `Thanh Bình` | Male | Northern | Storytelling |
| `Ngọc Linh` | Female | Northern | Storytelling |
| `Đoan Trang` | Female | Northern | Natural |
| `Thục Đoan` | Female | Southern | Storytelling |
| `Minh Triết` | Male | Southern | News |
| `Mỹ Duyên` | Female | Southern | Audiobook |
| `Quỳnh Anh` | Female | Northern | Audiobook |
| `Đức Trí` | Male | Southern | Audiobook |
| `Kim Thanh` | Female | Southern | Audiobook |
| `Adam` | Male | Southern | Natural |
| `Quốc Tuấn` | Male | Northern | Natural |

Old names still work and map to the new voices: `Minh Quân`, `Minh Quân Pro` → `Hải Đăng`; `Anh Khôi` → `Thiện Minh`; `Mạnh Dũng` → `Quốc Tuấn`.

### VieNeu-TTS v3 Nano (24 kHz) - 11 voices

`Minh Quân` *(default)*, `Anh Khôi`, `Mạnh Dũng`, `Hữu Quân`, `Đức Trí`, `Adam` (male) · `Trúc Ly`, `Mai Anh`, `Xuân Tiên`, `Ái Hân`, `Mỹ Duyên` (female).

### ZeroTTS (48 kHz, Vietnamese) - 8 voices

`Quang Minh` *(default)*, `Gia Huy`, `Hữu Đức`, `Tiến Đạt` (male) · `Mai Chi`, `Bảo Trang`, `Kim Oanh`, `Hà My` (female). Downloaded in the app. No voice cloning and no emotion tags (tags are ignored, not read aloud).

### Bambu Breeze (24 kHz, Vietnamese and 8 other languages) - 10 voices

`An Nhiên` *(default)*, `Bảo Ngọc`, `Khánh Linh` (female, Northern) · `Tường Vy` (female, Southern) · `Nhật Minh`, `Hoàng Long`, `Gia Huy`, `Thanh Phong` (male, Northern) · `Anh Khoa`, `Tuấn Kiệt` (male, Southern). `voice_id` also accepts the original code (`vi_nu2_bac`). Downloaded in the app. Every voice reads Vietnamese and English, plus Chinese, Japanese, Spanish, French, Italian, Portuguese and Hindi if the user has added the language pack; foreign languages keep a Vietnamese accent. No voice cloning and no emotion tags (tags are ignored, not read aloud). The same text and voice always give the same audio, so `seed` has no effect.

### Supertonic 3 (44.1 kHz, other languages) - 10 voices

`F1` *(default)*, `F2`, `F3`, `F4`, `F5` (female) · `M1`, `M2`, `M3`, `M4`, `M5` (male). Every voice can read every language of the model. This model **does not clone voices**. The user must download it in the app (Settings → AI models) and switch to it; the VieNeu voices above then return a `400` error.

### Kokoro-82M (24 kHz, other languages) - 41 voices (54 with Japanese and Chinese)

A model downloaded in the app (a CPU build and an NVIDIA GPU build) for **non-Vietnamese** text: English (US, UK), Spanish, French, Italian, Portuguese and Hindi, plus Japanese and Chinese if the user added those language packs. Each voice was trained for one language, given by its `language` field in `GET /voices` (`en`, `es`, `fr`, `it`, `pt`, `hi`, `ja`, `zh`). The default voice is `Heart` (US English). `voice_id` accepts the display name (`Heart`, `Siwis (FR)`, `Alpha (JA)`) or Kokoro's original code (`af_heart`). This model **does not clone voices** and has no emotion tags.

- Each voice **always reads in its own language**; Kokoro **ignores** `language` (a valid code is still accepted without error). To read a language, pick a voice of that language. A conversation mixing voices of several languages under a single `language` is therefore still read correctly turn by turn. Exception: text in a script that the voice's language cannot read (kana → Japanese, Chinese characters → Chinese, Devanagari → Hindi) is read according to the script, if that language is installed; Japanese voices read Chinese characters as Japanese.
- Vietnamese text is rejected with a `400` error (Kokoro cannot read Vietnamese and would produce wrong audio). The server decides by proportion: if at least 1/4 of the lowercase words contain letters found only in Vietnamese (ă, đ, ơ, ư, ạ, ố…), the text counts as Vietnamese. Vietnamese names inside a foreign sentence ("We flew from Hà Nội to Đà Nẵng.") are fine.
- Pause tags (`[pause 1s]`) still work; emotion tags are ignored; the pronunciation dictionary is not applied (see section 3).

If `voice_id` is left out, the server uses the default voice of the running model, which is also the **first** voice in `GET /voices`. A `voice_id` the running model does not have → a `400` error (returned at once, before any speech; for `/api/tts/conversation` the error names the speaker of the wrong turn).

---

## 3. Input Text

### Language (`language`) - multilingual models only

The speech endpoints (`/stream`, `/api/tts/generate`, `/api/tts/generate-with-subtitles`, `/api/tts/conversation`) also accept `language` *(string, optional)*: a language code such as `"en"`, `"ja"`, `"ko"`, `"fr"`, `"de"`, `"vi"`… The codes of the running model are listed in `languages` of `GET /health` (empty for VieNeu).

- Left out: Supertonic guesses from the text - Vietnamese accents → `vi`, Japanese script → `ja`, Korean script → `ko`, anything else → `en`. For French, German, Spanish and so on, **send `language`**.
- Bambu Breeze, when left out: detects each sentence as Vietnamese, English, Chinese, Japanese or Hindi. For `es`, `fr`, `it` and `pt`, **send `language`**. Text written mostly in Chinese, Japanese or Hindi script without the pack installed → a `400` error; a few such characters inside a Vietnamese sentence are skipped.
- Kokoro **always** reads in the voice's language and ignores `language` (section 2); the code you send must still be listed in `/health`.
- VieNeu models (Vietnamese with English words) **ignore** this parameter, so software that always sends `language` keeps working when the user switches models.
- A code that is not in the running model's list → a `400` error.
- Vietnamese sounds best on VieNeu; use Supertonic and Kokoro for other languages. Kokoro has no `vi` code: sending Vietnamese text while Kokoro is running → a `400` error.

### Emotion tags

Supported by **VieNeu-TTS-v3-Turbo**. Supertonic 3 has its own tags: `<laugh>`, `<breath>`, `<sigh>`. Kokoro has no emotion tags: all of them are ignored (not read aloud). Emotion tags do not appear in SRT subtitles. For VieNeu v3 Turbo:
- `[chuckle]` (or `[cười]`): a natural laugh.
- `[clear throat]` (or `[hắng giọng]`): clearing the throat, before speaking or for a solemn break.
- `[sigh]` (or `[thở dài]`): a sigh, thoughtful or slightly disappointed.

*Example*: `"Xin chào cả nhà! Hôm nay tôi có tin rất vui. [chuckle] Dự án đã hoàn thành!"`

### Pause tag `[pause 2s]` - a silence of an exact length

Works with **every model** and every speech endpoint (`/stream`, `/api/tts/generate`, `/api/tts/generate-with-subtitles`, and inside each turn of `/api/tts/conversation`). The server splits the text at the tag, reads each part and inserts exactly that many seconds of silence; the tag is never read aloud.

- Syntax: `[pause 2s]`, `[pause 1.5s]`, `[pause 500ms]`, `[pause 2]` (no unit = seconds), `[pause]` = 1 second. The Vietnamese form `[nghỉ 2s]` works too.
- At most **10 seconds** per tag; consecutive tags add up. A malformed tag (`[pause abc]`) is ignored.
- `speed` only changes the speech, it does not stretch pauses.
- Text with only pause tags and no words → a `400` error.
- The part before a tag is read as a sentence of its own, so a very short part (1–2 words) may sound clipped.

*Example*: `"Generative AI [pause 2s] is changing every industry."`

### Pronunciation dictionary

The user sets how to read abbreviations and names in the app (the **Dictionary** button in the text editor), for example `KTX` → "ký túc xá". The server applies it to `/stream`, `/api/tts/generate`, `/api/tts/generate-with-subtitles` and `/api/tts/conversation` - callers do not need to send anything. Only whole words are replaced, case-sensitive by default. The dictionary applies to every model that can read Vietnamese, including Supertonic 3 (for example `CIT` → `C I T`, or `Nguyễn` → `Nwin` when reading English); one dictionary is shared by all languages. Kokoro does not read Vietnamese, so the dictionary (written for Vietnamese reading) is **not applied** while Kokoro is running.

### Labelling AI-generated content

All audio returned by the API is an AI-generated voice (Vietnam's Law on Artificial Intelligence 134/2025, Article 11). The server marks it in a machine-readable form:

- Every audio response has the header **`X-AI-Generated: true`**.
- WAV/MP3 files from `/api/tts/*` carry an `AI-generated` tag in their metadata (WAV: LIST/INFO, MP3: ID3). **Do not remove this tag** in later processing.
- The `/stream` output has **no** tag in the file (the 44-byte WAV header is kept so older clients do not break). If you save the stream to a file, your software must add the tag or a label itself.

When you play or publish the audio to other people, the calling software (the deployer) must let listeners know it is an AI voice, for example with a line such as **"This voice was generated by AI"** in the interface, title or description. In a chatbot or voice assistant, tell users they are hearing an AI voice.

---

## 4. Endpoints

### 4.0. Authentication - Only for Calls From Other Computers

- **Same computer** as the app (`127.0.0.1` / `localhost`): **no key needed**, call it directly as in the examples below.
- **Another computer on the LAN**: on the computer running the app, open **Settings → Network (LAN) → Let other computers use the API**, turn it on, then **close and reopen the app** (the first time, Windows asks for firewall permission: choose *Allow* for *Private* networks). Settings shows the address (`http://192.168.x.x:8001`) and the API key.
- Send the key in the header `X-API-Key: <key>` or `Authorization: Bearer <key>`. An `<audio src="...">` tag cannot send headers, so add `&api_key=<key>` to the `GET /stream` URL.
- Requests through a proxy or tunnel (ngrok, Cloudflare Tunnel, nginx...) also count as another computer and need the key, even if the proxy runs on the same computer.
- Other computers can **only** call the APIs in section 4 and the documentation (`/docs`, `/openapi.json`, `/openapi.en.json`, `/cit-voice-studio.md`, `/cit-voice-studio.en.md`). Any other path returns `404`.
- To try the API on the `/docs` page (Swagger) from another computer: click **Authorize** and paste the key into the `ApiKey` box.
- The key travels over unencrypted HTTP: use it only on a trusted network. To reach it from the Internet, use an HTTPS tunnel rather than opening a router port.

```bash
curl.exe -H "X-API-Key: cit_xxxxxxxx" http://192.168.1.5:8001/health
```

This document lists only the APIs meant for **other software to create speech**. The remaining APIs (history, model management, settings, pronunciation dictionary, saving cloned voices, reading files...) serve CIT Voice Studio's own interface, may change between versions and should not be used from outside.

### 4.1. Server Status - `GET /health`
Checks the connection, the model loading state, the hardware (CPU/GPU) and the sample rate.

- **URL**: `http://127.0.0.1:8001/health`
- **Method**: `GET`
- **Response `200 OK` (JSON)**:
```json
{
  "status": "ok",
  "engine": "VieNeu-TTS-v3-Turbo (int8)",
  "sample_rate": 48000,
  "precision": "int8",
  "device": "cpu",
  "backend": "onnx",
  "message": "Sẵn sàng",
  "languages": [],
  "supports_cloning": true,
  "supports_emotions": true
}
```

`message` is in Vietnamese ("Sẵn sàng" means "Ready"). `languages`: the codes accepted by the `language` parameter (e.g. `[{"code": "en", "name": "Tiếng Anh"}, …]` while Supertonic 3, Kokoro or Bambu Breeze is running), empty for VieNeu. `primary_language`: `"vi"` for Bambu Breeze (a Vietnamese model that also reads other languages), otherwise `null`. If the list contains `vi`, the model reads Vietnamese; Kokoro does not have it. `supports_emotions`: whether the model understands emotion tags (Kokoro: `false`). `supports_cloning`: the model can create voices in the app; this **does not mean there is an API that accepts a sample file**. Use the model information only when `status` is `ok`; while a model is loading it may not describe the new model yet.

---

### 4.2. List Voices - `GET /voices`
Returns every available voice (built-in voices and the user's cloned voices).

- **URL**: `http://127.0.0.1:8001/voices`
- **Method**: `GET`
- **Response `200 OK` (JSON array)**:
```json
[
  {
    "id": "Minh Đức",
    "name": "Minh Đức",
    "gender": "male",
    "region": "North",
    "description": "Nam · Bắc · Phong cách tin tức · 48 kHz",
    "isCloned": false
  }
]
```

`description` is in Vietnamese. Kokoro voices also have `"language"` (e.g. `"en"`, `"fr"`): the language the voice was trained for; their `region` is `null`.

---

### 4.3. Real-time Streaming TTS - `GET /stream` or `POST /stream`
The best choice for chatbots, voice assistants and interactive voice apps.
Returns audio as **chunked WAV**: the first 44 bytes are the WAV header, and the following chunks are PCM16 data sent as soon as the GPU/CPU has computed them.

#### A. With `GET`:
- **URL**: `http://127.0.0.1:8001/stream?text=Hello+everyone`
- **Query parameters**:
  - `text` *(string, required)*: the text to read.
  - `voice_id` *(string, optional)*: voice name (left out = the model's default voice, see section 2).
  - `language` *(string, optional)*: a code from `/health` for Supertonic and Bambu Breeze, e.g. `en`, `ja`; Kokoro reads in the voice's language, VieNeu ignores it.
- **Response**: `audio/wav` (streaming chunks)

#### B. With `POST`:
- **URL**: `http://127.0.0.1:8001/stream`
- **Headers**: `Content-Type: application/json`
- **Request body (JSON)**:
```json
{
  "text": "Hello everyone, this is a real-time audio stream."
}
```

GET and POST `/stream` accept only `text`, `voice_id` and `language`; not `speed`, `temperature`, `seed` or `use_pronunciation_dict`. The pronunciation dictionary is always applied. The WAV length in the header is a streaming placeholder; do not use it to compute the final duration. The response has the header `X-AI-Generated: true`; the stream carries no AI tag in the file (see "Labelling AI-generated content").

---

### 4.4. Generate a Complete Audio File - `POST /api/tts/generate`
Creates a complete audio file, with control over speed, randomness and format.

- **URL**: `http://127.0.0.1:8001/api/tts/generate`
- **Headers**: `Content-Type: application/json`
- **Request body (JSON)**:
```json
{
  "text": "CIT Voice Studio turns your text into speech.",
  "speed": 1.0,
  "temperature": 0.8,
  "silence_duration": 0.2,
  "format": "wav",
  "use_pronunciation_dict": true
}
```
*Parameters* (`voice_id` is optional, as in section 4.3):
- `speed` *(float, default 1.0)*: speed factor, must be greater than 0; `0.75`–`1.5` recommended. Changes only the speech and does not stretch `[pause Ns]` tags. The API does not enforce this range.
- `temperature` *(float, default 0.8)*: randomness of VieNeu v3 Turbo; the app offers `0.1`–`1.5`. Nano, Supertonic and Kokoro ignore it.
- `silence_duration` *(float, default 0.2)*: accepted, but **currently has no effect** on this endpoint. To insert a pause, put a `[pause 2s]` tag in `text`.
- `format` *(string, default "wav")*: `"wav"` or `"mp3"`. If MP3 cannot be encoded, `/generate` returns WAV; always check `Content-Type` before choosing a file extension.
- `use_pronunciation_dict` *(bool, default true)*: apply the pronunciation dictionary set in the app (see section 3). Use `false` if your software already replaced abbreviations before sending - replacing twice may be read wrong.
- `seed` *(int, optional)*: fixes the randomness so the same text, voice, model, settings and environment are read the same way. Works with Supertonic; it does not make the voice better. Files are not guaranteed to be identical byte for byte across versions or devices. Also accepted by `/api/tts/generate-with-subtitles` and `/api/tts/conversation`; not by `/stream`.
- `language` *(string, optional)*: a language code as in section 3, e.g. `en` to have Supertonic read English.

> **Batch generation**: there is no separate endpoint. Call `/api/tts/generate` for each item in turn (the server handles one request at a time, so parallel calls are not faster). The app's "Batch generation" tab does exactly this.

- **Response headers**:
  - `X-Duration-Seconds`: audio length (seconds).
  - `X-Elapsed-Seconds`: time taken to generate it (seconds).
  - `X-RTF`: real-time factor (below 1 means faster than real time).
  - `X-Sample-Rate`: sample rate (48000, 24000 or 44100 depending on the model).
- **Response body**: binary audio data (`audio/wav` or `audio/mpeg`).

---

### 4.5. Generate Audio With SRT Subtitles - `POST /api/tts/generate-with-subtitles`
Same as `/api/tts/generate` (same request body), but returns **JSON** with the audio and `.srt` subtitles for video editing.

The server reads **sentence by sentence** (merging very short ones) and measures the real audio length of each, so timings are accurate at sentence level. Subtitles show the **original text** (`KTX`, not the dictionary reading "ký túc xá") without emotion or pause tags; long sentences are split into several cues (at most 2 lines × ~42 characters).

- **Response `200 OK` (JSON)**:
```json
{
  "audio_base64": "UklGRi...",
  "format": "wav",
  "sample_rate": 48000,
  "duration_seconds": 4.21,
  "elapsed_seconds": 2.05,
  "rtf": 0.487,
  "srt": "1\n00:00:00,000 --> 00:00:02,180\nWelcome to our first lesson.\n",
  "cues": [{ "start": 0.0, "end": 2.18, "text": "Welcome to our first lesson." }]
}
```
*Note*: `audio_base64` is the base64-encoded WAV/MP3 file; its real type is in `format`. Save `srt` as an `.srt` file with the **same name** as the audio file so video editors pair them automatically. Slightly slower than `/api/tts/generate` because each sentence is read separately.

---

### 4.6. Using Cloned Voices
The public API **does not accept voice sample files** (`POST /api/tts/clone` was removed in 1.0.2).
Create the voice in the app's **Voice cloning** tab, with a microphone (read anything, 3–8 seconds
recommended) or by importing an MP3. Neither needs ASR. Before saving, the user confirms that the
voice is their own or that its owner allowed it to be cloned and used. The confirmation, its time,
the sample source and the terms version are stored with the voice on the computer; deleting the
voice deletes the confirmation. This is not identity verification. The speech endpoints can then
use the saved voice through `voice_id` (the voice name, see `GET /voices`).

A saved voice belongs to the model that supports it; call `/voices` again after the model changes.
Supertonic 3, Kokoro, ZeroTTS and Bambu Breeze cannot create or use VieNeu cloned voices. The app's voice-creation routes are internal and not meant for integrations; `/api/tts/clone` and `/api/tts/clone-to-history` no longer work.

---

### 4.7. Podcasts & Multi-speaker Conversations - `POST /api/tts/conversation`
Reads each turn with its own speaker's voice and joins them into a single audio file.

- **URL**: `http://127.0.0.1:8001/api/tts/conversation`
- **Headers**: `Content-Type: application/json`
- **Request body (JSON)** - the voices in this example need the Kokoro model:
```json
{
  "turns": [
    {
      "speaker": "Host",
      "text": "Welcome to the CIT Voice Studio podcast!",
      "voice_id": "af_heart"
    },
    {
      "speaker": "Guest",
      "text": "Thank you, I am glad to be here.",
      "voice_id": "am_michael"
    }
  ],
  "silence_duration": 0.4,
  "speed": 1.0,
  "format": "wav"
}
```
- `seed` *(int, optional)*: as in section 4.4.
- You can send `script` instead of `turns`: one line per turn, like `[Host]: Hello`, with a `speaker_mapping` such as `{"Host": "af_heart"}`. If `script` has content, it takes priority over `turns`.
- Voice priority: `turns[].voice_id` → `speaker_mapping` → the model's default voice.
- `silence_duration`: pause between turns, 0.4 seconds by default, at least 0.05 seconds in practice. Unlike the parameter of the same name in `/generate`, it does have an effect here.
- `temperature`, `speed`, `format`, `language`: as in section 4.4; `language` applies to all turns. The pronunciation dictionary is always on; this endpoint has no `use_pronunciation_dict` flag.
- Response headers: `X-Duration-Seconds`, `X-Elapsed-Seconds`, `X-Turns-Count`, `X-Sample-Rate`; no `X-RTF`.
- If MP3 cannot be encoded, WAV is returned; check the actual `Content-Type` as with `/generate`.
- **Response**: one audio file with the whole conversation.

---

## 5. Integration Guide for Developers & AI Agents

### 5.1. Basic cURL Examples

#### Generate speech and save it as `speech.wav`:
```bash
curl -X POST "http://127.0.0.1:8001/api/tts/generate" \
     -H "Content-Type: application/json" \
     -d '{"text": "Hello! This is a voice from CIT Voice Studio."}' \
     --output speech.wav
```

#### Listen to the stream directly:
```bash
curl "http://127.0.0.1:8001/stream?text=Hello+everyone" | ffplay -nodisp -autoexit -
```

#### Call from another computer on the LAN (key required - see section 4.0):
Replace the IP address and the key with the values shown in **Settings → Network (LAN)**.

Windows *cmd* (run `chcp 65001` first if your text has accents; on Linux/macOS use `curl` instead of `curl.exe`):
```bash
curl.exe -X POST "http://192.168.1.5:8001/api/tts/generate" -H "X-API-Key: cit_xxxxxxxx" -H "Content-Type: application/json" -d "{\"text\": \"Hello from another computer\"}" --output speech.wav
```

*PowerShell* (sends the body as UTF-8 so accents are kept):
```powershell
Invoke-WebRequest -Uri "http://192.168.1.5:8001/api/tts/generate" -Method Post -Headers @{ "X-API-Key" = "cit_xxxxxxxx" } -ContentType "application/json; charset=utf-8" -Body ([Text.Encoding]::UTF8.GetBytes('{"text": "Hello from another computer"}')) -OutFile speech.wav
```

---

### 5.2. Complete Python Client

```python
import requests
from pathlib import Path

class CitVoiceStudio:
    def __init__(self, base_url: str = "http://127.0.0.1:8001", api_key: str | None = None):
        """api_key: only needed when calling from another computer (see the app's Settings)."""
        self.base_url = base_url.rstrip("/")
        self.http = requests.Session()
        if api_key:
            self.http.headers["X-API-Key"] = api_key

    def check_health(self) -> dict:
        """Check the server and the running model."""
        res = self.http.get(f"{self.base_url}/health", timeout=5)
        res.raise_for_status()
        return res.json()

    def get_voices(self) -> list:
        """List all voices."""
        res = self.http.get(f"{self.base_url}/voices", timeout=5)
        res.raise_for_status()
        return res.json()

    def speak(self, text: str, voice_id: str | None = None, speed: float = 1.0, out_path: str = "output.wav", language: str | None = None) -> str:
        """Generate a complete speech file."""
        payload = {
            "text": text,
            "voice_id": voice_id,
            "speed": speed,
            "format": "wav",
            "language": language,
        }
        res = self.http.post(f"{self.base_url}/api/tts/generate", json=payload, timeout=(5, 1800))
        res.raise_for_status()
        Path(out_path).write_bytes(res.content)
        print(f"Saved: {out_path} (RTF: {res.headers.get('X-RTF')})")
        return out_path

# --- Usage ---
if __name__ == "__main__":
    client = CitVoiceStudio()  # same computer: no key needed
    # Another computer: client = CitVoiceStudio("http://192.168.1.5:8001", api_key="cit_xxxxxxxx")
    health = client.check_health()
    if health["status"] != "ok":
        raise SystemExit(f"The model is not ready: {health.get('message', '')}")
    print("Voices of the running model:", client.get_voices())
    client.speak("Hello everyone, CIT Voice Studio is ready!")
```

---

### 5.3. JavaScript / TypeScript Sample (Node.js or Browser)

```typescript
export class CitVoiceStudioClient {
  /** apiKey: only needed when calling from another computer (see the app's Settings). */
  constructor(
    private baseUrl: string = "http://127.0.0.1:8001",
    private apiKey?: string
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return this.apiKey ? { ...extra, "X-API-Key": this.apiKey } : extra;
  }

  async getVoices() {
    const res = await fetch(`${this.baseUrl}/voices`, { headers: this.headers() });
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    return await res.json();
  }

  async generateSpeech(text: string, voiceId?: string, speed: number = 1.0, language?: string): Promise<Blob> {
    const res = await fetch(`${this.baseUrl}/api/tts/generate`, {
      method: "POST",
      headers: this.headers({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        text,
        voice_id: voiceId,
        speed,
        format: "wav",
        language,
      }),
    });
    if (!res.ok) throw new Error(`Speech generation failed: ${res.statusText}`);
    return await res.blob();
  }

  /** For <audio src>: that tag cannot send headers, so the key goes in the URL. */
  getStreamUrl(text: string, voiceId?: string, language?: string): string {
    const params = new URLSearchParams({ text });
    if (voiceId) params.set("voice_id", voiceId);
    if (language) params.set("language", language);
    if (this.apiKey) params.set("api_key", this.apiKey);
    return `${this.baseUrl}/stream?${params.toString()}`;
  }
}
```

---

### 5.4. AI Agent Frameworks (LangChain / Dify / Function Calling)

A JSON Schema tool definition for large language models (the wrapper differs by provider; Anthropic calls `parameters` `input_schema`):

```json
{
  "name": "generate_speech",
  "description": "Convert text to natural speech through the local CIT Voice Studio API.",
  "parameters": {
    "type": "object",
    "properties": {
      "text": {
        "type": "string",
        "description": "The text to read. May contain pause tags such as [pause 1s]; with VieNeu v3 Turbo also [chuckle], [clear throat], [sigh]."
      },
      "voice_id": {
        "type": "string",
        "description": "An id from GET /voices of the running model. Leave out for the default voice; do not hard-code VieNeu voices while another model is running."
      },
      "language": {
        "type": "string",
        "description": "A language code from GET /health, for Supertonic, e.g. en, ja, fr."
      },
      "speed": {
        "type": "number",
        "description": "Speech speed from 0.75 to 1.5, default 1.0."
      }
    },
    "required": ["text"]
  }
}
```

---

## 6. Troubleshooting

1. **`503` error (model not loaded)**:
   - *Cause*: the server has just started or is loading a model.
   - *Fix*: poll `GET /health` until `"status": "ok"`, then send the TTS request.

2. **`400` error: voice not found** ("Không có giọng '...' trong mô hình đang chạy"):
   - *Cause*: the `voice_id` does not match any voice from `GET /voices`.
   - *Fix*: call `GET /voices` for the exact names (Unicode, with Vietnamese accents).

3. **`Failed to fetch` or `Connection refused`**:
   - *Cause*: CIT Voice Studio is not open, or the backend is running on another port.
   - *Fix*: make sure the app is open, and open `http://127.0.0.1:8001/health` to check the port. If a call from another computer is refused: check that access from other computers is on, that the app was reopened afterwards, and that Windows Firewall allows it.

4. **`401` / `403` / `404` when calling from another computer** (see section 4.0):
   - `401`: missing or wrong API key - get the key again in Settings (it changes when *New key* is clicked).
   - `403`: access from other computers is turned off.
   - `404`: the path is not one of the public APIs.

5. **`400` error "Mô hình đang dùng (Kokoro) không đọc được tiếng Việt"** (Kokoro cannot read Vietnamese):
   - *Cause*: the app is running the Kokoro model and the text sent is Vietnamese.
   - *Fix*: in the app, go to **Settings → AI models** and switch back to VieNeu-TTS v3 Turbo. Callers can check first with `GET /health`: if `languages` is empty or contains `vi`, the model reads Vietnamese.

---

*Written for CIT Voice Studio 1.1.0. Check `/openapi.en.json` of the running app for its version and parameters.*
