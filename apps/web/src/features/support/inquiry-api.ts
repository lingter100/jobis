export type InquiryType =
  "SERVICE" | "COVER_LETTER" | "AUTO_APPLY" | "JOB_POSTING" | "ACCOUNT" | "BUG_REPORT" | "OTHER";

export type InquiryStatus = "RECEIVED" | "IN_PROGRESS" | "ANSWERED" | "CLOSED";

export const INQUIRY_TYPE_LABEL: Record<InquiryType, string> = {
  SERVICE: "서비스 이용",
  COVER_LETTER: "자기소개서 작성·관리",
  AUTO_APPLY: "지원서 자동 입력",
  JOB_POSTING: "채용공고",
  ACCOUNT: "계정·로그인",
  BUG_REPORT: "오류 신고",
  OTHER: "기타",
};

export const INQUIRY_TYPES = Object.keys(INQUIRY_TYPE_LABEL) as InquiryType[];

export const INQUIRY_STATUS_LABEL: Record<InquiryStatus, string> = {
  RECEIVED: "접수",
  IN_PROGRESS: "처리 중",
  ANSWERED: "답변 완료",
  CLOSED: "종료",
};

/** 첨부 규칙 (WF-SUP-02, ADR-0073). 글마다 적용하며 서버도 파일 시그니처로 다시 검사한다. */
export const INQUIRY_ATTACHMENT = {
  maxCount: 3,
  maxBytes: 2 * 1024 * 1024,
  /** 문의 하나(첫 질문 + 대화)의 전체 첨부 수 */
  maxPerInquiry: 10,
  accept: ["image/png", "image/jpeg", "image/gif", "image/webp"],
};

export type InquiryPayload = {
  clientRequestId: string;
  type: InquiryType;
  content: string;
  /** 답변 등록 안내를 받을 이메일 (선택). 안내 메일에는 답변 본문을 넣지 않는다 */
  replyEmail?: string;
  privacyAgreed: boolean;
  postingId?: string;
  postingUrl?: string;
};

export type InquiryReceipt = {
  id: number;
  inquiryNo: string;
  status: InquiryStatus;
  createdAt: string;
};

export type MyInquirySummary = {
  id: number;
  inquiryNo: string;
  type: InquiryType;
  status: InquiryStatus;
  createdAt: string;
  answeredAt: string | null;
};

export type MyInquiryPage = {
  items: MyInquirySummary[];
  page: number;
  size: number;
  hasNext: boolean;
};

export type InquiryAttachmentMeta = {
  id: number;
  originalName: string;
  contentType: string;
  sizeBytes: number;
};

export type InquiryAuthorType = "USER" | "ADMIN";

/** 첫 질문 뒤의 대화 글 (사용자 추가 질문·관리자 답변) */
export type InquiryMessage = {
  id: number;
  authorType: InquiryAuthorType;
  body: string;
  createdAt: string;
  attachments: InquiryAttachmentMeta[];
};

export type MyInquiryDetail = MyInquirySummary & {
  /** 첫 질문과 그 첨부 */
  content: string;
  attachments: InquiryAttachmentMeta[];
  replyEmail: string | null;
  postingId: string | null;
  postingUrl: string | null;
  closedAt: string | null;
  /** 첫 질문 뒤 대화, 시간순 */
  messages: InquiryMessage[];
};

export type InquiryMessagePayload = {
  clientRequestId: string;
  body: string;
};

const API_BASE_URL = (process.env.NEXT_PUBLIC_API_BASE_URL || "http://localhost:8080").replace(
  /\/+$/,
  "",
);

export class InquiryApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly details: Record<string, string> = {},
  ) {
    super(message);
    this.name = "InquiryApiError";
  }
}

async function send(path: string, init: RequestInit = {}) {
  const response = await fetch(`${API_BASE_URL}/api/v1${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as {
      code?: string;
      message?: string;
      details?: Record<string, string>;
    };
    throw new InquiryApiError(
      body.message || "요청을 처리하지 못했어요.",
      body.code || "INQUIRY_REQUEST_FAILED",
      response.status,
      body.details,
    );
  }
  return response;
}

/** JSON 부분과 이미지 파일 부분을 함께 보낸다. 상태를 바꾸는 요청이라 CSRF 토큰을 먼저 받는다. */
async function sendMultipart(path: string, jsonPart: string, payload: unknown, files: File[]) {
  const csrf = (await (await send("/auth/csrf")).json()) as {
    token: string;
    headerName: string;
  };
  const form = new FormData();
  form.append(jsonPart, new Blob([JSON.stringify(payload)], { type: "application/json" }));
  files.forEach((file) => form.append("attachments", file, file.name));
  return send(path, {
    method: "POST",
    headers: { [csrf.headerName]: csrf.token },
    body: form,
  });
}

export const inquiryApi = {
  /** 문의 내용은 JSON 부분, 첨부는 파일 부분으로 보낸다. 같은 요청 ID로 다시 보내도 한 건만 접수된다. */
  async submit(payload: InquiryPayload, files: File[]) {
    const response = await sendMultipart("/inquiries", "inquiry", payload, files);
    return (await response.json()) as InquiryReceipt;
  },

  /** 본인 문의에 이어서 묻는다. 같은 요청 ID로 다시 보내도 한 번만 저장된다. */
  async followUp(inquiryId: number, payload: InquiryMessagePayload, files: File[]) {
    const response = await sendMultipart(
      `/inquiries/${inquiryId}/messages`,
      "message",
      payload,
      files,
    );
    return (await response.json()) as InquiryMessage;
  },

  mine: async (page: number) =>
    (await (await send(`/inquiries?page=${page}&size=20`)).json()) as MyInquiryPage,

  detail: async (id: number) => (await (await send(`/inquiries/${id}`)).json()) as MyInquiryDetail,

  /** 첨부는 로그인 쿠키가 필요해 img 주소로 직접 쓰지 않고 내려받아 화면 안에서만 보여준다. */
  attachment: async (inquiryId: number, attachmentId: number) =>
    (await send(`/inquiries/${inquiryId}/attachments/${attachmentId}`)).blob(),
};

/** 입력값 오류면 필드별 사유를 이어 붙인다. */
export function inquiryErrorMessage(error: unknown) {
  if (!(error instanceof InquiryApiError)) {
    return "서버에 연결하지 못했어요. 작성한 내용은 그대로 있으니 잠시 후 다시 보내 주세요.";
  }
  const details = Object.values(error.details);
  return details.length > 0 ? details.join(" ") : error.message;
}

/** 문의가 접수되면 알린다. 열려 있는 내 문의 내역이 이 신호로 목록을 다시 불러온다. */
export const INQUIRY_SUBMITTED_EVENT = "jobis:inquiry-submitted";
