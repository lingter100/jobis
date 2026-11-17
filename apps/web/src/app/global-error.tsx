"use client";

/**
 * 화면 전체가 멈췄을 때 보이는 안내. 기본 화면은 영어라 한글로 바꾼다.
 * 이 화면은 틀(layout)까지 대신하므로 html·body를 직접 그리고, 다른 화면의 모양에 기대지 않는다.
 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="ko">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          fontFamily: "system-ui, sans-serif",
          color: "#1c1d22",
          background: "#fff",
        }}
      >
        <main style={{ padding: 24, textAlign: "center" }}>
          <h1 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>화면을 불러오지 못했어요</h1>
          <p style={{ fontSize: 14, color: "#5c5e68", margin: "8px 0 20px" }}>
            잠시 후 다시 시도하거나 홈으로 이동해 주세요.
          </p>
          <button
            type="button"
            onClick={reset}
            style={{
              height: 36,
              padding: "0 16px",
              border: 0,
              borderRadius: 6,
              background: "#1c1d22",
              color: "#fff",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            다시 시도
          </button>
          <a
            href="/home/"
            style={{
              marginLeft: 8,
              display: "inline-block",
              height: 36,
              lineHeight: "36px",
              padding: "0 16px",
              border: "1px solid #d8d8d4",
              borderRadius: 6,
              color: "#1c1d22",
              fontSize: 13,
              fontWeight: 600,
              textDecoration: "none",
            }}
          >
            홈으로
          </a>
        </main>
      </body>
    </html>
  );
}
