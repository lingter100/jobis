"use client";

import { FormEvent, useState } from "react";

import { accountApi, accountErrorMessage, type AccountProfile } from "@/features/account/api";

const INPUT =
  "h-9 w-full rounded-md border border-[#e2e2de] px-3 text-[13px] text-[#1c1d22] outline-none hover:border-[#c9c9c4] focus:border-[#1c1d22]";

/** 01012345678 → 010-1234-5678. 형식이 다르면 그대로 둔다. */
function formatPhone(phone: string | null) {
  if (!phone) return "";
  const match = /^(\d{3})(\d{3,4})(\d{4})$/.exec(phone);
  return match ? `${match[1]}-${match[2]}-${match[3]}` : phone;
}

/** 내 계정의 이름·휴대폰 번호. 아이디 찾기에만 쓰며 번호는 인증하지 않는다 (ADR-0089). */
export function AccountIdentityForm({
  profile,
  onSaved,
}: {
  profile: AccountProfile;
  onSaved: (updated: AccountProfile) => void;
}) {
  const [realName, setRealName] = useState(profile.realName ?? "");
  const [phoneNumber, setPhoneNumber] = useState(formatPhone(profile.phoneNumber));
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "error" | "success"; message: string } | null>(
    null,
  );
  const registered = Boolean(profile.realName && profile.phoneNumber);
  const changed =
    realName.trim() !== (profile.realName ?? "") ||
    phoneNumber.replace(/\D/g, "") !== (profile.phoneNumber ?? "");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await accountApi.updateIdentity(
        realName.trim(),
        phoneNumber.trim(),
        new AbortController().signal,
      );
      setRealName(updated.realName ?? "");
      setPhoneNumber(formatPhone(updated.phoneNumber));
      setFeedback({ type: "success", message: "이름과 휴대폰 번호를 저장했습니다." });
      onSaved(updated);
    } catch (error) {
      setFeedback({ type: "error", message: accountErrorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="mt-6" onSubmit={submit}>
      <h3 className="text-[13px] font-semibold text-[#5c5e68]">이름·휴대폰 번호</h3>
      <p className="mt-1 text-xs text-[#5c5e68]">
        {registered
          ? "아이디(이메일)를 잊었을 때 찾는 데 사용합니다."
          : "아직 등록하지 않았습니다. 등록해 두면 아이디(이메일)를 잊었을 때 찾을 수 있습니다."}
      </p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-xs text-[#5c5e68]">
          이름
          <input
            name="realName"
            value={realName}
            onChange={(event) => {
              setRealName(event.target.value);
              setFeedback(null);
            }}
            maxLength={50}
            required
            autoComplete="name"
            className={`mt-1 ${INPUT}`}
          />
        </label>
        <label className="text-xs text-[#5c5e68]">
          휴대폰 번호
          <input
            name="phoneNumber"
            type="tel"
            inputMode="numeric"
            value={phoneNumber}
            onChange={(event) => {
              setPhoneNumber(event.target.value);
              setFeedback(null);
            }}
            pattern="01[016789]-?[0-9]{3,4}-?[0-9]{4}"
            title="010-1234-5678 형식으로 입력해 주세요."
            maxLength={20}
            required
            autoComplete="tel"
            placeholder="010-1234-5678"
            className={`mt-1 ${INPUT}`}
          />
        </label>
      </div>
      <button
        type="submit"
        disabled={!changed || saving}
        className="mt-3 h-9 rounded-md bg-[#1c1d22] px-4 text-[13px] font-semibold text-white hover:bg-[#33353d] disabled:cursor-not-allowed disabled:bg-[#e4e4e0] disabled:text-[#8a8c95]"
      >
        {saving ? "저장 중..." : registered ? "변경 저장" : "등록"}
      </button>
      {feedback && (
        <p
          role={feedback.type === "error" ? "alert" : "status"}
          className={`mt-2 text-[13px] ${feedback.type === "error" ? "text-[#b0452f]" : "text-[#1f7a63]"}`}
        >
          {feedback.message}
        </p>
      )}
    </form>
  );
}
