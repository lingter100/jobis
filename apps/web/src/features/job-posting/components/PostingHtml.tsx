import { cn } from "@/lib/utils";

/**
 * 공고 원문 HTML. 서버(services/ai/collector/details.py sanitize)에서 허용한 태그·속성만 남긴 것이다.
 * 공고 이미지는 화면 폭에 맞춰 크게 보여 준다.
 */
export function PostingHtml({ html, className }: { html: string; className?: string }) {
  return (
    <div
      className={cn(
        "overflow-x-auto text-sm leading-7 text-[#333]",
        "[&_h1]:mt-5 [&_h1]:text-lg [&_h1]:font-bold [&_h2]:mt-5 [&_h2]:text-base [&_h2]:font-bold",
        "[&_h3]:mt-5 [&_h3]:text-base [&_h3]:font-bold [&_h4]:mt-4 [&_h4]:font-semibold",
        "[&_ol]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_ul]:my-2 [&_ul]:list-disc [&_ul]:pl-5",
        "[&_img]:mx-auto [&_img]:block [&_img]:h-auto [&_img]:w-auto [&_img]:max-w-full",
        "[&_table]:my-3 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-[#ddd] [&_td]:p-2",
        "[&_th]:border [&_th]:border-[#ddd] [&_th]:bg-ivory [&_th]:p-2 [&_th]:text-left",
        "[&_a]:text-primary [&_a]:underline [&_a]:underline-offset-2",
        className,
      )}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
