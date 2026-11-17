export class CurrentAppDeviceError extends Error {
  constructor() {
    super("이 앱의 PC 연결을 확인하지 못했습니다. PC 연결을 확인해 주세요.");
  }
}

/** undefined는 웹·구버전, null은 현재 앱이 아직 본인 기기에 연결되지 않은 상태다. */
export async function readCurrentAppDevice(ownerId: string): Promise<string | null | undefined> {
  const bridge = window.jobisAutomation;
  if (!window.jobisDesktop?.isDesktop || !bridge?.currentDevice) return undefined;
  try {
    const identity = await bridge.currentDevice();
    if (identity === null) return null;
    if (
      identity.ownerId !== ownerId ||
      typeof identity.deviceId !== "string" ||
      !/^[a-f0-9-]{36}$/i.test(identity.deviceId)
    )
      throw new CurrentAppDeviceError();
    return identity.deviceId;
  } catch {
    throw new CurrentAppDeviceError();
  }
}

/** 현재 앱을 식별할 수 있으면 다른 PC로 자동 전환하지 않는다. 직접 선택은 호출 화면에서 유지한다. */
export function preferredDeviceId(
  devices: readonly { deviceId: string; online: boolean }[],
  currentDevice: string | null | undefined,
): string {
  if (currentDevice !== undefined)
    return devices.find((device) => device.deviceId === currentDevice)?.deviceId ?? "";
  const online = devices.filter((device) => device.online);
  return online.length === 1 ? online[0].deviceId : "";
}
