"""Tài liệu API bằng tiếng Anh: /openapi.en.json và trang /docs theo ngôn ngữ.

Bản gốc tiếng Việt nằm ngay trong mã (docstring, Field) và vẫn là /openapi.json. Ở đây
chỉ có bản dịch, tra theo vị trí trong OpenAPI. Thêm hay đổi mô tả tiếng Việt thì sửa
bản dịch theo; tests/test_public_api_docs.py báo nếu còn sót câu tiếng Việt.
"""
from __future__ import annotations

from typing import Any, Literal, Optional

from fastapi import APIRouter, FastAPI
from fastapi.openapi.docs import get_swagger_ui_html

_LANGUAGE = ("Language code from GET /health, for Supertonic; leave out to guess from the text. "
             "Kokoro always reads in the voice's language, VieNeu ignores it.")

ENGLISH = {
    "info.description": """
### 🤖 API Guide for AI Agents & Developers

CIT Voice Studio generates speech on the user's own computer. The public API covers:
- **WAV/MP3 audio**, a WAV PCM16 stream, and audio with SRT subtitles.
- **The running model**: VieNeu v3 Turbo (48 kHz), v3 Nano (24 kHz), ZeroTTS (48 kHz), Bambu Breeze (24 kHz), Supertonic 3 (44.1 kHz, 31 languages) or Kokoro (24 kHz, 8 languages, no Vietnamese). Check `/health` and get voices from `/voices`; do not hard-code voices or sample rates.
- **Saved cloned voices** through `voice_id`. Create a voice in the **Voice cloning** tab with a microphone or an audio file and a confirmation of your right to use it; voices and confirmations stay on the computer. There is no public API that clones from a file (`/api/tts/clone` was removed). Supertonic 3, Kokoro, ZeroTTS and Bambu Breeze have built-in voices only.
- **Emotions**: VieNeu v3 Turbo uses `[chuckle]`, `[clear throat]`, `[sigh]`; Supertonic uses `<laugh>`, `<breath>`, `<sigh>`; Kokoro, ZeroTTS and Bambu Breeze have no emotion tags. The pause tag `[pause 2s]` works with every model.
- **Conversations & podcasts**: turns by several speakers are joined automatically.

Request speech only when `/health` returns `status: "ok"`. `/stream` returns data progressively; latency depends on the model and the computer, and Supertonic and Kokoro return it in chunks. While Kokoro is running, Vietnamese text is rejected (400). The APIs for managing models, creating/deleting voices and history are internal and not offered to other software. Error messages are in Vietnamese: rely on the HTTP status code.

🔑 **Calls from another computer** (once enabled in the app's Settings): send the header `X-API-Key: <key>`. No key is needed on the same computer.

---
📥 **[Download cit-voice-studio.en.md](/cit-voice-studio.en.md?download=1)** *(to feed to Cursor, Claude, ChatGPT, AutoGen...)*
📄 **[Read the Markdown guide (/cit-voice-studio.en.md)](/cit-voice-studio.en.md)**
📋 **[OpenAPI JSON (/openapi.en.json)](/openapi.en.json)**

🇻🇳 [Tiếng Việt](/docs?lang=vi)
""",
    "paths./cit-voice-studio.md.get.description":
        "Read or download the Markdown API guide for AI agents, in Vietnamese. English: /cit-voice-studio.en.md.",
    "paths./health.get.description":
        "Model state, actual sample rate and supported languages. Wait for `status: ok` before generating audio.\n\n"
        "`supports_cloning` is about creating voices in the app, not an API that accepts a sample file.",
    "paths./voices.get.description":
        "Voices of the running model, including saved cloned voices if the model supports them.\n\n"
        "Use `id` as `voice_id`. The first voice is the default when `voice_id` is left out.\n"
        "Get the list again after the model changes; VieNeu voices do not work with Supertonic/Kokoro.\n"
        "Kokoro voices also have `language`: the language the voice was trained for.",
    "paths./stream.get.description":
        "Read text as a WAV stream, with a built-in or saved voice.\n\n"
        "`language`: a code from `/health` (Supertonic; Kokoro reads in the voice's language); VieNeu ignores it. "
        "Voice sample files are not accepted.\n"
        "This endpoint has no speed, temperature or seed parameter.",
    "paths./stream.get.responses.200.description":
        "Mono PCM16 WAV stream: a WAV header, then audio data; the sample rate is in the WAV header and /health.",
    "paths./stream.get.responses.200.headers.X-AI-Generated.description":
        "Always \"true\": the audio is AI-generated. The stream carries no tag in the file, so the caller must "
        "label it when saving or publishing it.",
    "paths./stream.post.description": "Same as GET /stream, but text, voice_id and language are sent as JSON.",
    "paths./api/tts/generate.post.description":
        "Create a WAV/MP3 file from text with a built-in or saved cloned voice.\n\n"
        "Returns binary audio, not JSON. Does not create a new voice from a sample file.\n"
        "The X-Duration-Seconds, X-Elapsed-Seconds, X-RTF and X-Sample-Rate headers describe the result.",
    "paths./api/tts/generate.post.responses.200.description":
        "A WAV or MP3 file. Check the actual Content-Type; X-Sample-Rate gives the model's sample rate.",
    "paths./api/tts/generate.post.responses.200.headers.X-AI-Generated.description":
        "Always \"true\": the audio is AI-generated; the file also carries an \"AI-generated\" tag.",
    "paths./api/tts/generate-with-subtitles.post.description":
        "Like ``/api/tts/generate``, but returns JSON with the audio (base64) and SRT subtitles.\n\n"
        "Reads sentence by sentence to measure real timings; subtitles show the ORIGINAL text\n"
        "(before the pronunciation dictionary), without emotion and pause tags.",
    "paths./api/tts/conversation.post.description": "Create a complete multi-speaker conversation or podcast.",
    "components.schemas.ConversationReq.properties.script.description":
        "Script with one line per turn, like [Host]: Hello. If it has content, it takes priority over turns.",
    "components.schemas.ConversationReq.properties.turns.description":
        "List of turns; used when no script content is sent.",
    "components.schemas.ConversationReq.properties.speaker_mapping.description":
        "Maps speaker names to voice ids from /voices.",
    "components.schemas.ConversationReq.properties.silence_duration.description":
        "Pause between turns in seconds; at least 0.05 seconds in practice.",
    "components.schemas.ConversationReq.properties.speed.description":
        "Speed factor greater than 0; 0.75–1.5 recommended. Pauses between turns and pause tags are unchanged.",
    "components.schemas.ConversationReq.properties.temperature.description":
        "Randomness of VieNeu v3 Turbo; Nano, Supertonic and Kokoro ignore it.",
    "components.schemas.ConversationReq.properties.seed.description":
        "Fixes the randomness, as in /api/tts/generate.",
    "components.schemas.ConversationReq.properties.format.description": "wav or mp3.",
    "components.schemas.ConversationReq.properties.language.description":
        "Code from /health, applied to all turns on Supertonic. Kokoro: each voice reads in its own language. "
        "VieNeu ignores it.",
    "components.schemas.DialogueTurn.properties.speaker.description": "Name of the speaker of this turn.",
    "components.schemas.DialogueTurn.properties.text.description":
        "Text of the turn; accepts pause tags, and emotion tags depending on the model.",
    "components.schemas.DialogueTurn.properties.voice_id.description":
        "id from /voices; takes priority over speaker_mapping. If both are left out, the default voice is used.",
    "components.schemas.StreamReq.properties.text.description":
        "Text to read; accepts pause tags such as [pause 2s].",
    "components.schemas.StreamReq.properties.voice_id.description":
        "id from GET /voices; leave out for the running model's default voice.",
    "components.schemas.StreamReq.properties.language.description": _LANGUAGE,
    "components.schemas.TtsGenerateReq.properties.text.description":
        "Text to read, must not be empty. May contain pause tags such as [pause 2s].",
    "components.schemas.TtsGenerateReq.properties.voice_id.description":
        "id from GET /voices, including saved cloned voices. Leave out for the default voice; sample files are "
        "not accepted.",
    "components.schemas.TtsGenerateReq.properties.speed.description":
        "Speed factor, must be greater than 0; 0.75–1.5 recommended. Does not stretch pause tags.",
    "components.schemas.TtsGenerateReq.properties.temperature.description":
        "Randomness of VieNeu v3 Turbo; the app offers 0.1–1.5. Nano, Supertonic and Kokoro ignore it.",
    "components.schemas.TtsGenerateReq.properties.silence_duration.description":
        "Kept for compatibility, no effect in generate and generate-with-subtitles. Use a [pause 2s] tag.",
    "components.schemas.TtsGenerateReq.properties.format.description":
        "wav or mp3. generate may return WAV if MP3 cannot be encoded; check Content-Type. With subtitles, read "
        "format in the JSON.",
    "components.schemas.TtsGenerateReq.properties.use_pronunciation_dict.description":
        "Apply the app's pronunciation dictionary. Use false if the client already replaced words itself.",
    "components.schemas.TtsGenerateReq.properties.seed.description":
        "Fixes the randomness to reproduce a result with the same text, voice, model, settings and environment; "
        "does not improve quality by itself.",
    "components.schemas.TtsGenerateReq.properties.language.description": _LANGUAGE,
    "components.securitySchemes.ApiKey.description":
        "Only needed when calling from another computer. Get the key in Settings → Network (LAN).",
}


def english_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Bản sao của OpenAPI với các câu tiếng Việt thay bằng tiếng Anh."""
    by_text: dict[str, str] = {}  # câu lặp lại ở nhiều endpoint chỉ cần dịch một chỗ

    def collect(node: Any, path: str) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                collect(value, f"{path}.{key}" if path else key)
        elif isinstance(node, str) and path in ENGLISH:
            by_text[node] = ENGLISH[path]

    def translate(node: Any) -> Any:
        if isinstance(node, dict):
            return {key: translate(value) for key, value in node.items()}
        if isinstance(node, list):
            return [translate(value) for value in node]
        return by_text.get(node, node) if isinstance(node, str) else node

    collect(schema, "")
    return translate(schema)


def make_router(app: FastAPI) -> APIRouter:
    router = APIRouter(include_in_schema=False)

    @router.get("/openapi.en.json")
    def openapi_en() -> dict[str, Any]:
        return english_schema(app.openapi())

    @router.get("/docs")
    def swagger(lang: Optional[Literal["vi", "en"]] = None):
        """Không có ?lang thì theo ngôn ngữ giao diện của ứng dụng."""
        from apps import ui_prefs

        english = (lang or ui_prefs.ui_language()) == "en"
        return get_swagger_ui_html(
            openapi_url="/openapi.en.json" if english else "/openapi.json",
            title=f"{app.title} - Swagger UI",
        )

    return router
