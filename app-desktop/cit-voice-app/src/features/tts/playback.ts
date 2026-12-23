import { t } from "@/i18n";
/** Bật/tạm dừng bộ phát chung; phát lại từ đầu nếu bản ghi đã kết thúc. */
export async function toggleAudioPlayback(
  audio: HTMLAudioElement
): Promise<void> {
  if (!(audio.paused || audio.ended)) {
    audio.pause();
    return;
  }
  if (audio.ended) {
    audio.currentTime = 0;
  }
  try {
    await audio.play();
  } catch (error) {
    // Đổi bản ghi hoặc bấm dừng nhanh có thể huỷ lệnh play đang chờ.
    if (!(error instanceof Error && error.name === "AbortError")) {
      console.warn(t("Không thể phát âm thanh:"), error);
    }
  }
}

/** Áp dụng cho cả nghe mẫu và nghe kết quả: chỉ một bộ phát được phát. */
export function pauseOtherAudio(
  active: HTMLAudioElement,
  players: Iterable<HTMLAudioElement>
): void {
  // Bỏ qua sự kiện play cũ đã nằm trong hàng đợi sau khi đổi bản ghi nhanh.
  if (active.paused) {
    return;
  }
  for (const player of players) {
    if (player !== active && !player.paused) {
      player.pause();
    }
  }
}

// Bộ phát tạo bằng new Audio() (nghe thử giọng, từ điển, sửa từng câu) không nằm
// trong trang nên querySelectorAll không thấy; nhớ cái phát gần nhất ở đây.
let detachedPlayer: HTMLAudioElement | null = null;

/** Gọi khi một <audio> trong trang bắt đầu phát: dừng mọi tiếng khác. */
export function pageAudioStarted(
  active: HTMLAudioElement,
  pagePlayers: Iterable<HTMLAudioElement>
): void {
  pauseOtherAudio(
    active,
    detachedPlayer ? [...pagePlayers, detachedPlayer] : pagePlayers
  );
}

/** Gọi ngay trước khi phát một bộ phát new Audio(): dừng mọi tiếng khác. */
export function claimPlayback(
  active: HTMLAudioElement,
  pagePlayers: Iterable<HTMLAudioElement> = document.querySelectorAll("audio")
): void {
  for (const player of pagePlayers) {
    if (player !== active) {
      player.pause();
    }
  }
  if (detachedPlayer !== active) {
    detachedPlayer?.pause();
  }
  detachedPlayer = active;
}

/** Câu phát kế tiếp trong danh sách đang hiện (đã lọc); hết thì trả null. */
export function nextSentence<T extends { index: number }>(
  sentences: readonly T[],
  index: number
): T | null {
  return sentences.find((sentence) => sentence.index > index) ?? null;
}
