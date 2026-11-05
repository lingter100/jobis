"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ROUTES } from "@/constants/routes";
import { adminErrorMessage } from "@/features/admin/api";
import {
  MemberSanctionControls,
  suspensionLabel,
} from "@/features/admin/components/MemberSanctionControls";
import { MemberStatusBadge } from "@/features/admin/components/MemberStatusControls";
import {
  SANCTION_LABEL,
  adminMemberApi,
  type AdminMember,
  type AdminMemberDetail,
  type MemberSanction,
} from "@/features/admin/member-api";
import { REPORT_STATUS_LABEL, REPORT_TARGET_LABEL } from "@/features/admin/report-api";
import {
  INQUIRY_STATUS_LABEL,
  INQUIRY_TYPE_LABEL,
  type InquiryStatus,
  type InquiryType,
} from "@/features/support/inquiry-api";
import { formatDateTime } from "@/lib/date";

/**
 * SC-29 회원 상세 (WF-ADM-08, ADR-0087). 기본 정보·제재·제재 이력·받은 신고·문의 목록을 한 화면에 보여 준다. 이메일은 가린 값만
 * 보이고 '보기'를 누를 때만 전체를 불러온다. 자소서·이력·첨부·문의 본문·신고된 글 본문은 보여 주지 않는다.
 */
export function AdminMemberDetailView() {
  const id = Number(useSearchParams().get("id")) || null;
  const [detail, setDetail] = useState<AdminMemberDetail | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async (memberId: number) => {
    try {
      setDetail(await adminMemberApi.detail(memberId));
      setError("");
    } catch (caught) {
      setError(adminErrorMessage(caught));
    }
  }, []);

  useEffect(() => {
    if (id === null) return;
    let active = true;
    adminMemberApi.detail(id).then(
      (result) => active && setDetail(result),
      (caught: unknown) => active && setError(adminErrorMessage(caught)),
    );
    return () => {
      active = false;
    };
  }, [id]);

  return (
    <section className="px-6 py-8">
      <Link
        href={ROUTES.adminUsers}
        className="inline-flex items-center gap-1 text-sm text-[#555] hover:underline"
      >
        <ChevronLeft aria-hidden className="size-4" />
        회원 목록
      </Link>
      <h1 className="mt-3 text-2xl font-bold text-navy">회원 상세</h1>

      {id === null && <p className="mt-6 text-sm text-red-700">회원을 지정해 주세요.</p>}
      {error && (
        <p role="alert" className="mt-6 rounded bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {id !== null && !detail && !error && <p className="mt-6 text-sm text-[#777]">불러오는 중…</p>}

      {detail && (
        <div className="mt-6 space-y-6">
          <BasicInfo
            key={detail.member.id}
            member={detail.member}
            onChange={() => void load(detail.member.id)}
          />
          <Card title="제재 이력" count={detail.sanctions.length}>
            {detail.sanctions.length === 0 ? (
              <Empty>제재 이력이 없어요.</Empty>
            ) : (
              <ul>
                {detail.sanctions.map((sanction) => (
                  <SanctionRow key={sanction.id} sanction={sanction} />
                ))}
              </ul>
            )}
          </Card>
          <Card title="받은 신고" count={detail.receivedReports.length}>
            {detail.receivedReports.length === 0 ? (
              <Empty>받은 신고가 없어요.</Empty>
            ) : (
              <ul>
                {detail.receivedReports.map((report) => (
                  <li
                    key={report.id}
                    className="flex flex-wrap items-center gap-2 border-b border-[#f0f0f0] py-2 text-sm last:border-b-0"
                  >
                    <span className="rounded bg-navy/10 px-2 py-0.5 text-xs font-semibold text-navy">
                      {REPORT_TARGET_LABEL[report.targetType]} #{report.targetId}
                    </span>
                    <span className="min-w-0 flex-1 text-[#333]">{report.reason}</span>
                    <span className="text-xs text-[#777]">
                      {REPORT_STATUS_LABEL[report.status]} · {formatDateTime(report.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title="문의" count={detail.inquiries.length}>
            {detail.inquiries.length === 0 ? (
              <Empty>문의가 없어요.</Empty>
            ) : (
              <ul>
                {detail.inquiries.map((inquiry) => (
                  <li
                    key={inquiry.id}
                    className="flex flex-wrap items-center gap-2 border-b border-[#f0f0f0] py-2 text-sm last:border-b-0"
                  >
                    <span className="font-medium text-[#333]">{inquiry.inquiryNo}</span>
                    <span className="text-[#555]">
                      {INQUIRY_TYPE_LABEL[inquiry.type as InquiryType] ?? inquiry.type}
                    </span>
                    <span className="ml-auto text-xs text-[#777]">
                      {INQUIRY_STATUS_LABEL[inquiry.status as InquiryStatus] ?? inquiry.status} ·{" "}
                      {formatDateTime(inquiry.createdAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <p className="text-xs text-[#888]">각 목록은 최근 50건까지 보여 줘요.</p>
        </div>
      )}
    </section>
  );
}

function BasicInfo({ member, onChange }: { member: AdminMember; onChange: () => void }) {
  const [email, setEmail] = useState<string | null>(null);
  const [emailError, setEmailError] = useState("");
  const [loadingEmail, setLoadingEmail] = useState(false);
  const suspension = suspensionLabel(member);

  // 조회 기록을 남길 수 있게 누를 때마다 서버에서 받는다. 화면을 벗어나면 다시 가려진다.
  const reveal = async () => {
    setLoadingEmail(true);
    setEmailError("");
    try {
      setEmail((await adminMemberApi.email(member.id)).email);
    } catch (caught) {
      setEmailError(adminErrorMessage(caught));
    } finally {
      setLoadingEmail(false);
    }
  };

  return (
    <div className="rounded border border-[#e5e5e5] bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="flex flex-wrap items-center gap-2">
            <MemberStatusBadge status={member.status} />
            <span className="text-lg font-semibold text-[#222]">{member.nickname}</span>
            <span className="text-xs text-[#888]">회원 #{member.id}</span>
          </p>
          <dl className="mt-3 grid grid-cols-[72px_1fr] gap-y-2 text-sm">
            <dt className="text-[#888]">이메일</dt>
            <dd className="flex flex-wrap items-center gap-2 text-[#333]">
              <span className="break-all">{email ?? member.email}</span>
              {email === null ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={loadingEmail}
                  onClick={() => void reveal()}
                >
                  보기
                </Button>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => setEmail(null)}>
                  가리기
                </Button>
              )}
              {emailError && <span className="text-xs text-red-700">{emailError}</span>}
            </dd>
            <dt className="text-[#888]">가입</dt>
            <dd className="text-[#333]">{formatDateTime(member.createdAt)}</dd>
            {suspension && (
              <>
                <dt className="text-[#888]">정지</dt>
                <dd className="text-red-700">
                  {suspension}
                  {member.suspendReason && ` · ${member.suspendReason}`}
                </dd>
              </>
            )}
          </dl>
        </div>
        {member.role === "ADMIN" ? (
          <Link href={ROUTES.adminAccounts} className="text-sm text-primary underline">
            관리자 계정 화면에서 관리
          </Link>
        ) : (
          <MemberSanctionControls member={member} onChange={onChange} />
        )}
      </div>
    </div>
  );
}

function SanctionRow({ sanction }: { sanction: MemberSanction }) {
  const releasedBy = sanction.releasedByNickname ?? "시스템";
  return (
    <li className="border-b border-[#f0f0f0] py-3 text-sm last:border-b-0">
      <p className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-700">
          {SANCTION_LABEL[sanction.type]}
        </span>
        <span className="text-[#333]">{sanction.reason}</span>
      </p>
      <p className="mt-1 text-xs text-[#777]">
        {formatDateTime(sanction.startedAt)} · {sanction.createdByNickname ?? "기존 정지 이전"}
        {sanction.endsAt && ` · ${formatDateTime(sanction.endsAt)}까지`}
      </p>
      {sanction.releasedAt && (
        <p className="mt-0.5 text-xs text-[#777]">
          해제 {formatDateTime(sanction.releasedAt)} · {releasedBy}
          {sanction.releaseReason && ` · ${sanction.releaseReason}`}
        </p>
      )}
    </li>
  );
}

function Card({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  return (
    <div className="rounded border border-[#e5e5e5] bg-white p-5">
      <h2 className="text-lg font-bold text-navy">
        {title} <span className="text-sm font-normal text-[#888]">{count}건</span>
      </h2>
      <div className="mt-2">{children}</div>
    </div>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="py-4 text-sm text-[#777]">{children}</p>;
}
