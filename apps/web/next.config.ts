import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  devIndicators: false,
  // 데스크톱 앱(Tauri/Electron)에 정적 파일로 포함하기 위해 서버 런타임 없이 빌드한다.
  output: "export",
  // 정적 호스팅에서 /jobs → /jobs/index.html 로 찾을 수 있게 한다.
  trailingSlash: true,
  images: {
    // 정적 export에서는 기본 이미지 최적화 서버를 쓸 수 없다.
    unoptimized: true,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
