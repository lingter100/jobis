import { createHash } from "node:crypto";
import { AgentError } from "./agent-client.mjs";

const maxBytes = 2 * 1024 * 1024;
const days = 7 * 86400_000;
function require(ok, code = "PC_SESSION_STATE_INVALID") {
  if (!ok) throw new AgentError(code);
}

/** 확인된 플랫폼 조회 출처. 읽기 허용을 인증 저장·쓰기 권한으로 재사용하지 않는다. */
export function inputReadOrigins(value) {
  const policy=inputSessionPolicy(value);
  return policy.origin==='https://wins21.recruiter.co.kr'
    ? [...policy.origins,'https://api-recruiter.recruiter.co.kr','https://api-mrs-apl.recruiter.co.kr']
    : [...policy.origins];
}

/** 사이트를 추가할 때 확인한 API와 인증 쿠키만 명시한다. 회사 전체 출처는 허용하지 않는다. */
export function inputSessionPolicy(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new AgentError("PC_SITE_UNSUPPORTED");
  }
  require(url.protocol === "https:" &&
    !url.username &&
    !url.password &&
    (!url.port || url.port === "443"), "PC_SITE_UNSUPPORTED");
  const lg = url.origin === "https://careers.lg.com";
  const fairy = url.origin === "https://kimm.fairy.im";
  return {
    origin: url.origin,
    origins: lg ? [url.origin, "https://api.careers.lg.com"] : fairy ? [url.origin,"https://app.fairy.im"] : [url.origin],
    sessionStorageKeys: fairy ? ['access_token','workspace'] : [],
    cookieDomains: lg
      ? ["careers.lg.com", "api.careers.lg.com"]
      : [url.hostname],
    // 확인된 인증 쿠키만 현재 회사 또는 공식 API 호스트로 좁혀 복원한다.
    inheritedCookies: url.origin==='https://wins21.recruiter.co.kr'
      ? [{name:'appRefreshToken',domain:'recruiter.co.kr',host:url.hostname}]
      : url.origin==='https://www.hanwhain.com'
        ? ['hwadm.hanwhain.com','hanwhain.com'].map(domain=>({name:'SESSION_PORTAL',domain,host:'hwadm.hanwhain.com'})) : [],
    legacyKey: lg ? "site-lg-careers-v1" : null,
  };
}

/** 새로운 객체를 만들며 현재 사이트 밖의 로그인·추적 상태는 복원하지 않는다. */
export function scopedInputState(state, policy, now = Date.now()) {
  require(
    state &&
      typeof state === "object" &&
      Array.isArray(state.cookies) &&
      Array.isArray(state.origins),
  );
  let serialized;
  try {
    serialized = JSON.stringify(state);
  } catch {
    throw new AgentError("PC_SESSION_STATE_INVALID");
  }
  require(Buffer.byteLength(serialized, "utf8") <= maxBytes);
  const value = JSON.parse(serialized);
  const cookies = value.cookies.flatMap((cookie) => {
    require(
      cookie &&
        typeof cookie.name === "string" &&
        typeof cookie.value === "string" &&
        typeof cookie.domain === "string" &&
        typeof cookie.path === "string" &&
        Number.isFinite(cookie.expires),
    );
    const domain = cookie.domain.replace(/^\./, "").toLowerCase();
    const inherited=policy.inheritedCookies?.find(rule=>rule.name===cookie.name&&rule.domain===domain);
    const allowed=(
      (policy.cookieDomains.includes(domain)||inherited&&cookie.httpOnly===true&&cookie.secure===true) &&
      (cookie.expires === -1 || cookie.expires * 1000 > now) &&
      (cookie.partitionKey === undefined ||
        policy.origins.includes(cookie.partitionKey))
    );
    return allowed?[inherited?{...cookie,domain:inherited.host}:cookie]:[];
  });
  const origins = value.origins.filter((origin) => {
    require(
      origin &&
        typeof origin.origin === "string" &&
        Array.isArray(origin.localStorage),
    );
    return policy.origins.includes(origin.origin);
  });
  const sessionStorage = (Array.isArray(value.sessionStorage) ? value.sessionStorage : []).flatMap(row=>{
    if(row?.origin!==policy.origin || !policy.sessionStorageKeys?.length)return [];
    require(Array.isArray(row.entries)&&row.entries.length<=20);
    const entries=row.entries.filter(e=>policy.sessionStorageKeys.includes(e?.name));
    require(new Set(entries.map(e=>e.name)).size===entries.length&&entries.every(e=>typeof e.value==='string'&&e.value.length<=16384));
    return entries.length?[{origin:row.origin,entries}]:[];
  });
  require(sessionStorage.length<=1);
  return { cookies, origins, ...(sessionStorage.length?{sessionStorage}:{}) };
}

/** 탭 저장소를 쓰는 확인된 사이트만 읽는다. 인증값은 보호 저장소로만 전달한다. */
export async function captureInputState(page,policy){
  const state=await page.context().storageState({indexedDB:true});
  if(policy.sessionStorageKeys?.length){
    require(new URL(page.url()).origin===policy.origin,'PC_INPUT_ORIGIN_CHANGED');
    const entries=await page.evaluate(keys=>keys.map(name=>({name,value:sessionStorage.getItem(name)})).filter(e=>e.value!==null),policy.sessionStorageKeys);
    state.sessionStorage=[{origin:policy.origin,entries}];
  }
  return scopedInputState(state,policy);
}

/** 공식 클라이언트가 함께 발급한 인증과 만료 시각만 원본 그대로 전달한다. 시각을 생성·연장하지 않는다. */
export function mrsAuthenticationEntries(state,origin,now=Date.now()){
  require(origin==='https://wins21.recruiter.co.kr','PC_INPUT_ORIGIN_CHANGED');
  const entries=state.origins.flatMap(row=>row.origin===origin?row.localStorage:[]);
  const tokens=entries.filter(item=>item.name==='nmrs-access-token'),expires=entries.filter(item=>item.name==='session-expires');
  require(tokens.length===1&&typeof tokens[0].value==='string'&&tokens[0].value.length>0&&tokens[0].value.length<=16384,'PC_LOGIN_REQUIRED');
  // 예전 앱의 토큰 전용 보관본은 유지한다. 없는 시각을 새로 만들거나 인증 성공으로 추정하지 않는다.
  if(expires.length===0)return tokens.map(item=>({name:item.name,value:item.value}));
  require(expires.length===1&&typeof expires[0].value==='string'&&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expires[0].value),'PC_LOGIN_REQUIRED');
  const until=Date.parse(expires[0].value);
  require(Number.isFinite(until)&&new Date(until).toISOString()===expires[0].value&&until>now&&until<=now+2*3600_000+60000,'PC_LOGIN_REQUIRED');
  return [tokens[0],expires[0]].map(item=>({name:item.name,value:item.value}));
}

/** 입력 결과 캐시는 복제하지 않는다. MRS 인증과 존재하는 만료 시각만 새 연결에 전달한다. */
export function inputReadbackState(baseline,current,url){
  const policy=inputSessionPolicy(url),scoped=scopedInputState(current,policy);
  if(policy.origin==='https://wins21.recruiter.co.kr'){
    return {cookies:scoped.cookies,origins:[{origin:policy.origin,localStorage:mrsAuthenticationEntries(scoped,policy.origin)}]};
  }
  return {...baseline,cookies:scoped.cookies,origins:baseline?.origins??[]};
}

/** 새 탭의 같은 회사 출처에서만 복원한다. 다른 출처·하위 프레임에는 전달하지 않는다. */
export async function restoreInputTabState(context,state,policy){
  const rows=scopedInputState(state,policy).sessionStorage;
  if(!rows?.length)return;
  await context.addInitScript(rows=>{
    if(window!==window.top)return;
    const row=rows.find(r=>r.origin===location.origin);
    if(row)for(const entry of row.entries)if(sessionStorage.getItem(entry.name)===null)sessionStorage.setItem(entry.name,entry.value);
  },rows);
}

export class InputSiteSessions {
  constructor(store, now = () => Date.now()) {
    this.store = store;
    this.now = now;
  }
  key(policy) {
    return (
      "input-site-" + createHash("sha256").update(policy.origin).digest("hex")
    );
  }
  async load(device, url) {
    require(typeof device.ownerId === "string" &&
      /^\d+$/.test(device.ownerId) &&
      typeof device.deviceId === "string", "PC_SESSION_OWNER_CHANGED");
    require(Date.parse(device.expiresAt) > this.now(), "PC_SESSION_EXPIRED");
    const policy = inputSessionPolicy(url);
    const saved = await this.store.read(this.key(policy));
    if (saved) {
      require(saved.schema === "input-site-session.v1" &&
        saved.ownerId === device.ownerId &&
        saved.deviceId === device.deviceId &&
        saved.origin === policy.origin, "PC_SESSION_OWNER_CHANGED");
      require(Number.isFinite(saved.expiresAt));
      if (saved.expiresAt <= this.now()) return undefined;
      return scopedInputState(saved.storageState, policy, this.now());
    }
    // 이름이 같은 다른 앱의 폴더를 찾지 않는다. 지금 연결된 앱의 기존 키만 읽는다.
    if (!policy.legacyKey) return undefined;
    const legacy = await this.store.read(policy.legacyKey);
    if (!legacy) return undefined;
    const current = await this.store.read("device");
    require(legacy.ownerId === device.ownerId &&
      current?.ownerId === device.ownerId &&
      current?.deviceId === device.deviceId, "PC_SESSION_OWNER_CHANGED");
    return scopedInputState(legacy.storageState, policy, this.now());
  }
  async save(device, url, state) {
    require(
      typeof device.ownerId === "string" &&
        /^\d+$/.test(device.ownerId) &&
        typeof device.deviceId === "string",
    );
    const expiresAt = Math.min(this.now() + days, Date.parse(device.expiresAt));
    require(Number.isFinite(expiresAt) &&
      expiresAt > this.now(), "PC_SESSION_EXPIRED");
    const policy = inputSessionPolicy(url);
    await this.store.write(this.key(policy), {
      schema: "input-site-session.v1",
      ownerId: device.ownerId,
      deviceId: device.deviceId,
      origin: policy.origin,
      expiresAt,
      storageState: scopedInputState(state, policy, this.now()),
    });
  }
}
