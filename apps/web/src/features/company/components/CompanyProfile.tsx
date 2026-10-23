import {
  ArrowUpRight,
  BriefcaseBusiness,
  Layers3,
  MessageSquareText,
  Newspaper,
  Sparkles,
  Users,
} from "lucide-react";
import { getCompanyProfile } from "@/features/company/company-profiles";

export function CompanyProfile({ companyId }: { companyId: string }) {
  const profile = getCompanyProfile(companyId);
  if (!profile) return null;
  return (
    <div className="space-y-6" aria-label={`${profile.name} 사업과 직무 정보`}>
      <section className="rounded-lg border border-primary/15 bg-accent/30 p-5">
        <span className="text-xs font-semibold text-primary">{profile.sector}</span>
        <h3 className="mt-2 text-lg font-bold">{profile.name} 기업 소개</h3>
        <p className="mt-3 text-sm leading-7">{profile.summary}</p>
      </section>
      <section>
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <Layers3 className="size-4 text-primary" /> 주요 제품·서비스와 사업
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          {profile.businesses.map((business) => (
            <div key={business.name} className="rounded-lg border border-border p-4">
              <h4 className="text-sm font-semibold">{business.name}</h4>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">{business.description}</p>
            </div>
          ))}
        </div>
        <div className="mt-3 rounded-lg bg-muted/40 p-4">
          <h4 className="flex items-center gap-2 text-sm font-semibold">
            <Users className="size-4 text-primary" /> 고객·이용 장면 이해하기
          </h4>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {profile.preparation.audience}
          </p>
          <p className="mt-2 text-[11px] text-muted-foreground">
            공개 사업소개를 바탕으로 정리한 탐색 가이드
          </p>
        </div>
      </section>
      <section>
        <h3 className="mb-3 flex items-center gap-2 font-semibold">
          <BriefcaseBusiness className="size-4 text-primary" /> 이 사업과 연결되는 직무
        </h3>
        <dl className="divide-y divide-border rounded-lg border border-border px-4">
          {profile.roles.map((role) => (
            <div key={role.name} className="py-3">
              <dt className="text-sm font-semibold">{role.name}</dt>
              <dd className="mt-1 text-sm leading-6 text-muted-foreground">{role.description}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
          사업·공개 직무소개를 바탕으로 정리한 직무 탐색 정보입니다. 현재 모집 여부와 지원 자격은
          공식 채용공고를 기준으로 확인하세요.
        </p>
      </section>
      {profile.values && (
        <section className="rounded-lg border border-border p-5">
          <h3 className="flex items-center gap-2 font-semibold">
            <Sparkles className="size-4 text-primary" /> 인재상·핵심 가치
          </h3>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">{profile.values.summary}</p>
          <ul className="mt-3 flex flex-wrap gap-2" aria-label="공식 가치 키워드">
            {profile.values.keywords.map((keyword) => (
              <li
                key={keyword}
                className="rounded-full bg-accent/50 px-3 py-1.5 text-xs font-medium text-primary"
              >
                {keyword}
              </li>
            ))}
          </ul>
          <a
            href={profile.values.source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center gap-1 text-xs text-muted-foreground underline underline-offset-2"
          >
            {profile.values.source.label} <ArrowUpRight className="size-3" />
          </a>
        </section>
      )}
      {!!profile.news?.length && (
        <section>
          <h3 className="mb-3 flex items-center gap-2 font-semibold">
            <Newspaper className="size-4 text-primary" /> 공식 사업 소식
          </h3>
          <div className="space-y-3">
            {profile.news.map((item) => (
              <article key={item.url} className="rounded-lg border border-border p-4">
                <p className="text-xs text-muted-foreground">
                  기업 발표 · <time dateTime={item.date}>{item.date.replaceAll("-", ".")}</time>
                </p>
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-flex items-start gap-1 text-sm font-semibold hover:text-primary"
                >
                  {item.title} <ArrowUpRight className="mt-0.5 size-3.5 shrink-0" />
                </a>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">{item.summary}</p>
                <p className="mt-3 rounded bg-accent/30 p-3 text-xs leading-6">
                  <span className="font-semibold text-primary">지원 준비에 연결하기 · </span>
                  {item.question}
                </p>
              </article>
            ))}
          </div>
          <p className="mt-2 text-[11px] text-muted-foreground">
            확인한 발표를 선별한 자료입니다. 실시간 뉴스 목록이 아니며, 질문은 서비스에서 작성한
            준비 가이드입니다.
          </p>
        </section>
      )}
      <section className="rounded-lg border border-primary/15 bg-accent/20 p-5">
        <h3 className="flex items-center gap-2 font-semibold">
          <MessageSquareText className="size-4 text-primary" /> 자소서·면접 준비 포인트
        </h3>
        <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
          공개 사업·직무소개를 바탕으로 편집한 가이드입니다. 회사의 필수 지원조건이나 실제 면접
          기출문항과는 다릅니다.
        </p>
        <dl className="mt-4 space-y-4 text-sm">
          <div>
            <dt className="font-semibold">지원 분야부터 좁혀보세요</dt>
            <dd className="mt-1.5 leading-6 text-muted-foreground">{profile.preparation.focus}</dd>
          </div>
          <div>
            <dt className="font-semibold">직무 준비 키워드</dt>
            <dd className="mt-2 flex flex-wrap gap-2">
              {profile.preparation.keywords.map((keyword) => (
                <span
                  key={keyword}
                  className="rounded border border-primary/15 bg-white px-2.5 py-1 text-xs text-primary"
                >
                  {keyword}
                </span>
              ))}
            </dd>
          </div>
          <div>
            <dt className="font-semibold">이런 경험을 정리해 보세요</dt>
            <dd className="mt-1.5 leading-6 text-muted-foreground">
              {profile.preparation.experience}
            </dd>
          </div>
          <div className="rounded-lg bg-white p-4">
            <dt className="text-xs font-semibold text-primary">기업 이해를 위한 연습 질문</dt>
            <dd className="mt-2 leading-6">{profile.preparation.question}</dd>
          </div>
        </dl>
      </section>
      {profile.highlights.length > 0 && (
        <section>
          <h3 className="mb-3 font-semibold">공식적으로 소개하는 회사생활·성장 지원</h3>
          <ul className="space-y-2 rounded-lg bg-muted/50 p-4 text-sm leading-6">
            {profile.highlights.map((item) => (
              <li key={item}>• {item}</li>
            ))}
          </ul>
          <p className="mt-2 text-[11px] text-muted-foreground">
            적용 대상과 세부 조건은 회사 규정·지원 공고에 따라 다릅니다.
          </p>
        </section>
      )}
      {profile.process && (
        <section>
          <h3 className="mb-3 font-semibold">{profile.process.label}</h3>
          <ol className="flex flex-wrap gap-2">
            {profile.process.steps.map((step, index) => (
              <li key={step} className="rounded bg-muted/60 px-3 py-2 text-xs">
                <span className="mr-1.5 font-semibold text-primary">{index + 1}</span>
                {step}
              </li>
            ))}
          </ol>
          <p className="mt-2 text-[11px] text-muted-foreground">
            공식 일반 안내를 요약했으며 직무·공고에 따라 추가·변경될 수 있습니다.
          </p>
        </section>
      )}
      <section>
        <h3 className="mb-3 font-semibold">{profile.name} 공식 직무·채용 채널</h3>
        <div className="flex flex-wrap gap-2">
          {profile.careers.map((link) => (
            <a
              key={link.url}
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-primary/20 bg-accent/30 px-3 py-2.5 text-xs font-medium text-primary hover:bg-accent"
            >
              {link.label}
              <ArrowUpRight className="size-3.5" />
            </a>
          ))}
        </div>
      </section>
      <div className="border-t border-border pt-3 text-[11px] leading-5 text-muted-foreground">
        <p>
          공식 공개자료 요약·서비스 편집 가이드 · 확인일 {profile.checkedAt.replaceAll("-", ".")} ·
          자동 갱신 자료가 아닙니다.
        </p>
        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {profile.sources.map((source) => (
            <a
              key={source.url}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="underline underline-offset-2"
            >
              {source.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}
