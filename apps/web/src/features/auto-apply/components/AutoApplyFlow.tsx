"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ROUTES } from "@/constants/routes";
import { useAuth } from "@/features/auth/components/AuthProvider";
import { coverLetterApi, type DraftSummary, type StoredDraft } from "@/features/cover-letter/api";
import { type CareerMaterial, categoryLabel } from "@/features/career-profile/types";
import { personalRequest } from "@/features/personal-api";
import {
  applicationProfileApi,
  type ApplicationProfile,
  type ProfileSection,
} from "@/features/application-profile/api";
import { useJobPosting, useJobPostings } from "@/features/job-posting/api";
import { useIsDesktop } from "@/lib/desktop";
import { DesktopAppStatus } from "./DesktopAppStatus";
import { LocalAutomationPanel } from "./LocalAutomationPanel";
import { InputFieldReview } from "./InputFieldReview";
import { DraftSavePanel } from "./DraftSavePanel";
import {InterruptedInputHistory} from './InterruptedInputHistory';
import type { SelectedMaterial } from "../input-review";

type Catalog = { ownerId: string; documents: DraftSummary[]; files: CareerMaterial[] };
type Preview = {
  status: "ready_for_field_review" | "needs_review";
  previewHash: string;
  checkedAt: string;
  issues: { materialRef: string; code: string }[];
  inputAuthorized: false;
  submissionAuthorized: false;
  materials: SelectedMaterial[];
};
const control = "w-full rounded border border-[#ddd] bg-white px-3 py-2 text-sm";

/** 웹과 웹 포함 PC 앱에서 같은 중앙 원본을 고른다. 자료 검토와 사이트 입력 승인은 분리한다. */
export function AutoApplyFlow() {
  const auth = useAuth();
  const params = useSearchParams();
  if (auth.status !== "authenticated" || !auth.user)
    return <p className="p-6">로그인 후 본인의 저장된 자료로 자동입력을 준비할 수 있습니다.</p>;
  return (
    <OwnedFlow
      key={auth.user.id}
      ownerId={String(auth.user.id)}
      initialJob={params.get("jobId") ?? ""}
      initialPosition={params.get("positionId") ?? ""}
    />
  );
}

function OwnedFlow({
  ownerId,
  initialJob,
  initialPosition,
}: {
  ownerId: string;
  initialJob: string;
  initialPosition: string;
}) {
  const desktop = useIsDesktop();
  const jobs = useJobPostings();
  const [jobId, setJobId] = useState(initialJob);
  const [positionId, setPositionId] = useState(initialPosition);
  const posting = useJobPosting(jobId || null);
  const [keyword, setKeyword] = useState("");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [letterId, setLetterId] = useState("");
  const [loaded, setLoaded] = useState<StoredDraft | null>(null);
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [profile, setProfile] = useState<ApplicationProfile | null>(null);
  const [profileSchema, setProfileSchema] = useState<ProfileSection[]>([]);
  const [profileKeys, setProfileKeys] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ key: string; value: Preview } | null>(null);
  const lifetimeRef = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetimeRef.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    personalRequest<Catalog>(
      `/automation-material-previews/catalog?expectedOwnerId=${encodeURIComponent(ownerId)}`,
      controller.signal,
    )
      .then((value) => {
        if (controller.signal.aborted) return;
        if (value.ownerId !== ownerId)
          throw new Error("로그인 계정이 변경됐습니다. 새로고침해 주세요.");
        setCatalog(value);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "자료 목록을 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [ownerId, refresh]);
  useEffect(() => {
    if (!letterId) return;
    const controller = new AbortController();
    coverLetterApi
      .get(letterId, controller.signal)
      .then((value) => {
        if (controller.signal.aborted) return;
        if (value.ownerId !== ownerId)
          throw new Error("로그인 계정이 변경됐습니다. 새로고침해 주세요.");
        setLoaded(value);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "자기소개서를 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [letterId, ownerId, refresh]);
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      applicationProfileApi.get(ownerId, controller.signal),
      applicationProfileApi.schema(controller.signal),
    ])
      .then(([value, schema]) => {
        if (controller.signal.aborted) return;
        if (value.ownerId !== ownerId) throw new Error("로그인 계정이 변경됐습니다.");
        setProfile(value);
        setProfileSchema(schema);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(reason instanceof Error ? reason.message : "이력을 불러오지 못했습니다.");
      });
    return () => controller.abort();
  }, [ownerId, refresh]);
  const currentPosting =
    posting.status === "ready" && posting.data.id === jobId ? posting.data : null;
  const currentPosition = currentPosting?.positions.find((value) => value.id === positionId);
  const letter = loaded?.id === letterId ? loaded : null;
  const eligible = (item: DraftSummary | StoredDraft) =>
    (!item.jobPostingId || item.jobPostingId === jobId) &&
    (!item.positionId || item.positionId === positionId);
  const selected = catalog?.files.filter((file) => fileIds.includes(file.id)) ?? [];
  const profileOptions =
    profile?.rows.flatMap((row) => {
      const section = profileSchema.find((s) => s.kind === row.kind);
      return (section?.fields ?? [])
        .filter((field) => !!row.values[field.key]?.trim())
        .map((field) => ({
          key: `${row.id}:${field.key}`,
          rowId: row.id,
          fieldKey: field.key,
          label: `${section?.label} · ${row.title} · ${field.label}`,
          text: row.values[field.key],
        }));
    }) ?? [];
  const input = {
    expectedOwnerId: ownerId,
    postingId: jobId,
    positionId,
    answers:
      letter && eligible(letter)
        ? letter.items.map((item) => ({
            documentId: letter.id,
            itemId: item.id,
            revision: letter.revision,
          }))
        : [],
    files: selected.map((file) => ({
      materialId: file.id,
      fileId: file.currentFile.id,
      revision: file.revision,
    })),
    profile: profileOptions
      .filter((option) => profileKeys.includes(option.key))
      .map((option) => ({
        rowId: option.rowId,
        fieldKey: option.fieldKey,
        revision: profile!.revision,
      })),
  };
  const selectionKey = JSON.stringify(input);
  const textSelectionCount = input.profile.length + input.answers.length;
  const selectionLimitExceeded = textSelectionCount > 160 || input.answers.length > 60;
  const currentPreview = preview?.key === selectionKey ? preview.value : null;
  async function inspectMaterials() {
    if (
      busy ||
      selectionLimitExceeded ||
      !currentPosition ||
      (!input.answers.length && !input.files.length && !input.profile.length) ||
      !lifetimeRef.current
    )
      return;
    setBusy(true);
    setError("");
    setPreview(null);
    const signal = lifetimeRef.current.signal;
    try {
      const value = await personalRequest<Preview>(
        "/automation-material-previews",
        signal,
        "POST",
        input,
      );
      if (!signal.aborted) setPreview({ key: selectionKey, value });
    } catch (reason) {
      if (!signal.aborted)
        setError(reason instanceof Error ? reason.message : "자료를 확인하지 못했습니다.");
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }
  const candidates =
    jobs.status === "ready"
      ? jobs.data.items
          .filter((job) => !keyword || `${job.companyName} ${job.title}`.includes(keyword))
          .slice(0, 30)
      : [];
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-2xl font-bold">지원서 자동 입력</h1>
        <p className="mt-1 text-sm text-[#555]">
          저장한 답변과 첨부파일을 확인하고, 지원 페이지에 넣을 자료를 준비하세요.
        </p>
      </div>
      <DesktopAppStatus isDesktop={desktop} />
      <LocalAutomationPanel />
      {error && (
        <p role="alert" className="rounded border border-red-300 bg-red-50 p-3 text-sm">
          {error}{" "}
          <button
            onClick={() => {
              setError("");
              setPreview(null);
              setRefresh((v) => v + 1);
            }}
            className="underline"
          >
            자료 다시 불러오기
          </button>
        </p>
      )}
      <section aria-label="공고와 직무 선택" className="rounded-lg bg-white p-5">
        <h2 className="mb-3 text-lg font-semibold">1. 공고와 직무 선택</h2>
        <input
          aria-label="공고 검색"
          className={control}
          placeholder="기업명 또는 공고 제목"
          value={keyword}
          onChange={(event) => setKeyword(event.target.value)}
        />
        {jobs.status === "error" && <p role="alert">{jobs.message}</p>}
        <select
          aria-label="지원 공고"
          className={`${control} mt-2`}
          value={jobId}
          onChange={(event) => {
            setJobId(event.target.value);
            setPositionId("");
            setLetterId("");
            setFileIds([]);
            setProfileKeys([]);
            setPreview(null);
          }}
        >
          <option value="">공고를 선택하세요</option>
          {jobId && !candidates.some((job) => job.id === jobId) && (
            <option value={jobId}>{currentPosting?.title ?? "선택한 공고"}</option>
          )}
          {candidates.map((job) => (
            <option key={job.id} value={job.id}>
              {job.companyName} · {job.title}
            </option>
          ))}
        </select>
        <p className="my-2 text-xs text-[#777]">검색 결과 중 최대 30개를 표시합니다.</p>
        <select
          aria-label="지원 직무"
          className={control}
          value={positionId}
          disabled={!currentPosting}
          onChange={(event) => {
            setPositionId(event.target.value);
            setLetterId("");
            setFileIds([]);
            setPreview(null);
          }}
        >
          <option value="">직무를 선택하세요</option>
          {currentPosting?.positions.map((position) => (
            <option key={position.id} value={position.id}>
              {position.name}
            </option>
          ))}
        </select>
        {jobId && posting.status === "error" && <p role="alert">{posting.message}</p>}
      </section>
      <section aria-label="저장된 자소서와 첨부 선택" className="rounded-lg bg-white p-5">
        <h2 className="mb-3 text-lg font-semibold">2. 저장된 자소서와 첨부 선택</h2>
        <select
          aria-label="저장된 자기소개서"
          className={control}
          value={letterId}
          disabled={!currentPosition || !catalog}
          onChange={(event) => {
            setLetterId(event.target.value);
            setPreview(null);
          }}
        >
          <option value="">자기소개서를 선택하세요</option>
          {catalog?.documents.filter(eligible).map((doc) => (
            <option key={doc.id} value={doc.id}>
              {doc.title} · 문항 {doc.itemCount}개
            </option>
          ))}
        </select>
        <p className="my-2 text-xs text-[#777]">
          선택한 공고·직무에 해당하거나 특정 공고에 묶이지 않은 자소서만 표시합니다.{" "}
          <Link href={ROUTES.coverLetters} className="underline">
            자소서 관리
          </Link>
        </p>
        {letter && eligible(letter) && (
          <ol className="space-y-3">
            {letter.items.map((item, index) => (
              <li key={item.id} className="rounded border border-[#eee] p-3">
                <p className="font-semibold">
                  {index + 1}. {item.question || "문항 미작성"}
                </p>
                <p className="mt-2 text-sm whitespace-pre-wrap">{item.answer || "답변 미작성"}</p>
              </li>
            ))}
          </ol>
        )}
        <h3 className="mt-4 mb-2 font-semibold">첨부 자료</h3>
        {!catalog && !error && <p>자료를 불러오는 중입니다…</p>}
        {catalog?.files.map((file) => (
          <label
            key={file.id}
            className="mb-2 flex items-center gap-2 rounded border border-[#eee] p-3 text-sm"
          >
            <input
              type="checkbox"
              disabled={!currentPosition}
              checked={fileIds.includes(file.id)}
              onChange={(event) => {
                setFileIds((ids) =>
                  event.target.checked ? [...ids, file.id] : ids.filter((id) => id !== file.id),
                );
                setPreview(null);
              }}
            />
            <span>
              {categoryLabel(file.category)} · {file.title}
              <span className="block text-xs text-[#777]">{file.currentFile.name}</span>
            </span>
          </label>
        ))}
        {catalog?.files.length === 0 && <p className="text-sm">등록된 첨부 자료가 없습니다.</p>}
        <Link href={ROUTES.careerProfile} className="text-sm underline">
          사진·증빙 자료 관리
        </Link>
        <h3 className="mt-5 mb-2 font-semibold">저장된 지원 이력</h3>
        <p className="mb-2 text-sm text-[#666]">
          이번 지원에 쓸 항목만 선택하세요. 같은 이름의 학교·경력 항목도 구분 이름과 원문을 확인해
          주세요.
        </p>
        <p className="mb-2 text-sm text-[#666]">이력과 답변 {textSelectionCount}/160개 선택</p>
        {profileOptions.map((option) => (
          <label
            key={option.key}
            className="mb-2 flex items-start gap-2 rounded border border-[#eee] p-3 text-sm"
          >
            <input
              type="checkbox"
              aria-label={option.label}
              disabled={
                !currentPosition ||
                (!profileKeys.includes(option.key) && textSelectionCount >= 160)
              }
              checked={profileKeys.includes(option.key)}
              onChange={(event) => {
                setProfileKeys((old) =>
                  event.target.checked
                    ? [...old, option.key]
                    : old.filter((key) => key !== option.key),
                );
                setPreview(null);
              }}
            />
            <span>
              {option.label}
              <span className="mt-1 block whitespace-pre-wrap text-[#666]">{option.text}</span>
            </span>
          </label>
        ))}
        {profile && !profileOptions.length && (
          <p className="mb-2 text-sm">아직 저장된 지원 이력 항목이 없습니다.</p>
        )}
        <Link href={ROUTES.careerProfile} className="text-sm underline">
          학력·경력 등 지원 이력 관리
        </Link>
      </section>
      <section aria-label="선택 자료 확인" className="rounded-lg bg-white p-5">
        <h2 className="mb-3 text-lg font-semibold">3. 선택 자료 확인</h2>
        {selectionLimitExceeded && (
          <p role="alert" className="mb-3 text-sm text-red-700">
            이력과 답변은 합계 160개, 답변은 최대 60개까지 선택할 수 있습니다. 이번 지원에 필요한 자료를 골라 주세요.
          </p>
        )}
        <button
          type="button"
          onClick={() => void inspectMaterials()}
          disabled={
            busy ||
            selectionLimitExceeded ||
            !currentPosition ||
            (!input.answers.length && !input.files.length && !input.profile.length)
          }
          className="rounded bg-primary px-5 py-3 text-white disabled:opacity-40"
        >
          {busy ? "확인 중…" : "최신 저장본 확인"}
        </button>
        {currentPreview && (
          <div role="status" className="mt-3 rounded bg-ivory p-3 text-sm">
            <p>
              {currentPreview.status === "ready_for_field_review"
                ? "선택한 자료의 소유자와 저장 버전을 확인했습니다."
                : "입력 전에 자료를 보완해야 합니다."}
            </p>
            {currentPreview.issues.map((issue, index) => (
              <p key={index}>
                {issue.code === "ANSWER_INCOMPLETE"
                  ? "비어 있는 문항 또는 답변을 작성해 주세요."
                  : issue.code === "PROFILE_VALUE_EMPTY"
                    ? "비어 있는 지원 이력 항목을 확인해 주세요."
                    : issue.code === "FILE_PURPOSE_UNCONFIRMED"
                      ? "용도가 ‘기타’인 파일은 어느 칸에 넣을지 확인이 필요합니다."
                      : "자료를 다시 확인해 주세요."}
              </p>
            ))}
            <p className="mt-2">
              이 단계에서는 선택한 자료의 원문과 버전을 확인합니다. 실제 입력 진행 상황은 아래 PC
              작업에서 확인해 주세요.
            </p>
          </div>
        )}
        <p className="mt-3 text-sm text-[#777]">
          저장한 원문을 임의로 고치거나 줄이지 않습니다. 최종 제출은 실행하지 않습니다.
        </p>
      </section>
      {currentPreview?.status === "ready_for_field_review" && (
        <InputFieldReview
          key={selectionKey + currentPreview.previewHash}
          selection={input}
          materials={currentPreview.materials}
          previewHash={currentPreview.previewHash}
          targetSummary={currentPosting && currentPosition ? {
            company: currentPosting.companyName,
            posting: currentPosting.title,
            position: currentPosition.name,
          } : undefined}
        />
      )}
      <DraftSavePanel key={`${ownerId}:${jobId}:${positionId}`} selection={input} materials={currentPreview?.materials ?? []} />
      <InterruptedInputHistory key={`${ownerId}:${jobId}:${positionId}`} ownerId={ownerId} postingId={jobId} positionId={positionId}/>
    </div>
  );
}
