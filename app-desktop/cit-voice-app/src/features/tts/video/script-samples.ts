// Kịch bản mẫu và câu lệnh mẫu cho AI, mỗi thứ tiếng một bộ. Đây là dữ liệu người dùng
// mở, sửa và lưu ra file .txt nên không đi qua t(). tests/video-script.test.mjs đọc lại
// từng mẫu bằng video-script.ts: đổi định dạng mà quên sửa mẫu thì test báo.

type Language = "en" | "vi";
export type SampleId = "lesson" | "short";

const LESSON_VI = `Video: Vì sao bầu trời có màu xanh?
Khung: ngang
Phụ đề: có

Cảnh 1
Nhãn: Khoa học vui
Tiêu đề: Vì sao bầu trời có màu xanh?
Mô tả: Câu trả lời nằm ở ánh nắng
Lời đọc: Có bao giờ bạn ngước nhìn trời và tự hỏi: vì sao bầu trời lại có màu xanh? Cùng tìm hiểu nhé!

Cảnh 2
Nhãn: Ánh sáng
Tiêu đề: Nắng trắng có nhiều màu
Mô tả: Đỏ, cam, vàng, lục, lam, chàm, tím
Ảnh: cầu vồng sau cơn mưa
Lời đọc: Ánh nắng trông có màu trắng, nhưng thật ra là nhiều màu trộn lại. Cầu vồng chính là lúc các màu ấy tách ra.

Cảnh 3
Nhãn: Bầu khí quyển
Tiêu đề: Ánh sáng xanh tỏa khắp nơi
Mô tả: Không khí làm ánh sáng xanh
đổi hướng nhiều hơn ánh sáng đỏ
Lời đọc: Khi nắng đi qua không khí, ánh sáng xanh bị đổi hướng nhiều hơn ánh sáng đỏ. Nó tỏa ra khắp bầu trời, nên nhìn đâu ta cũng thấy màu xanh.

Cảnh 4
Nhãn: Hoàng hôn
Tiêu đề: Vậy sao chiều tối trời lại đỏ?
Nền: hồng đào
Ảnh: hoàng hôn trên biển
Lời đọc: Lúc mặt trời lặn, nắng phải đi qua lớp không khí dày hơn. Ánh sáng xanh đã tỏa đi gần hết, chỉ còn màu cam và màu đỏ tới mắt ta.

Cảnh 5
Tiêu đề: Ghi nhớ
Mô tả: Trời xanh vì không khí làm ánh sáng xanh tỏa đi khắp nơi
Lời đọc: Bây giờ bạn đã biết vì sao trời xanh rồi đấy. Hãy kể cho bạn bè cùng nghe nhé!
`;

const SHORT_VI = `Video: 3 mẹo dậy sớm
Khung: dọc
Phụ đề: có

Cảnh 1
Tiêu đề: 3 mẹo dậy sớm
Mô tả: Không cần cố gắng quá sức
Lời đọc: Sáng nào bạn cũng tắt báo thức rồi ngủ tiếp? Thử ba mẹo này xem sao.
Chuyển cảnh: đẩy ngang

Cảnh 2
Nhãn: Mẹo 1
Tiêu đề: Ngủ sớm hơn 15 phút
Lời đọc: Một, đi ngủ sớm hơn mười lăm phút mỗi tối. Đổi từ từ thì cơ thể dễ quen hơn.
Chuyển cảnh: đẩy ngang

Cảnh 3
Nhãn: Mẹo 2
Tiêu đề: Để báo thức xa giường
Lời đọc: Hai, đặt báo thức ở xa giường. Đã phải đứng dậy để tắt thì khó mà ngủ lại.
Chuyển cảnh: đẩy ngang

Cảnh 4
Nhãn: Mẹo 3
Tiêu đề: Mở rèm đón nắng
Lời đọc: Ba, mở rèm ngay khi thức dậy. Ánh sáng giúp bạn tỉnh táo nhanh hơn.
Chuyển cảnh: đẩy ngang

Cảnh 5
Tiêu đề: Bắt đầu từ ngày mai!
Mô tả: Bạn sẽ thử mẹo nào trước?
Lời đọc: Bạn sẽ thử mẹo nào trước? Bắt đầu ngay từ sáng mai nhé!
Chuyển cảnh: phóng tới
`;

const LESSON_EN = `Video: Why is the sky blue?
Frame: landscape
Captions: yes

Scene 1
Label: Fun science
Title: Why is the sky blue?
Description: The answer is in the sunlight
Narration: Have you ever looked up and wondered why the sky is blue? Let's find out!

Scene 2
Label: Light
Title: White sunlight has many colors
Description: Red, orange, yellow, green, blue, indigo, violet
Image: a rainbow after the rain
Narration: Sunlight looks white, but it is really many colors mixed together. A rainbow is what you see when those colors split apart.

Scene 3
Label: The atmosphere
Title: Blue light goes everywhere
Description: Air scatters blue light
more than red light
Narration: As sunlight passes through the air, blue light is scattered much more than red light. It spreads across the whole sky, so we see blue wherever we look.

Scene 4
Label: Sunset
Title: So why are sunsets red?
Background: peach
Image: a sunset over the sea
Narration: When the sun is low, its light travels through much more air. Most of the blue has been scattered away, so mainly orange and red reach our eyes.

Scene 5
Title: Remember this
Description: The sky is blue because air scatters blue light in every direction
Narration: Now you know why the sky is blue. Go and tell a friend!
`;

const SHORT_EN = `Video: 3 tips for waking up early
Frame: portrait
Captions: yes

Scene 1
Title: 3 tips for waking up early
Description: No superpowers needed
Narration: Do you turn off your alarm and go straight back to sleep? Try these three tips.
Transition: push

Scene 2
Label: Tip 1
Title: Sleep 15 minutes earlier
Narration: One, go to bed fifteen minutes earlier each night. Small changes are easier to get used to.
Transition: push

Scene 3
Label: Tip 2
Title: Keep the alarm away from the bed
Narration: Two, put your alarm across the room. Once you are standing, it is harder to go back to sleep.
Transition: push

Scene 4
Label: Tip 3
Title: Let the light in
Narration: Three, open the curtains as soon as you wake up. Light helps you feel awake faster.
Transition: push

Scene 5
Title: Start tomorrow!
Description: Which tip will you try first?
Narration: Which tip will you try first? Start tomorrow morning!
Transition: zoom
`;

export const SAMPLES: Record<Language, Record<SampleId, string>> = {
  en: { lesson: LESSON_EN, short: SHORT_EN },
  vi: { lesson: LESSON_VI, short: SHORT_VI },
};

export interface PromptOptions {
  portrait: boolean;
  /** Số cảnh; 0 là để AI tự chọn. */
  scenes: number;
  topic: string;
}

const promptVi = ({ portrait, scenes, topic }: PromptOptions) =>
  `Hãy viết kịch bản video bằng tiếng Việt theo đúng định dạng ở cuối, để tôi dán thẳng vào ứng dụng làm video.

CHỦ ĐỀ HOẶC NỘI DUNG CÓ SẴN:
${topic.trim() || "[GHI CHỦ ĐỀ CỦA BẠN VÀO ĐÂY]"}

YÊU CẦU:
- Video khung ${portrait ? "dọc 9:16" : "ngang 16:9"}, ${scenes ? `đúng ${scenes} cảnh` : "số cảnh tùy nội dung, thường từ 5 đến 10 cảnh"}.
- Mỗi cảnh chỉ nói một ý. Cảnh đầu gây chú ý, cảnh cuối tóm tắt hoặc mời người xem làm theo.
- Lời đọc: 1 đến 3 câu, dưới 60 từ, văn nói tự nhiên. Viết ký hiệu và chữ viết tắt theo cách đọc.
- Tiêu đề: tối đa 8 từ. Mô tả: tối đa 15 từ, không chép lại lời đọc. Nhãn: 1 đến 3 từ.
- Ảnh: tả ngắn gọn tấm ảnh hợp với cảnh. Cảnh chỉ cần chữ thì bỏ dòng này.
- Nền chỉ chọn trong: trắng, kem, vàng nhạt, hồng đào, xanh bạc hà, xanh da trời, xanh ngọc, xanh đậm, tím, đỏ rượu, than.
- Chuyển cảnh chỉ chọn trong: không, mờ dần, qua màn đen, đẩy ngang, quét ngang, phóng tới.
- Chỉ dùng thông tin chắc chắn đúng, không bịa số liệu.
- Giữ nguyên tên các mục trước dấu hai chấm, không thêm mục khác. Đặt cả kịch bản trong một khối mã, không giải thích gì thêm.

ĐỊNH DẠNG:
Video: tên video
Khung: ${portrait ? "dọc" : "ngang"}
Phụ đề: có

Cảnh 1
Nhãn: nhãn nhỏ phía trên tiêu đề
Tiêu đề: chữ lớn trên hình
Mô tả: dòng chữ nhỏ dưới tiêu đề
Ảnh: gợi ý ảnh nên dùng
Nền: xanh đậm
Chuyển cảnh: mờ dần
Lời đọc: lời thuyết minh của cảnh

Cảnh 2
(tiếp tục như trên)`;

const promptEn = ({ portrait, scenes, topic }: PromptOptions) =>
  `Write a video script in English in exactly the format shown at the end, so I can paste it straight into my video app.

TOPIC OR SOURCE TEXT:
${topic.trim() || "[WRITE YOUR TOPIC HERE]"}

REQUIREMENTS:
- ${portrait ? "Portrait 9:16" : "Landscape 16:9"} video, ${scenes ? `exactly ${scenes} scenes` : "as many scenes as the content needs, usually 5 to 10"}.
- One idea per scene. The first scene grabs attention; the last one sums up or invites the viewer to act.
- Narration: 1 to 3 sentences, under 60 words, natural spoken language. Write symbols and abbreviations the way they are read aloud.
- Title: at most 8 words. Description: at most 15 words, not a copy of the narration. Label: 1 to 3 words.
- Image: briefly describe a picture that suits the scene. Leave the line out if text is enough.
- Background must be one of: white, cream, light yellow, peach, mint, sky blue, teal, navy, purple, burgundy, charcoal.
- Transition must be one of: none, fade, through black, push, wipe, zoom.
- Only use facts you are sure about; never make up numbers.
- Keep the field names before the colons exactly as they are and add no others. Put the whole script in one code block with no explanation.

FORMAT:
Video: video name
Frame: ${portrait ? "portrait" : "landscape"}
Captions: yes

Scene 1
Label: small label above the title
Title: large text on screen
Description: small line under the title
Image: suggested picture
Background: navy
Transition: fade
Narration: what the voice says in this scene

Scene 2
(continue in the same way)`;

export const buildPrompt = (language: Language, options: PromptOptions) =>
  (language === "vi" ? promptVi : promptEn)(options);
