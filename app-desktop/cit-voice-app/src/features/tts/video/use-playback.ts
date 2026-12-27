import { useCallback, useEffect, useRef, useState } from "react";
import { claimPlayback } from "../playback";
import { musicGain, voiceSpans } from "./music";
import {
  sceneIndexAt,
  type Timeline,
  VOICE_LEAD,
  voiceState,
} from "./timeline";
import type { VideoMusic, VideoScene } from "./types";

interface PlaybackOptions {
  fileUrl: (file: string) => string;
  music: VideoMusic | null;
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
  const musicRef = useRef<HTMLAudioElement | null>(null);

  const move = useCallback((seconds: number) => {
    positionRef.current = seconds;
    setPosition(seconds);
  }, []);

  const pause = useCallback(() => {
    cancelAnimationFrame(frameRef.current);
    audioRef.current?.pause();
    musicRef.current?.pause();
    setPlaying(false);
  }, []);

  const seek = useCallback(
    (seconds: number) => {
      pause();
      move(Math.max(0, Math.min(seconds, latest.current.timeline.total)));
    },
    [move, pause]
  );

  /** Chạy hình vài giây rồi về chỗ cũ, không tiếng: xem thử hiệu ứng vừa chọn. */
  const tryOut = useCallback(
    (length: number) => {
      const from = positionRef.current;
      let start: number | null = null;
      const tick = (now: number) => {
        start ??= now;
        const elapsed = (now - start) / 1000;
        if (elapsed >= length) {
          pause();
          move(from);
          return;
        }
        move(from + elapsed);
        frameRef.current = requestAnimationFrame(tick);
      };
      pause();
      setPlaying(true);
      frameRef.current = requestAnimationFrame(tick);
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

    const { fileUrl, music, scenes: all, timeline: line } = latest.current;
    let musicOn = false;
    const spans = music ? voiceSpans(all, line) : [];
    const player = music ? (musicRef.current ?? new Audio()) : null;
    const setLevel = (seconds: number) => {
      const { music: now, timeline } = latest.current;
      if (player && now) {
        player.volume = now.volume * musicGain(seconds, spans, timeline.total);
      }
    };
    if (music && player) {
      musicRef.current = player;
      const url = fileUrl(music.file);
      if (player.getAttribute("src") !== url) {
        player.src = url;
      }
      player.loop = true;
      setLevel(positionRef.current);
      const begin = () => {
        // Nhạc lặp lại nên vị trí trong video có thể nằm ở vòng thứ mấy.
        player.currentTime = positionRef.current % (player.duration || 1);
      };
      if (player.readyState > 0) {
        begin();
      } else {
        player.onloadedmetadata = begin;
      }
      // Bộ phát khác trong app chỉ dừng được một bộ phát rời: giao nhạc, nhạc dừng
      // thì giọng dừng theo.
      claimPlayback(player);
      player.play().then(
        () => {
          musicOn = true;
        },
        () => undefined // file nhạc hỏng: vẫn xem được hình và nghe giọng
      );
    }

    const startVoice = (scene: VideoScene, file: string, offset: number) => {
      voiceOf = scene.id;
      started = false;
      audio.src = latest.current.fileUrl(file);
      audio.currentTime = offset;
      if (!musicOn) {
        claimPlayback(audio);
      }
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
      const changed = latest.current.music?.file !== music?.file;
      if (changed || (musicOn && player?.paused)) {
        pause();
        return;
      }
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
      setLevel(seconds);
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

  return { pause, play, playing, position, seek, tryOut };
}
