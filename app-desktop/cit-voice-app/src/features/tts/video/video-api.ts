import { localize, t, tServer } from "@/i18n";
import { detailOf, getRequestLanguage } from "../api";
import { desktopApi, notifySaved } from "../desktop-files";
import type {
  SceneVoice,
  VideoProject,
  VideoProjectSummary,
  VideoScene,
} from "./types";

const root = (apiUrl: string) => `${apiUrl.replace(/\/+$/, "")}/api/video`;

async function send(
  url: string,
  init: RequestInit,
  fallback: string
): Promise<Response> {
  const response = await fetch(url, init);
  if (!response.ok) {
    throw new Error(await detailOf(response, fallback));
  }
  return response;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
  method,
});

const contentOf = ({ captions, name, portrait, scenes }: VideoProject) => ({
  captions,
  name,
  portrait,
  scenes,
});

export async function listVideoProjects(
  apiUrl: string
): Promise<VideoProjectSummary[]> {
  const response = await send(
    `${root(apiUrl)}/projects`,
    { cache: "no-store" },
    t("Không đọc được danh sách dự án video.")
  );
  // Không localize: "name" là tên người dùng đặt.
  return (await response.json()).projects;
}

export async function createVideoProject(
  apiUrl: string,
  project: Omit<VideoProject, "id">
): Promise<VideoProject> {
  const response = await send(
    `${root(apiUrl)}/projects`,
    jsonInit("POST", contentOf({ ...project, id: "" })),
    t("Không tạo được dự án video.")
  );
  return response.json();
}

export async function openVideoProject(
  apiUrl: string,
  id: string
): Promise<VideoProject> {
  const response = await send(
    `${root(apiUrl)}/projects/${id}`,
    { cache: "no-store" },
    t("Không mở được dự án video.")
  );
  return response.json();
}

export async function saveVideoProject(
  apiUrl: string,
  project: VideoProject,
  keepalive = false
): Promise<void> {
  const init = jsonInit("PUT", contentOf(project));
  await send(
    `${root(apiUrl)}/projects/${project.id}`,
    // Trình duyệt từ chối keepalive khi nội dung quá 64 KB.
    { ...init, keepalive: keepalive && String(init.body).length < 20_000 },
    t("Không lưu được dự án video.")
  );
}

export async function deleteVideoProject(
  apiUrl: string,
  id: string
): Promise<void> {
  await send(
    `${root(apiUrl)}/projects/${id}`,
    { method: "DELETE" },
    t("Không xóa được dự án video.")
  );
}

export async function uploadVideoImage(
  apiUrl: string,
  projectId: string,
  image: File
): Promise<string> {
  const form = new FormData();
  form.append("image", image);
  const response = await send(
    `${root(apiUrl)}/projects/${projectId}/images`,
    { body: form, method: "POST" },
    t("Không thêm được ảnh.")
  );
  return (await response.json()).file;
}

export const videoFileUrl = (apiUrl: string, projectId: string, file: string) =>
  `${root(apiUrl)}/projects/${projectId}/files/${file}`;

export async function createSceneVoice(
  apiUrl: string,
  projectId: string,
  scene: VideoScene,
  signal: AbortSignal
): Promise<Omit<SceneVoice, "key">> {
  const response = await send(
    `${root(apiUrl)}/projects/${projectId}/voice`,
    {
      ...jsonInit("POST", {
        language: getRequestLanguage(),
        speed: scene.speed,
        text: scene.script,
        voice_id: scene.voiceId || null,
      }),
      signal,
    },
    t("Không tạo được giọng cho cảnh này.")
  );
  return response.json();
}

export async function startVideoExport(
  apiUrl: string,
  expectedBytes: number
): Promise<string> {
  const response = await send(
    `${root(apiUrl)}/exports`,
    jsonInit("POST", { expected_bytes: Math.ceil(expectedBytes) }),
    t("Không bắt đầu xuất video được.")
  );
  return localize(await response.json()).id;
}

export async function writeVideoExport(
  apiUrl: string,
  exportId: string,
  data: Uint8Array<ArrayBuffer>,
  position: number
): Promise<void> {
  await send(
    `${root(apiUrl)}/exports/${exportId}?position=${position}`,
    { body: data, method: "PUT" },
    t("Không ghi được video xuống ổ đĩa.")
  );
}

export async function discardVideoExport(
  apiUrl: string,
  exportId: string
): Promise<void> {
  await fetch(`${root(apiUrl)}/exports/${exportId}`, {
    method: "DELETE",
  }).catch(() => undefined); // máy chủ tự dọn file quá một ngày
}

/** Lưu video đã xuất. Trả false khi người dùng bấm Huỷ ở hộp thoại lưu file. */
export async function saveVideoExport(
  apiUrl: string,
  exportId: string,
  filename: string
): Promise<boolean> {
  const api = await desktopApi();
  if (api?.save_video_export) {
    const result = await api.save_video_export(exportId, filename);
    if (result.success) {
      notifySaved(result);
      return true;
    }
    if (result.cancelled) {
      return false;
    }
    throw new Error(
      result.error ? tServer(result.error) : t("Không lưu được video.")
    );
  }
  const link = document.createElement("a");
  // Tên do máy chủ gửi kèm được ưu tiên hơn link.download.
  link.href = `${root(apiUrl)}/exports/${exportId}?filename=${encodeURIComponent(filename)}`;
  link.download = filename;
  link.click();
  return true;
}
