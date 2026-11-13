/** 화면 위의 52px 머리줄. 제목은 왼쪽 메뉴의 이름과 맞추고, 오른쪽에는 그 화면의 탭·단추를 둔다. */
export function PageHead({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-[2] flex h-[52px] items-center justify-between border-b border-[#ececea] bg-white px-5">
      <h1 className="shrink-0 pr-4 text-[15px] font-[650] whitespace-nowrap">{title}</h1>
      <div className="flex min-w-0 items-center gap-3.5 overflow-x-auto">{children}</div>
    </header>
  );
}
