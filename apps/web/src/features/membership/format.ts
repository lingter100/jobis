/** 결제 금액·시각 표시. 시각은 한국 시간으로 보여 준다. */
export const WON = new Intl.NumberFormat("ko-KR");

export const KST_DATE_TIME = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
