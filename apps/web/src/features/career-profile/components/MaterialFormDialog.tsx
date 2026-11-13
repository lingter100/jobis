"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { FileUp, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { materialApi, MaterialApiError } from "../api";
import {
  MATERIAL_CATEGORIES,
  categoryLabel,
  fileSize,
  materialDateLabel,
  type CareerMaterial,
  type MaterialCategory,
  type MaterialInput,
} from "../types";
import { materialFileError, materialInputError, normalizeMaterialInput } from "../validation";

const field =
  "w-full min-w-0 rounded-md border border-[#e2e2de] bg-white px-3 py-2 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22] disabled:bg-[#f6f6f4]";

function initialInput(
  item?: CareerMaterial,
  category: MaterialCategory = "CERTIFICATE",
): MaterialInput {
  return item
    ? {
        id: item.id,
        category: item.category,
        title: item.title,
        issuer: item.issuer,
        occurredOn: item.occurredOn,
        expiresOn: item.expiresOn,
        credentialNumber: item.credentialNumber,
        description: item.description,
        linkUrl: item.linkUrl,
        isPrimary: item.isPrimary,
        revision: item.revision,
      }
    : {
        id: crypto.randomUUID(),
        category,
        title: "",
        issuer: null,
        occurredOn: null,
        expiresOn: null,
        credentialNumber: null,
        description: null,
        linkUrl: null,
        isPrimary: false,
        revision: 0,
      };
}

export function MaterialFormDialog({
  item,
  initialCategory,
  mode,
  signal,
  onClose,
  onSaved,
  onExisting,
  onUnauthorized,
}: {
  item?: CareerMaterial;
  initialCategory?: MaterialCategory;
  mode: "create" | "edit" | "replace";
  signal: AbortSignal;
  onClose: () => void;
  onSaved: (category: MaterialCategory) => void;
  onExisting: (item: CareerMaterial) => void;
  onUnauthorized: () => void;
}) {
  const [input, setInput] = useState(() => initialInput(item, initialCategory));
  const [file, setFile] = useState<File | null>(null);
  const [fileInputKey, setFileInputKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [latest, setLatest] = useState<CareerMaterial | null>(null);
  const requestId = useRef(crypto.randomUUID());
  const [startingInput] = useState(() => JSON.stringify(input));
  // 등록 ID는 내용 변경 여부와 무관하며 재시도 시 동일한 ID를 사용한다.
  const dirty =
    file !== null ||
    (mode === "edit" && JSON.stringify(input) !== startingInput) ||
    (mode === "create" &&
      Boolean(
        input.title ||
        input.issuer ||
        input.description ||
        input.linkUrl ||
        input.credentialNumber ||
        input.occurredOn ||
        input.expiresOn,
      ));

  useEffect(() => {
    if (!dirty && !busy) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  const close = () => {
    if (busy) return;
    if (!dirty || window.confirm("저장하지 않은 입력이 있습니다. 닫을까요?")) onClose();
  };

  function chooseFile(next: File | null) {
    setFile(next);
    setError("");
    requestId.current = crypto.randomUUID();
    if (next && mode === "create" && !input.title.trim()) {
      setInput((current) => ({
        ...current,
        title: next.name.replace(/\.[^.]+$/, "").slice(0, 200),
      }));
    }
  }

  function changeCategory(category: MaterialCategory) {
    setInput((current) => ({ ...current, category }));
    if (file && materialFileError(file, category)) {
      setFile(null);
      setFileInputKey((key) => key + 1);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || signal.aborted || conflict) return;
    const normalized = normalizeMaterialInput(input);
    const validation = mode === "replace" ? null : materialInputError(normalized);
    const fileValidation = mode === "edit" ? null : materialFileError(file, input.category);
    if (validation || fileValidation) {
      setError(validation || fileValidation || "");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (mode === "create") await materialApi.create(normalized, file!, signal);
      else if (mode === "edit") await materialApi.update(normalized, signal);
      else await materialApi.replace(input.id, requestId.current, input.revision, file!, signal);
      if (!signal.aborted) onSaved(input.category);
    } catch (reason) {
      if (signal.aborted) return;
      if (reason instanceof MaterialApiError && reason.status === 401) {
        onUnauthorized();
        return;
      }
      if (reason instanceof MaterialApiError && reason.code === "MATERIAL_REVISION_CONFLICT")
        setConflict(true);
      setError(
        reason instanceof Error ? reason.message : "저장하지 못했습니다. 입력은 유지됩니다.",
      );
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  async function compareLatest() {
    setBusy(true);
    try {
      const latestItem = await materialApi.get(input.id, signal);
      if (signal.aborted) return;
      setLatest(latestItem);
    } catch (reason) {
      if (!signal.aborted) {
        if (reason instanceof MaterialApiError && reason.status === 401) onUnauthorized();
        else
          setError(reason instanceof Error ? reason.message : "최신 자료를 불러오지 못했습니다.");
      }
    } finally {
      if (!signal.aborted) setBusy(false);
    }
  }

  const text = (
    name:
      | "title"
      | "issuer"
      | "credentialNumber"
      | "description"
      | "linkUrl"
      | "occurredOn"
      | "expiresOn",
    value: string,
  ) => setInput((current) => ({ ...current, [name]: value || (name === "title" ? "" : null) }));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-[640px]"
        showCloseButton={!busy}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {mode === "create"
              ? "이력 자료 추가"
              : mode === "edit"
                ? "자료 정보 수정"
                : "첨부파일 교체"}
          </DialogTitle>
          <DialogDescription>
            {mode === "replace"
              ? "새 파일은 새 버전으로 저장됩니다. 이전 파일도 버전 기록에서 확인할 수 있어요."
              : "파일과 필요한 정보를 함께 저장하고 지원할 때 다시 활용하세요."}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <fieldset disabled={busy} className="min-w-0 space-y-5">
            {mode !== "replace" && (
              <div>
                <label
                  htmlFor="material-category"
                  className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                >
                  자료 종류
                </label>
                <select
                  id="material-category"
                  className={field}
                  value={input.category}
                  disabled={mode === "edit" && item?.category !== "OTHER"}
                  onChange={(event) => changeCategory(event.target.value as MaterialCategory)}
                >
                  {MATERIAL_CATEGORIES.filter(
                    (category) =>
                      mode !== "edit" ||
                      item?.category !== "OTHER" ||
                      category.value === "OTHER" ||
                      category.value === "LANGUAGE_TEST",
                  ).map((category) => (
                    <option key={category.value} value={category.value}>
                      {category.label}
                    </option>
                  ))}
                </select>
                {mode === "edit" && item?.category === "OTHER" && (
                  <p className="mt-1 text-xs text-[#8a8c95]">
                    어학 성적표라면 종류를 바로잡을 수 있어요. 첨부파일은 그대로 유지돼요.
                  </p>
                )}
              </div>
            )}
            {mode !== "edit" && (
              <div className="rounded-md border border-dashed border-[#d8d8d4] bg-[#f6f6f4] p-4">
                <label
                  htmlFor="material-file"
                  className="mb-2 flex items-center gap-2 text-[13px] font-semibold"
                >
                  <FileUp className="size-4 text-[#5c5e68]" aria-hidden />
                  {mode === "replace" ? "새 첨부파일" : "첨부파일"}{" "}
                  <span className="text-xs font-normal text-[#b0452f]">필수</span>
                </label>
                <input
                  key={fileInputKey}
                  id="material-file"
                  type="file"
                  accept={input.category === "PHOTO" ? ".jpg,.jpeg,.png" : ".pdf,.jpg,.jpeg,.png"}
                  className="block w-full min-w-0 text-[13px] text-[#5c5e68] file:mr-3 file:h-8 file:rounded-md file:border file:border-solid file:border-[#d8d8d4] file:bg-white file:px-3 file:text-[13px] file:font-semibold file:text-[#1c1d22]"
                  onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
                />
                <p className="mt-2 text-xs text-[#8a8c95]">
                  {input.category === "PHOTO" ? "JPG, PNG" : "PDF, JPG, PNG"} · 파일당 최대 10 MB
                </p>
                {file && (
                  <p className="mt-2 text-[13px] break-all text-[#1c1d22]">
                    {file.name} · {fileSize(file.size)}
                  </p>
                )}
              </div>
            )}
            {mode !== "replace" && (
              <>
                <div>
                  <label
                    htmlFor="material-title"
                    className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                  >
                    자료 제목 <span className="text-xs font-normal text-[#b0452f]">필수</span>
                  </label>
                  <input
                    id="material-title"
                    required
                    maxLength={200}
                    className={field}
                    value={input.title}
                    onChange={(event) => text("title", event.target.value)}
                    placeholder={`${categoryLabel(input.category)} 제목을 입력해 주세요`}
                  />
                </div>
                {input.category !== "PHOTO" && input.category !== "PORTFOLIO" && (
                  <>
                    <div>
                      <label
                        htmlFor="material-issuer"
                        className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                      >
                        {input.category === "AWARD" ? "주최·수여기관" : "발급기관"}
                      </label>
                      <input
                        id="material-issuer"
                        maxLength={200}
                        className={field}
                        value={input.issuer ?? ""}
                        onChange={(event) => text("issuer", event.target.value)}
                        placeholder="선택 입력"
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="material-occurred"
                          className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                        >
                          {materialDateLabel(input.category)}
                        </label>
                        <input
                          id="material-occurred"
                          type="date"
                          className={field}
                          value={input.occurredOn ?? ""}
                          onChange={(event) => text("occurredOn", event.target.value)}
                        />
                      </div>
                      {input.category === "CERTIFICATE" && (
                        <div>
                          <label
                            htmlFor="material-expires"
                            className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                          >
                            만료일
                          </label>
                          <input
                            id="material-expires"
                            type="date"
                            className={field}
                            value={input.expiresOn ?? ""}
                            min={input.occurredOn ?? undefined}
                            onChange={(event) => text("expiresOn", event.target.value)}
                          />
                        </div>
                      )}
                    </div>
                    {input.category === "CERTIFICATE" && (
                      <div>
                        <label
                          htmlFor="material-number"
                          className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                        >
                          자격번호
                        </label>
                        <input
                          id="material-number"
                          maxLength={200}
                          className={field}
                          value={input.credentialNumber ?? ""}
                          onChange={(event) => text("credentialNumber", event.target.value)}
                          placeholder="선택 입력"
                        />
                      </div>
                    )}
                  </>
                )}
                {input.category === "PORTFOLIO" && (
                  <div>
                    <label
                      htmlFor="material-link"
                      className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                    >
                      관련 링크
                    </label>
                    <input
                      id="material-link"
                      type="url"
                      maxLength={2000}
                      className={field}
                      value={input.linkUrl ?? ""}
                      onChange={(event) => text("linkUrl", event.target.value)}
                      placeholder="https://github.com/… 또는 Notion 주소"
                    />
                  </div>
                )}
                <div>
                  <label
                    htmlFor="material-description"
                    className="mb-1.5 block text-[13px] font-medium text-[#5c5e68]"
                  >
                    설명·메모
                  </label>
                  <textarea
                    id="material-description"
                    rows={3}
                    maxLength={5000}
                    className={field}
                    value={input.description ?? ""}
                    onChange={(event) => text("description", event.target.value)}
                    placeholder="자료에 대한 설명을 남겨 주세요. (선택)"
                  />
                </div>
                {input.category === "PHOTO" && (
                  <label className="flex items-center gap-2 text-[13px]">
                    <input
                      type="checkbox"
                      checked={input.isPrimary}
                      onChange={(event) =>
                        setInput((current) => ({ ...current, isPrimary: event.target.checked }))
                      }
                      className="size-4 accent-primary"
                    />
                    대표 증명사진으로 지정
                  </label>
                )}
              </>
            )}
          </fieldset>
          {error && (
            <div
              role="alert"
              className="rounded-md bg-[#fbeeea] px-3.5 py-2.5 text-[13px] text-[#b0452f]"
            >
              {error}
              {conflict && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2"
                  disabled={busy}
                  onClick={compareLatest}
                >
                  최신 버전 확인
                </Button>
              )}
              {latest && (
                <div className="mt-2 space-y-3 rounded-md border border-[#ececea] bg-white p-3.5 text-[13px] text-[#1c1d22]">
                  <p className="font-semibold">서버에 저장된 최신 내용</p>
                  <dl className="space-y-1 break-words text-[#5c5e68]">
                    <div>
                      <dt className="inline font-medium">제목: </dt>
                      <dd className="inline">{latest.title}</dd>
                    </div>
                    {latest.issuer && (
                      <div>
                        <dt className="inline font-medium">기관: </dt>
                        <dd className="inline">{latest.issuer}</dd>
                      </div>
                    )}
                    {latest.occurredOn && (
                      <div>
                        <dt className="inline font-medium">
                          {materialDateLabel(latest.category)}:{" "}
                        </dt>
                        <dd className="inline">{latest.occurredOn}</dd>
                      </div>
                    )}
                    {latest.expiresOn && (
                      <div>
                        <dt className="inline font-medium">만료일: </dt>
                        <dd className="inline">{latest.expiresOn}</dd>
                      </div>
                    )}
                    {latest.credentialNumber && (
                      <div>
                        <dt className="inline font-medium">자격번호: </dt>
                        <dd className="inline">{latest.credentialNumber}</dd>
                      </div>
                    )}
                    {latest.linkUrl && (
                      <div>
                        <dt className="inline font-medium">링크: </dt>
                        <dd className="inline break-all">{latest.linkUrl}</dd>
                      </div>
                    )}
                    {latest.description && (
                      <div>
                        <dt className="font-medium">설명:</dt>
                        <dd className="max-h-32 overflow-y-auto whitespace-pre-wrap">
                          {latest.description}
                        </dd>
                      </div>
                    )}
                    {latest.category === "PHOTO" && (
                      <div>
                        <dt className="inline font-medium">대표 사진: </dt>
                        <dd className="inline">{latest.isPrimary ? "지정됨" : "지정되지 않음"}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="inline font-medium">파일: </dt>
                      <dd className="inline">
                        {latest.currentFile.name} · v{latest.currentFile.version}
                      </dd>
                    </div>
                  </dl>
                  {mode === "create" ? (
                    <div className="space-y-2">
                      <p>
                        이 등록 요청으로 이미 저장된 자료가 있습니다. 지금 입력한 변경 사항은 아직
                        반영되지 않았습니다. 목록에서 정보 수정이나 파일 교체를 진행해 주세요.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => onExisting(latest)}
                      >
                        이미 저장된 자료 보기
                      </Button>
                    </div>
                  ) : latest.deletedAt ? (
                    <p className="text-[#b0452f]">
                      다른 창에서 삭제한 자료입니다. 목록의 휴지통에서 확인해 주세요.
                    </p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setInput((current) => ({ ...current, revision: latest.revision }));
                          requestId.current = crypto.randomUUID();
                          setLatest(null);
                          setConflict(false);
                          setError("현재 입력을 유지했습니다. 검토한 뒤 저장해 주세요.");
                        }}
                      >
                        현재 입력 유지
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setInput(initialInput(latest));
                          requestId.current = crypto.randomUUID();
                          setLatest(null);
                          setConflict(false);
                          setError("");
                        }}
                      >
                        최신 내용 불러오기
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-[#f0f0ee] pt-4">
            <Button type="button" variant="outline" disabled={busy} onClick={close}>
              취소
            </Button>
            <Button type="submit" disabled={busy || conflict}>
              {busy ? (
                <>
                  <LoaderCircle className="size-4 animate-spin" aria-hidden />
                  {mode === "edit" ? "저장 중…" : "업로드·저장 중…"}
                </>
              ) : mode === "replace" ? (
                "새 버전 저장"
              ) : (
                "자료 저장"
              )}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
