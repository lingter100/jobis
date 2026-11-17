"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ROUTES } from "@/constants/routes";
import {
  CurrentAppDeviceError,
  preferredDeviceId,
  readCurrentAppDevice,
} from "@/features/auto-apply/current-device";
import type { PcDevice } from "@/features/application-form/pc-api";
import { useAuth } from "@/features/auth/components/AuthProvider";
import type { JobPosition } from "@/features/job-posting/types";
import { PersonalApiError, personalErrorMessage, personalRequest } from "@/features/personal-api";
import { canRetryObservation, currentProgressJobs, type ProgressJob } from "../progress";

type Props = {
  postingId: string;
  positions: JobPosition[];
  className?: string;
  label?: string;
  onStarted?: () => void;
};
type StartRequest = {
  id: string;
  expectedOwnerId: string;
  postingId: string;
  positionId: string;
  deviceId: string;
};
const reusable = new Set([
  "queued",
  "observing",
  "waiting_auth",
  "awaiting_approval",
  "input_queued",
  "applying",
  "needs_review",
  "input_verified",
]);
const selectClass =
  "mt-1 h-9 w-full rounded-md border border-[#d8d8d4] bg-white px-2 text-[13px] disabled:opacity-50";

/** 양식 확인 작업만 만든다. 자료 입력·저장·제출은 기존 화면의 별도 승인을 따른다. */
export function StartApplicationButton(props: Props) {
  const auth = useAuth();
  if (auth.status !== "authenticated" || !auth.user)
    return (
      <Link href={ROUTES.auth} className={props.className}>
        로그인하고 자동 지원 시작
      </Link>
    );
  return (
    <OwnedStart
      key={`${auth.user.id}:${props.postingId}`}
      {...props}
      ownerId={String(auth.user.id)}
    />
  );
}

function OwnedStart({
  postingId,
  positions,
  className,
  ownerId,
  label = "자동 지원 시작",
  onStarted,
}: Props & { ownerId: string }) {
  const router = useRouter();
  const [pickedPosition, setPosition] = useState("");
  const positionId = positions.length === 1 ? positions[0].id : pickedPosition;
  const position = positions.find((item) => item.id === positionId);
  const [devices, setDevices] = useState<PcDevice[]>([]);
  const [deviceId, setDevice] = useState("");
  const manualDevice = useRef(false);
  const [localDeviceId, setLocalDeviceId] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [needsConnection, setNeedsConnection] = useState(false);
  const request = useRef<StartRequest | null>(null);
  const running = useRef(false);
  const lifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => {
      controller.abort();
      lifetime.current = null;
    };
  }, []);

  async function start() {
    if (running.current || !position || position.applicationClosed || !lifetime.current) return;
    const signal = lifetime.current.signal;
    const open = () => {
      signal.throwIfAborted();
      router.push(
        `${ROUTES.inProgress}/?jobId=${encodeURIComponent(postingId)}&positionId=${encodeURIComponent(positionId)}`,
      );
    };
    running.current = true;
    setBusy(true);
    setError("");
    setNeedsConnection(false);
    try {
      if (!request.current) {
        const jobs = await personalRequest<ProgressJob[]>("/automation-input/jobs", signal);
        signal.throwIfAborted();
        if (
          currentProgressJobs(jobs, ownerId).some(
            (job) =>
              job.postingId === postingId &&
              job.positionId === positionId &&
              !canRetryObservation(job) &&
              reusable.has(job.state),
          )
        ) {
          open();
          return;
        }
        const [list, local] = await Promise.all([
          personalRequest<PcDevice[]>("/pc-question-devices", signal),
          readCurrentAppDevice(ownerId),
        ]);
        const online = list.filter((pc) => pc.online);
        signal.throwIfAborted();
        setDevices(online);
        setLocalDeviceId(local);
        const preferred = manualDevice.current ? deviceId : preferredDeviceId(online, local);
        const device = online.find((pc) => pc.deviceId === preferred);
        setDevice(device?.deviceId ?? "");
        if (!device) {
          setNeedsConnection(
            online.length === 0 ||
              (local !== undefined && !online.some((pc) => pc.deviceId === local)),
          );
          setError(
            online.length
              ? local !== undefined
                ? "이 PC의 연결을 확인하거나 사용할 PC를 직접 선택한 뒤 시작해 주세요."
                : "지원할 PC를 선택한 뒤 시작해 주세요."
              : "온라인 PC가 없습니다. PC 앱을 연결한 뒤 다시 시작해 주세요.",
          );
          return;
        }
        request.current = {
          id: crypto.randomUUID(),
          expectedOwnerId: ownerId,
          postingId,
          positionId,
          deviceId: device.deviceId,
        };
        setPending(true);
      }
      // 응답을 잃었으면 같은 요청 ID·직무·PC로 다시 확인한다.
      const input = request.current;
      const created = await personalRequest<ProgressJob & { deviceId: string }>(
        "/automation-input/jobs",
        signal,
        "POST",
        input,
      );
      signal.throwIfAborted();
      if (
        created.id !== input.id ||
        created.ownerId !== ownerId ||
        created.deviceId !== input.deviceId ||
        created.postingId !== postingId ||
        created.positionId !== positionId
      )
        throw new Error("시작한 지원을 확인하지 못했습니다. 같은 요청을 다시 확인해 주세요.");
      request.current = null;
      setPending(false);
      open();
      onStarted?.();
    } catch (reason) {
      if (!signal.aborted) {
        if (reason instanceof CurrentAppDeviceError) setNeedsConnection(true);
        if (reason instanceof PersonalApiError && reason.status >= 400 && reason.status < 500) {
          request.current = null;
          setPending(false);
        }
        setError(
          reason instanceof PersonalApiError && reason.code === "INPUT_DEVICE_BUSY"
            ? "선택한 PC에서 다른 지원을 진행 중입니다. 기존 작업을 확인한 뒤 다시 시작해 주세요."
            : personalErrorMessage(reason),
        );
      }
    } finally {
      running.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  return (
    <div>
      {positions.length > 1 && (
        <label className="mt-2 block text-[13px] text-[#5c5e68]">
          지원 직무
          <select
            aria-label="자동 지원 직무"
            value={pickedPosition}
            disabled={busy || pending}
            onChange={(event) => setPosition(event.target.value)}
            className={selectClass}
          >
            <option value="">직무를 선택하세요</option>
            {positions.map((item) => (
              <option key={item.id} value={item.id} disabled={item.applicationClosed}>
                {item.name}
                {item.applicationClosed ? " (마감)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      {(devices.length > 1 || (devices.length > 0 && localDeviceId !== undefined)) && (
        <label className="mt-2 block text-[13px] text-[#5c5e68]">
          지원할 PC
          <select
            aria-label="지원할 PC"
            value={deviceId}
            disabled={busy || pending}
            onChange={(event) => {
              manualDevice.current = true;
              setDevice(event.target.value);
            }}
            className={selectClass}
          >
            <option value="">PC를 선택하세요</option>
            {devices.map((pc) => (
              <option key={pc.deviceId} value={pc.deviceId}>
                {pc.label}
                {pc.deviceId === localDeviceId ? " (이 PC)" : ""}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        disabled={busy || !position || position.applicationClosed}
        onClick={() => void start()}
        className={`${className ?? ""} disabled:cursor-not-allowed disabled:opacity-50`}
      >
        {busy ? "시작 확인 중…" : pending ? "같은 시작 요청 다시 확인" : label}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-[#b0452f]">
          {error}
        </p>
      )}
      {needsConnection && (
        <Link href={ROUTES.pcConnect} className="mt-1 inline-block text-[13px] underline">
          PC 연결 확인
        </Link>
      )}
    </div>
  );
}
