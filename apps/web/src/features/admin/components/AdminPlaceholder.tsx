type AdminPlaceholderProps = {
  screenId: string;
  title: string;
  description: string;
};

/** 관리자 화면 와이어프레임. 각 스토리에서 실제 화면으로 바꾼다. */
export function AdminPlaceholder({ screenId, title, description }: AdminPlaceholderProps) {
  return (
    <section className="px-6 py-8">
      <p className="text-xs font-medium text-muted-foreground">{screenId}</p>
      <h1 className="mt-1 text-2xl font-bold text-navy">{title}</h1>
      <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      <div className="mt-8 rounded border border-dashed border-[#ccc] px-6 py-16 text-center text-sm text-muted-foreground">
        준비 중인 화면이에요.
      </div>
    </section>
  );
}
