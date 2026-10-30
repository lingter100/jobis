import logos from "@/features/company/data/company-logos.json";
import sourceLogos from "./data/source-company-logo-assets.json";

/** 법인 표기만 제거하며 계열사·지점 이름은 그대로 구분한다. */
export function normalizeCompanyName(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/\s/g, "")
    .replace(/^(?:주식회사|\(주\))+|(?:주식회사|\(주\))+$/g, "")
    .toLowerCase();
}

const logoByName = new Map(
  [...Object.values(logos), ...sourceLogos].map((logo) => [
    normalizeCompanyName(logo.name),
    logo.src,
  ]),
);

/** 확보한 로고의 기업명과 정확히 일치할 때만 사용한다. */
export function companyLogoSource(companyName: string): string | undefined {
  return logoByName.get(normalizeCompanyName(companyName));
}
