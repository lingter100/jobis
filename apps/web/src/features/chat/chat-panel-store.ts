import { useSyncExternalStore } from "react";

/**
 * 채팅 창 열림 상태. 헤더 아이콘·모바일 메뉴 등 여러 곳에서 같은 창을 열고 닫으므로
 * 화면 전체에서 하나의 상태를 공유한다.
 */
let isOpen = false;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

export function openChatPanel() {
  isOpen = true;
  emit();
}

export function closeChatPanel() {
  isOpen = false;
  emit();
}

export function toggleChatPanel() {
  isOpen = !isOpen;
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useChatPanelOpen() {
  return useSyncExternalStore(
    subscribe,
    () => isOpen,
    () => false,
  );
}
