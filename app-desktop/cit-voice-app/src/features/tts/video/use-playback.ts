import { useCallback, useEffect, useRef, useState } from "react";
import { claimPlayback } from "../playback";
import {
  sceneIndexAt,
  type Timeline,
  VOICE_LEAD,
  voiceState,
} from "./timeline";
import type { VideoScene } from "./types";

interface PlaybackOptions {
  fileUrl: (file: string) => string;
  onSceneChange: (index: number) => void;
  scenes: VideoScene[];
  timeline: Timeline;
}

/** Phát thử cả video: hình chạy theo đồng hồ, đoạn có giọng thì theo đúng tiếng. */
export function usePlayback(options: PlaybackOptions) {
  const [position, setPosition] = useState(0);
  const [playing, setPlaying] = useState(false);
  const latest = useRef(options);
  latest.current = options;
  const positionRef = useRef(0);
  const frameRef = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const move = useCallback((seconds: number) => {
    positionRef.current = seconds;
    setPosition(seconds);
  }, []);

  const pause = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    audioRef.current?.pause();
    setPlaying(false);
  }, []);

  const seek = useCallback(
    (seconds: number) => {
      pause();
      move(Math.max(0, Math.min(seconds, latest.current.timeline.total)));
    },
    [move, pause]
  );

  const play = useCallback(() => {
    audioRef.current ??= new Audio();
    const audio = audioRef.current;
    let voiceOf = ""; // cảnh mà bộ phát đang đọc
    let started = false;
    let shown = -1;
    let last = performance.now();
    if (positionRef.current >= latest.current.timeline.total - 0.05) {
      move(0);
    }

    const startVoice = (scene: VideoScene, file: string, offset: number) => {
      voiceOf = scene.id;
      started = false;
      audio.src = latest.current.fileUrl(file);
      audio.currentTime = offset;
      claimPlayback(audio);
      audio
        .play()
        .then(() => {
          started = true;
        })
        .catch((error: unknown) => {
          // Bấm dừng khi tiếng chưa kịp nạp cũng rơi vào đây.
          if (!(error instanceof Error && error.name === "AbortError")) {
            pause();
          }
        });
    };

    const tick = (now: number) => {
      const { scenes, timeline, onSceneChange } = latest.current;
      const elapsed = (now - last) / 1000;
      last = now;
      let seconds = positionRef.current;
      const index = sceneIndexAt(timeline, seconds);
      const scene = scenes[index];
      const voice = voiceState(scene) === "ready" ? scene.voice : undefined;
      const voiceStart = timeline.starts[index] + VOICE_LEAD;
      const offset = seconds - voiceStart;
      if (voice && offset >= 0 && offset < voice.duration) {
        if (voiceOf !== scene.id) {
          startVoice(scene, voice.file, offset);
        } else if (audio.ended) {
          seconds += elapsed;
        } else if (started) {
          if (audio.paused) {
            pause(); // bộ phát khác trong app vừa chiếm tiếng
            return;
          }
          seconds = Math.max(seconds, voiceStart + audio.currentTime);
        }
      } else {
        seconds += elapsed;
      }
      if (seconds >= timeline.total) {
        move(timeline.total);
        pause();
        return;
      }
      move(seconds);
      const next = sceneIndexAt(timeline, seconds);
      if (next !== shown) {
        shown = next;
        onSceneChange(next);
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    setPlaying(true);
    frameRef.current = requestAnimationFrame((now) => {
      last = now;
      tick(now);
    });
  }, [move, pause]);

  useEffect(() => pause, [pause]);

  return { pause, play, playing, position, seek };
}
