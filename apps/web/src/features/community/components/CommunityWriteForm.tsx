"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { CommunityApiError, communityApi } from "@/features/community/api";
import { TopicInput } from "@/features/community/components/TopicInput";
import { COMMUNITY_LIMITS } from "@/features/community/constants";
import type { CommunityPostType } from "@/features/community/types";
import { cn } from "@/lib/utils";

type FieldErrors = Partial<Record<"title" | "body" | "options" | "topicName", string>>;

type PollOption = { key: number; value: string };

const TYPE_OPTIONS: { value: CommunityPostType; label: string }[] = [
  { value: "NORMAL", label: "글" },
  { value: "POLL", label: "투표" },
];

/** 서버와 같은 기준으로 먼저 확인한다. 서버 검사가 최종 기준이다. */
function validate(type: CommunityPostType, title: string, body: string, options: string[]) {
  const errors: FieldErrors = {};
  if (!title.trim())
    errors.title = type === "POLL" ? "질문을 입력해 주세요." : "제목을 입력해 주세요.";
  if (type === "NORMAL" && !body.trim()) errors.body = "본문을 입력해 주세요.";
  if (type === "POLL") {
    const labels = options.map((option) => option.trim());
    if (labels.some((label) => !label)) {
      errors.options = "비어 있는 선택지를 채우거나 지워 주세요.";
    } else if (new Set(labels).size !== labels.length) {
      errors.options = "같은 선택지를 두 번 넣을 수 없어요.";
    }
  }
  return errors;
}

function parseTopicId(value: string | null) {
  if (!value || !/^\d+$/.test(value)) return null;
  return Number(value);
}

/**
 * 커뮤니티 글쓰기: 글 / 투표 선택, 투표 선택지 2~5개, 주제(선택). 작성 후 최신순 피드로 이동한다.
 * 주제별 목록의 "이 주제로 글쓰기"(?topic=)로 들어오면 그 주제를 미리 채운다.
 */
export function CommunityWriteForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const presetTopicId = parseTopicId(searchParams.get("topic"));
  const { status } = useAuth();
  const [topicName, setTopicName] = useState<string | null>(null);
  const [type, setType] = useState<CommunityPostType>("NORMAL");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [options, setOptions] = useState<PollOption[]>([
    { key: 1, value: "" },
    { key: 2, value: "" },
  ]);
  const nextOptionKey = useRef(3);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (presetTopicId === null || status !== "authenticated") return;
    let active = true;
    // 없는 주제면 미리 채우지 않고 빈 칸으로 둔다.
    communityApi.getTopic(presetTopicId).then(
      (topic) => {
        if (active) setTopicName((prev) => prev ?? topic.name);
      },
      () => {},
    );
    return () => {
      active = false;
    };
  }, [presetTopicId, status]);

  if (status === "loading") {
    return (
      <div
        aria-label="로그인 상태 확인 중"
        className="h-96 animate-pulse rounded-lg bg-[#f5f5f5]"
      />
    );
  }

  if (status !== "authenticated") {
    return (
      <div className="rounded-lg border border-[#e5e5e5] px-6 py-16 text-center">
        <p className="font-semibold text-[#333]">로그인 후 글을 쓸 수 있어요.</p>
        <Link
          href={ROUTES.auth}
          className="mt-4 inline-flex h-10 items-center rounded bg-primary px-6 text-sm font-semibold text-white hover:bg-primary/90"
        >
          로그인
        </Link>
      </div>
    );
  }

  const isPoll = type === "POLL";
  const canAddOption = options.length < COMMUNITY_LIMITS.pollOptionMax;
  const canRemoveOption = options.length > COMMUNITY_LIMITS.pollOptionMin;

  function updateOption(key: number, value: string) {
    setOptions((prev) =>
      prev.map((option) => (option.key === key ? { ...option, value } : option)),
    );
  }

  function addOption() {
    if (!canAddOption) return;
    const key = nextOptionKey.current++;
    setOptions((prev) => [...prev, { key, value: "" }]);
  }

  function removeOption(key: number) {
    if (!canRemoveOption) return;
    setOptions((prev) => prev.filter((option) => option.key !== key));
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const labels = options.map((option) => option.value);
    const nextErrors = validate(type, title, body, labels);
    setErrors(nextErrors);
    setFormError(null);
    if (Object.keys(nextErrors).length > 0) return;

    setSubmitting(true);
    try {
      await communityApi.createPost({
        type,
        title: title.trim(),
        body: body.trim(),
        ...(isPoll ? { options: labels.map((label) => label.trim()) } : {}),
        ...(topicName ? { topicName } : {}),
      });
      router.push(ROUTES.communityLatest);
    } catch (error) {
      setSubmitting(false);
      if (error instanceof CommunityApiError) {
        if (error.status === 401) {
          setFormError("로그인이 만료되었어요. 다시 로그인한 뒤 작성해 주세요.");
          return;
        }
        const {
          title: titleError,
          body: bodyError,
          options: optionsError,
          topicName: topicError,
        } = error.details;
        const fieldErrors = {
          title: titleError,
          body: bodyError,
          options: optionsError,
          topicName: topicError,
        };
        if (titleError || bodyError || optionsError || topicError) {
          setErrors(fieldErrors);
          return;
        }
        setFormError(error.message);
        return;
      }
      setFormError("글을 등록하지 못했어요. 잠시 후 다시 시도해 주세요.");
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      <h1 className="text-xl font-bold text-[#222]">글쓰기</h1>

      <div role="group" aria-label="글 종류" className="flex gap-1.5">
        {TYPE_OPTIONS.map((option) => {
          const selected = option.value === type;
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={selected}
              onClick={() => {
                setType(option.value);
                setErrors({});
              }}
              className={cn(
                "inline-flex h-9 items-center rounded-full border px-4 text-sm",
                selected
                  ? "border-primary/40 bg-accent font-semibold text-primary"
                  : "border-[#e5e5e5] bg-white text-[#555] hover:text-[#222]",
              )}
            >
              {option.label}
            </button>
          );
        })}
      </div>

      <TopicInput
        value={topicName}
        onChange={(name) => {
          setTopicName(name);
          setErrors((prev) => ({ ...prev, topicName: undefined }));
        }}
        error={errors.topicName}
      />

      <Field
        id="community-title"
        label={isPoll ? "질문" : "제목"}
        error={errors.title}
        count={`${title.length}/${COMMUNITY_LIMITS.titleMax}`}
      >
        <Input
          id="community-title"
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          maxLength={COMMUNITY_LIMITS.titleMax}
          placeholder={isPoll ? "무엇을 물어볼까요?" : "제목을 입력해 주세요."}
          aria-invalid={Boolean(errors.title)}
          aria-describedby={errors.title ? "community-title-error" : undefined}
          className="h-11"
        />
      </Field>

      {isPoll && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm font-medium text-[#333]">
            선택지{" "}
            <span className="font-normal text-[#999]">
              ({COMMUNITY_LIMITS.pollOptionMin}~{COMMUNITY_LIMITS.pollOptionMax}개)
            </span>
          </legend>
          {options.map((option, index) => (
            <div key={option.key} className="flex items-center gap-2">
              <Input
                aria-label={`선택지 ${index + 1}`}
                value={option.value}
                onChange={(event) => updateOption(option.key, event.target.value)}
                maxLength={COMMUNITY_LIMITS.pollOptionLabelMax}
                placeholder={`선택지 ${index + 1}`}
                aria-invalid={Boolean(errors.options) && !option.value.trim()}
                className="h-11"
              />
              <button
                type="button"
                aria-label={`선택지 ${index + 1} 삭제`}
                onClick={() => removeOption(option.key)}
                disabled={!canRemoveOption}
                className="grid size-10 shrink-0 place-items-center rounded text-[#999] hover:bg-[#f5f5f5] disabled:invisible"
              >
                <X aria-hidden className="size-4" />
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={addOption}
            disabled={!canAddOption}
            className="mr-12 inline-flex h-11 items-center justify-center gap-1.5 rounded-md border border-dashed border-[#ccc] text-sm text-[#555] hover:bg-[#fafafa] disabled:text-[#bbb] disabled:hover:bg-transparent"
          >
            <Plus aria-hidden className="size-4" />
            {canAddOption
              ? "선택지 추가"
              : `선택지는 ${COMMUNITY_LIMITS.pollOptionMax}개까지 넣을 수 있어요`}
          </button>
          {errors.options && (
            <p role="alert" className="text-sm text-red-600">
              {errors.options}
            </p>
          )}
        </fieldset>
      )}

      <Field
        id="community-body"
        label={isPoll ? "설명 (선택)" : "본문"}
        error={errors.body}
        count={`${body.length.toLocaleString("ko-KR")}/${COMMUNITY_LIMITS.bodyMax.toLocaleString("ko-KR")}`}
      >
        <Textarea
          id="community-body"
          value={body}
          onChange={(event) => setBody(event.target.value)}
          maxLength={COMMUNITY_LIMITS.bodyMax}
          placeholder={
            isPoll ? "투표에 대한 설명을 덧붙일 수 있어요." : "무슨 이야기를 나누고 싶은가요?"
          }
          aria-invalid={Boolean(errors.body)}
          aria-describedby={errors.body ? "community-body-error" : undefined}
          className={cn("[field-sizing:fixed] resize-y", isPoll ? "min-h-28" : "min-h-72")}
        />
      </Field>

      <p className="rounded-lg bg-[#f7f7f7] px-4 py-3 text-sm text-[#555]">
        등록한 글은 수정할 수 없어요. 삭제하면 다른 사람에게 보이지 않고 되돌릴 수 없어요. 작성자는
        닉네임으로 표시돼요.
      </p>

      {formError && (
        <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">
          {formError}
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Link
          href={ROUTES.community}
          className="inline-flex h-10 items-center rounded border border-[#e5e5e5] px-5 text-sm text-[#333] hover:bg-[#f5f5f5]"
        >
          취소
        </Link>
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex h-10 items-center rounded bg-primary px-6 text-sm font-semibold text-white hover:bg-primary/90 disabled:opacity-60"
        >
          {submitting ? "등록 중…" : "등록"}
        </button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  count,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  count: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <label htmlFor={id} className="text-sm font-medium text-[#333]">
          {label}
        </label>
        <span className="text-xs text-[#999]">{count}</span>
      </div>
      {children}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
