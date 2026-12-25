import { t } from "@/i18n";
import { drawScene, loadFonts, loadPicture } from "./draw-scene";
import {
  captionAt,
  FRAME_RATE,
  sceneFrames,
  screenCues,
  VOICE_LEAD,
  voiceState,
} from "./timeline";
import type { VideoProject, VideoScene } from "./types";
import {
  discardVideoExport,
  startVideoExport,
  videoFileUrl,
  writeVideoExport,
} from "./video-api";

// Dựng và mã hoá MP4 (H.264 + AAC) ngay trong cửa sổ app bằng WebCodecs, gửi xuống
// đĩa từng phần. Không cần ffmpeg, và video dài không nằm trọn trong RAM.

const SAMPLE_RATE = 48_000;
const SAMPLES_PER_FRAME = SAMPLE_RATE / FRAME_RATE;
const AUDIO_BITRATE = 160_000;
const CHUNK_BYTES = 4 * 1024 * 1024;
// Chỉ dùng ASCII, cùng câu với apps/ai_label.py.
const AI_COMMENT =
  "AI-generated speech (text-to-speech), CIT Voice Studio. Giong doc duoc tao bang AI.";

export type VideoQuality = 1080 | 720;

export function videoSize(portrait: boolean, quality: VideoQuality) {
  const long = quality === 1080 ? 1920 : 1280;
  return portrait
    ? { height: long, width: quality }
    : { height: quality, width: long };
}

/** Nhường lượt cho giao diện. Không dùng setTimeout: cửa sổ thu nhỏ thì trình duyệt
 *  giãn hẹn giờ ra cả giây, xuất video chậm đi nhiều lần. */
function breathe(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/** Tiếng của cả cảnh, dài đúng số khung hình; cảnh không lời là im lặng. */
async function sceneSamples(
  scene: VideoScene,
  frames: number,
  url: (file: string) => string,
  signal: AbortSignal
): Promise<Float32Array<ArrayBuffer>> {
  const samples = new Float32Array(frames * SAMPLES_PER_FRAME);
  if (voiceState(scene) !== "ready" || !scene.voice) {
    return samples;
  }
  const response = await fetch(url(scene.voice.file), { signal });
  if (!response.ok) {
    throw new Error(t("Giọng của cảnh không còn trên ổ đĩa. Hãy tạo lại."));
  }
  // Mỗi mô hình một tần số mẫu (24, 44,1, 48 kHz): decodeAudioData đổi hết về 48 kHz.
  const decoded = await new OfflineAudioContext(
    1,
    1,
    SAMPLE_RATE
  ).decodeAudioData(await response.arrayBuffer());
  const voice = decoded.getChannelData(0);
  const lead = Math.round(VOICE_LEAD * SAMPLE_RATE);
  samples.set(voice.subarray(0, Math.max(0, samples.length - lead)), lead);
  return samples;
}

export interface ExportOptions {
  apiUrl: string;
  onProgress: (fraction: number) => void;
  project: VideoProject;
  quality: VideoQuality;
  signal: AbortSignal;
}

/** Trả id của file MP4 trên máy chủ. Lỗi hoặc bấm Dừng thì file dở dang bị xoá. */
export async function exportVideo({
  apiUrl,
  project,
  quality,
  signal,
  onProgress,
}: ExportOptions): Promise<string> {
  const media = await import("mediabunny");
  const { width, height } = videoSize(project.portrait, quality);
  const bitrate = quality === 1080 ? 5_000_000 : 3_000_000;
  const supported =
    typeof VideoEncoder !== "undefined" &&
    typeof AudioEncoder !== "undefined" &&
    (await media.canEncodeVideo("avc", { bitrate, height, width })) &&
    (await media.canEncodeAudio("aac", {
      bitrate: AUDIO_BITRATE,
      numberOfChannels: 1,
      sampleRate: SAMPLE_RATE,
    }));
  if (!supported) {
    throw new Error(
      t(
        "Máy này chưa mã hoá được MP4 (H.264 và AAC). Trên Windows, hãy cập nhật Microsoft Edge WebView2 rồi thử lại."
      )
    );
  }

  const frameCounts = project.scenes.map(sceneFrames);
  const totalFrames = frameCounts.reduce((sum, frames) => sum + frames, 0);
  const seconds = totalFrames / FRAME_RATE;
  // Hình tĩnh nén nhỏ hơn mức bitrate nhiều, nên chỉ giữ chỗ một nửa.
  const exportId = await startVideoExport(
    apiUrl,
    ((bitrate / 2 + AUDIO_BITRATE) / 8) * seconds
  );

  let writeError: unknown;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const video = new media.CanvasSource(canvas, {
    bitrate,
    codec: "avc",
    keyFrameInterval: 2,
  });
  const audio = new media.AudioSampleSource({
    bitrate: AUDIO_BITRATE,
    codec: "aac",
  });
  const output = new media.Output({
    format: new media.Mp4OutputFormat({ fastStart: false }),
    target: new media.StreamTarget(
      new WritableStream({
        async write(chunk) {
          try {
            await writeVideoExport(
              apiUrl,
              exportId,
              chunk.data,
              chunk.position
            );
          } catch (error) {
            writeError = error;
            throw error;
          }
        },
      }),
      { chunked: true, chunkSize: CHUNK_BYTES }
    ),
  });
  output.addVideoTrack(video, { frameRate: FRAME_RATE });
  output.addAudioTrack(audio);
  output.setMetadataTags({ comment: AI_COMMENT, title: project.name });

  try {
    await loadFonts();
    await output.start();
    let done = 0;
    for (const [index, scene] of project.scenes.entries()) {
      signal.throwIfAborted();
      const frames = frameCounts[index];
      const picture = await loadPicture(
        scene,
        project.portrait,
        "full",
        scene.image ? videoFileUrl(apiUrl, project.id, scene.image) : null
      );
      const samples = await sceneSamples(
        scene,
        frames,
        (file) => videoFileUrl(apiUrl, project.id, file),
        signal
      );
      const cues = project.captions ? screenCues(scene, project.portrait) : [];
      let shown: string | null = null;
      for (let frame = 0; frame < frames; frame++) {
        if (frame % FRAME_RATE === 0) {
          signal.throwIfAborted();
          const from = frame * SAMPLES_PER_FRAME;
          const second = new media.AudioSample({
            data: samples.slice(from, from + SAMPLE_RATE),
            format: "f32",
            numberOfChannels: 1,
            sampleRate: SAMPLE_RATE,
            timestamp: (done + frame) / FRAME_RATE,
          });
          await audio.add(second);
          second.close();
          onProgress((done + frame) / totalFrames);
          await breathe();
        }
        const caption = captionAt(cues, frame / FRAME_RATE);
        if (caption !== shown) {
          drawScene(canvas, scene, {
            caption,
            picture,
            portrait: project.portrait,
          });
          shown = caption;
        }
        await video.add((done + frame) / FRAME_RATE, 1 / FRAME_RATE);
      }
      done += frames;
    }
    signal.throwIfAborted();
    await output.finalize();
    onProgress(1);
    return exportId;
  } catch (error) {
    await output.cancel().catch(() => undefined);
    await discardVideoExport(apiUrl, exportId);
    throw writeError ?? error;
  }
}
