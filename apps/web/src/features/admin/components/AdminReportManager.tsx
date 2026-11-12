"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import { MemberStatusBadge } from "@/features/admin/components/MemberStatusControls";
import { RevealableEmail } from "@/features/admin/components/RevealableEmail";
import { SANCTION_LABEL, SANCTION_TYPES, type SanctionType } from "@/features/admin/member-api";
import {
  REPORT_STATUS_LABEL,
  REPORT_TARGET_LABEL,
  adminReportApi,
  type ReportAction,
  type ReportBundle,
  type ReportBundlePage,
  type ReportDetail,
  type ReportStatus,
  type ReportTargetType,
} from "@/features/admin/report-api";
import { formatDateTime } from "@/lib/date";
import { cn } from "@/lib/utils";

const STATUS_TABS: ReportStatus[] = ["RECEIVED", "RESOLVED", "REJECTED"];
const TARGET_TYPES: ReportTargetType[] = ["POST", "COMMENT", "MEMBER"];

const STATUS_STYLE: Record<ReportStatus, string> = {
  RECEIVED: "bg-[#fbeeea] text-[#b0452f]",
  RESOLVED: "bg-[#f1f1ee] text-primary",
  REJECTED: "bg-[#f1f1ee] text-[#5c5e68]",
};

const ACTION_LABEL: Record<ReportAction, string> = {
  hide: "숨김",
  restore: "복구",
  "suspend-member": "제재",
  reject: "조치 없음",
};

const ACTION_PLACEHOLDER: Record<ReportAction, string> = {
  hide: "숨김 사유 (예: 광고 글)",
  restore: "복구 사유 (예: 오판)",
  "suspend-member": "회원에게 보이는 제재 사유 (예: 사칭 계정)",
  reject: "사유 (예: 규칙 위반 아님)",
};

const bundleKey = (bundle: { targetType: ReportTargetType; targetId: number }) =>
  `${bundle.targetType}-${bundle.targetId}`;

/**
 * SC-34 신고 관리 (WF-ADM-13). 같은 대상의 신고를 묶어 보여 주고 숨김·복구·이용 정지·조치 없음으로 처리한다.
 * 처리 사유는 감사 로그에 남는다.
 */
export function AdminReportManager() {
  const [status, setStatus] = useState<ReportStatus>("RECEIVED");
  const [targetType, setTargetType] = useState<ReportTargetType | null>(null);
  const [items, setItems] = useState<ReportBundle[]>([]);
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [listError, setListError] = useState("");
  const [selected, setSelected] = useState<ReportBundle | null>(null);

  const applyPage = useCallback((nextPage: number, result: ReportBundlePage) => {
    setItems((current) => (nextPage === 0 ? result.items : [...current, ...result.items]));
    setPage(nextPage);
    setHasNext(result.hasNext);
    setListError("");
  }, []);

  useEffect(() => {
    let active = true;
    adminReportApi.list(0, status, targetType).then(
      (result) => active && applyPage(0, result),
      (caught: unknown) => active && setListError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [applyPage, status, targetType]);

  const loadPage = async (nextPage: number) => {
    try {
      applyPage(nextPage, await adminReportApi.list(nextPage, status, targetType));
    } catch (caught) {
      setListError(adminErrorMessage(caught));
    }
  };

  /** 처리 결과로 목록 행의 대상 상태를 맞춘다. 상태 탭과 달라진 묶음은 다음 조회 때 빠진다. */
  const updateRow = (detail: ReportDetail) =>
    setItems((current) =>
      current.map((item) =>
        bundleKey(item) === bundleKey(detail) ? { ...item, target: detail.target } : item,
      ),
    );

  return (
    <section className="px-6 py-8">
      <h1 className="text-[15px] font-semibold text-navy">신고 관리</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        같은 대상에 들어온 신고를 묶어 한 번에 처리해요. 숨긴 글·댓글은 커뮤니티에서 바로 빠지고,
        숨긴 댓글은 글의 댓글 수에서도 빠져요.
      </p>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label="처리 상태">
          {STATUS_TABS.map((value) => (
            <button
              key={value}
              type="button"
              role="tab"
              aria-selected={status === value}
              onClick={() => {
                setStatus(value);
                setSelected(null);
              }}
              className={cn(
                "rounded-full border px-3 py-1.5 text-sm",
                status === value
                  ? "border-navy bg-navy text-white"
                  : "border-[#e2e2de] bg-white text-[#5c5e68] hover:bg-[#f6f6f4]",
              )}
            >
              {REPORT_STATUS_LABEL[value]}
            </button>
          ))}
        </div>
        <NativeSelect
          aria-label="신고 대상"
          value={targetType ?? ""}
          onChange={(event) => {
            setTargetType((event.target.value || null) as ReportTargetType | null);
            setSelected(null);
          }}
        >
          <option value="">전체 대상</option>
          {TARGET_TYPES.map((value) => (
            <option key={value} value={value}>
              {REPORT_TARGET_LABEL[value]}
            </option>
          ))}
        </NativeSelect>
      </div>

      <div className="mt-4 grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="rounded border border-[#ececea] bg-white">
          {listError && (
            <p role="alert" className="px-4 py-3 text-sm text-[#b0452f]">
              {listError}
            </p>
          )}
          {!listError && items.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-[#5c5e68]">해당하는 신고가 없어요.</p>
          )}
          <ul>
            {items.map((item) => (
              <li key={bundleKey(item)} className="border-b border-[#f0f0ee] last:border-b-0">
                <button
                  type="button"
                  onClick={() => setSelected(item)}
                  className={cn(
                    "block w-full px-4 py-3 text-left hover:bg-[#f6f6f4]",
                    selected && bundleKey(selected) === bundleKey(item) && "bg-[#f6f6f4]",
                  )}
                >
                  <span className="flex items-center gap-2">
                    <span className="rounded bg-[#f1f1ee] px-2 py-0.5 text-xs font-semibold text-navy">
                      {REPORT_TARGET_LABEL[item.targetType]}
                    </span>
                    <TargetState bundle={item} />
                    <span className="ml-auto text-xs font-semibold text-[#b0452f]">
                      신고 {item.reportCount}건
                    </span>
                  </span>
                  <span className="mt-1 block truncate text-sm text-[#1c1d22]">
                    {item.target.exists ? item.target.summary : "삭제된 대상"}
                  </span>
                  <span className="mt-0.5 block text-xs text-[#8a8c95]">
                    마지막 신고 {formatDateTime(item.lastReportedAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hasNext && (
            <div className="border-t border-[#ececea] p-3 text-center">
              <Button variant="outline" size="sm" onClick={() => void loadPage(page + 1)}>
                더 보기
              </Button>
            </div>
          )}
        </div>

        <div className="rounded border border-[#ececea] bg-white p-5">
          {selected === null ? (
            <p className="py-16 text-center text-sm text-[#5c5e68]">왼쪽에서 신고를 골라 주세요.</p>
          ) : (
            <BundleDetail
              key={bundleKey(selected)}
              targetType={selected.targetType}
              targetId={selected.targetId}
              onChange={updateRow}
            />
          )}
        </div>
      </div>
    </section>
  );
}

/** 대상의 지금 상태. 글·댓글은 숨김·작성자 삭제 여부, 사용자는 회원 상태. */
function TargetState({ bundle }: { bundle: Pick<ReportBundle, "targetType" | "target"> }) {
  const { target } = bundle;
  if (!target.exists) return null;
  if (bundle.targetType === "MEMBER") {
    return target.memberStatus ? <MemberStatusBadge status={target.memberStatus} /> : null;
  }
  const badgeClass = "rounded bg-[#f1f1ee] px-2 py-0.5 text-xs font-semibold text-[#5c5e68]";
  if (!target.hidden && !target.authorDeleted) return null;
  return (
    <>
      {target.hidden && <span className={badgeClass}>숨김</span>}
      {target.authorDeleted && (
        <span className={badgeClass}>
          {bundle.targetType === "POST" ? "작성자 삭제" : "글 작성자 삭제"}
        </span>
      )}
    </>
  );
}

function BundleDetail({
  targetType,
  targetId,
  onChange,
}: {
  targetType: ReportTargetType;
  targetId: number;
  onChange: (detail: ReportDetail) => void;
}) {
  const [detail, setDetail] = useState<ReportDetail | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    adminReportApi.get(targetType, targetId).then(
      (result) => active && setDetail(result),
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [targetType, targetId]);

  if (error && !detail) {
    return (
      <p role="alert" className="text-sm text-[#b0452f]">
        {error}
      </p>
    );
  }
  if (!detail) return <p className="text-sm text-[#5c5e68]">불러오는 중...</p>;

  const { target } = detail;
  const actions: ReportAction[] = [];
  if (target.exists && targetType !== "MEMBER") {
    if (target.hidden) actions.push("restore");
    else if (detail.pendingCount > 0) actions.push("hide");
  }
  if (
    target.exists &&
    targetType === "MEMBER" &&
    detail.pendingCount > 0 &&
    target.memberStatus === "ACTIVE"
  ) {
    actions.push("suspend-member");
  }
  if (detail.pendingCount > 0) actions.push("reject");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="flex items-center gap-2">
            <span className="rounded bg-[#f1f1ee] px-2 py-0.5 text-xs font-semibold text-navy">
              {REPORT_TARGET_LABEL[targetType]} #{targetId}
            </span>
            <TargetState bundle={detail} />
            {detail.pendingCount > 0 && (
              <span className="text-xs font-semibold text-[#b0452f]">
                접수 {detail.pendingCount}건
              </span>
            )}
          </p>
          {target.memberId !== null && (
            <p className="mt-1 text-xs text-[#8a8c95]">
              {targetType === "MEMBER" ? "신고된 회원" : "작성자"} {target.memberNickname} ·{" "}
              {target.memberEmail && (
                <RevealableEmail
                  memberId={target.memberId}
                  maskedEmail={target.memberEmail}
                  size="xs"
                />
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {target.memberId !== null && (
            <Button asChild variant="outline" size="sm">
              <Link href={ROUTES.adminUserView(target.memberId)}>회원 상세 보기</Link>
            </Button>
          )}
          {target.postId !== null &&
            !target.authorDeleted &&
            !(targetType === "POST" && target.hidden) && (
              <Button asChild variant="outline" size="sm">
                <a href={ROUTES.communityView(target.postId)} target="_blank" rel="noreferrer">
                  <ExternalLink aria-hidden />
                  커뮤니티 글 보기
                </a>
              </Button>
            )}
        </div>
      </div>

      {targetType !== "MEMBER" && (
        <div className="rounded bg-[#f6f6f4] px-4 py-3">
          {!target.exists ? (
            <p className="text-sm text-[#5c5e68]">대상이 남아 있지 않아요.</p>
          ) : (
            <>
              <p className="text-xs text-[#8a8c95]">
                {targetType === "POST" ? "글" : `댓글 · 글 "${detail.postTitle ?? ""}"`}
              </p>
              {targetType === "POST" && (
                <p className="mt-1 font-semibold text-[#1c1d22]">{target.summary}</p>
              )}
              <p className="mt-1 text-sm leading-relaxed whitespace-pre-wrap text-[#1c1d22]">
                {detail.body}
              </p>
            </>
          )}
        </div>
      )}

      <div className="border-t border-[#f0f0ee] pt-4">
        <p className="text-sm font-medium text-[#1c1d22]">신고 {detail.reports.length}건</p>
        <ul className="mt-2 space-y-2">
          {detail.reports.map((report) => (
            <li key={report.id} className="rounded border border-[#f0f0ee] px-3 py-2">
              <p className="flex flex-wrap items-center gap-2 text-xs text-[#8a8c95]">
                <span
                  className={cn("rounded px-2 py-0.5 font-semibold", STATUS_STYLE[report.status])}
                >
                  {REPORT_STATUS_LABEL[report.status]}
                </span>
                {report.reporterNickname ?? `회원 #${report.reporterId}`} ·{" "}
                {formatDateTime(report.createdAt)}
                {report.handledAt &&
                  ` · 처리 ${report.handledByNickname ?? ""} ${formatDateTime(report.handledAt)}`}
              </p>
              <p className="mt-1 text-sm whitespace-pre-wrap text-[#1c1d22]">{report.reason}</p>
            </li>
          ))}
        </ul>
      </div>

      {actions.length > 0 ? (
        <ActionBar
          actions={actions}
          onAct={async (action, reason, sanctionType) => {
            const result = await adminReportApi.act(
              targetType,
              targetId,
              action,
              reason,
              sanctionType,
            );
            setDetail(result);
            onChange(result);
          }}
        />
      ) : (
        <p className="rounded bg-[#f6f6f4] px-4 py-3 text-sm text-[#5c5e68]">
          처리할 접수 신고가 없어요.
          {targetType === "MEMBER" &&
            target.memberStatus === "SUSPENDED" &&
            " 정지 해제는 회원 관리에서 할 수 있어요."}
        </p>
      )}
    </div>
  );
}

/** 처리 버튼. 고른 처리의 사유를 적어야 실행된다. */
function ActionBar({
  actions,
  onAct,
}: {
  actions: ReportAction[];
  onAct: (action: ReportAction, reason: string, sanctionType?: SanctionType) => Promise<void>;
}) {
  const [active, setActive] = useState<ReportAction | null>(null);
  const [reason, setReason] = useState("");
  const [sanctionType, setSanctionType] = useState<SanctionType>("WARNING");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  const submit = async () => {
    if (!active) return;
    setPending(true);
    setError("");
    try {
      await onAct(active, reason, active === "suspend-member" ? sanctionType : undefined);
      setActive(null);
      setReason("");
    } catch (caught) {
      setError(adminErrorMessage(caught));
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="space-y-2 border-t border-[#f0f0ee] pt-4">
      {active === null ? (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              variant={action === "reject" || action === "restore" ? "outline" : "default"}
              size="sm"
              onClick={() => {
                setActive(action);
                setError("");
              }}
            >
              {ACTION_LABEL[action]}…
            </Button>
          ))}
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {active === "suspend-member" && (
            <NativeSelect
              size="sm"
              aria-label="제재 종류"
              value={sanctionType}
              onChange={(event) => setSanctionType(event.target.value as SanctionType)}
            >
              {SANCTION_TYPES.map((value) => (
                <NativeSelectOption key={value} value={value}>
                  {SANCTION_LABEL[value]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          )}
          <Input
            aria-label={`${ACTION_LABEL[active]} 사유`}
            value={reason}
            maxLength={500}
            autoFocus
            onChange={(event) => setReason(event.target.value)}
            placeholder={ACTION_PLACEHOLDER[active]}
            className="max-w-sm"
          />
          <Button
            variant={
              active === "hide" || (active === "suspend-member" && sanctionType !== "WARNING")
                ? "destructive"
                : "default"
            }
            size="sm"
            disabled={pending || !reason.trim()}
            onClick={() => void submit()}
          >
            {active === "suspend-member" ? SANCTION_LABEL[sanctionType] : ACTION_LABEL[active]} 확인
          </Button>
          <Button variant="ghost" size="sm" disabled={pending} onClick={() => setActive(null)}>
            취소
          </Button>
          <p className="w-full text-xs text-[#8a8c95]">
            {active === "suspend-member"
              ? sanctionType === "WARNING"
                ? "경고는 기록만 남기고 글·댓글은 숨기지 않아요. 접수 신고는 조치 완료로 닫혀요."
                : "정지하면 바로 로그아웃되고 기간 정지는 끝나면 자동으로 해제돼요. 접수 신고는 조치 완료로 닫혀요. 사유는 회원의 로그인 화면에 그대로 보여요."
              : active === "hide"
                ? "숨기면 커뮤니티에서 바로 빠지고 접수 신고는 조치 완료로 닫혀요."
                : active === "restore"
                  ? "다시 보이게 해요. 신고 처리 상태는 그대로예요."
                  : "조치하지 않고 접수 신고를 닫아요."}
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded bg-[#fbeeea] px-3 py-2 text-sm text-[#b0452f]">
          {error}
        </p>
      )}
    </div>
  );
}
