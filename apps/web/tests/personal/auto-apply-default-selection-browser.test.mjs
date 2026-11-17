import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require = createRequire(new URL('../../../desktop/package.json', import.meta.url));
const {chromium} = require('playwright'), {build} = require('esbuild');

// 화면 밖 의존성은 합성 자료로 바꾼다. 선택 상태와 목록 접기만 실제 컴포넌트로 확인한다.
const stubs = {
  '@/features/auth/components/AuthProvider': `export function useAuth(){return {status:'authenticated',user:{id:1}}}`,
  '@/features/favorites/FavoritesProvider': `export function useFavorites(){return {ids:new Set(),items:[],toggle:()=>{}}}`,
  'next/navigation': `export function useSearchParams(){return new URLSearchParams('jobId=p&positionId=j')}`,
  'next/link': `export default function Link({href,children,className}){return <a href={href} className={className}>{children}</a>}`,
  '@/components/layout/PageHead': `export function PageHead(){return null}`,
  '@/features/application-status/components/LoginGate': `export function LoginGate(){return null}`,
  '@/lib/desktop': `export function useIsDesktop(){return false}`,
  '@/features/cover-letter/api': `export const coverLetterApi={get:async()=>{throw new Error('unused')}}`,
  '@/features/job-posting/api': `
    const posting={status:'ready',data:{id:'p',companyName:'시험 회사',title:'개발자 채용',positions:[{id:'j',name:'백엔드'}]}};
    const postings={status:'ready',data:{items:[{id:'p',companyName:'시험 회사',title:'개발자 채용'}]}};
    export function useJobPostings(){return postings}
    export function useJobPosting(id){return id?posting:{status:'idle'}}`,
  '@/features/application-profile/api': `
    export const applicationProfileApi={
      get:async()=>({ownerId:'1',revision:3,rows:[{id:'r1',kind:'education',title:'합성 대학교',values:{school:'합성 대학교',major:'컴퓨터공학',gpa:' '}}]}),
      schema:async()=>[{kind:'education',label:'학력',fields:[{key:'school',label:'학교명'},{key:'major',label:'전공'},{key:'gpa',label:'학점'}]}],
    }`,
  '@/features/personal-api': `
    const file=(id,category,title)=>({id,category,title,revision:2,currentFile:{id:id+'-file',name:title+'.pdf'}});
    export async function personalRequest(path,signal,method='GET',body){
      if(method==='POST'){window.posts.push(body);return {status:'needs_review',previewHash:'a'.repeat(64),checkedAt:'',issues:[],inputAuthorized:false,submissionAuthorized:false,materials:[]}}
      return {ownerId:'1',documents:[],files:[file('m1','CERTIFICATE','합성 자격증'),file('m2','PHOTO','합성 사진')]};
    }`,
};
const siblings = /^\.\/(DesktopAppStatus|LocalAutomationPanel|InputFieldReview|DraftSavePanel|InterruptedInputHistory)$/;

test('자동 입력 화면은 첨부 자료와 지원 이력을 전부 선택하고 목록을 접어 둔다', async () => {
  const web = fileURLToPath(new URL('../..', import.meta.url));
  const bundle = await build({
    stdin: {contents: `import React from 'react';import{createRoot}from'react-dom/client';import{AutoApplyFlow}from'./src/features/auto-apply/components/AutoApplyFlow';window.posts=[];createRoot(document.getElementById('root')).render(<AutoApplyFlow/>);`, resolveDir: web, loader: 'tsx'},
    bundle: true, write: false, format: 'iife', jsx: 'automatic',
    plugins: [{name: 'stubs', setup(b) {
      b.onResolve({filter: /.*/}, (args) => {
        if (args.path in stubs) return {path: args.path, namespace: 'stub'};
        if (siblings.test(args.path) && args.importer.endsWith('AutoApplyFlow.tsx')) return {path: args.path, namespace: 'empty'};
      });
      b.onLoad({filter: /.*/, namespace: 'stub'}, (args) => ({contents: stubs[args.path], loader: 'jsx', resolveDir: web}));
      b.onLoad({filter: /.*/, namespace: 'empty'}, (args) => ({contents: `export function ${args.path.slice(2)}(){return null}`}));
    }}],
  });
  const browser = await chromium.launch({headless: true, executablePath: process.env.JOBIS_TEST_BROWSER ?? fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe', import.meta.url))});
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => route.fulfill({contentType: 'text/html; charset=utf-8', body: '<div id="root"></div>'}));
    await page.goto('https://jobis.example.test/auto-apply/');
    await page.addScriptTag({content: bundle.outputFiles[0].text});
    const filesToggle = page.locator('[aria-controls="auto-apply-file-list"]');
    const profileToggle = page.locator('[aria-controls="auto-apply-profile-list"]');
    const inspect = page.getByRole('button', {name: '최신 저장본 확인', exact: true});
    const posts = () => page.evaluate(() => window.posts);

    // 진입 직후: 전부 선택, 목록은 접힘. 빈 값인 이력 항목(학점)은 선택 대상이 아니다.
    await filesToggle.getByText('2/2개 선택').waitFor();
    await profileToggle.getByText('2/2개 선택').waitFor();
    assert.equal(await filesToggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await profileToggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.getByRole('checkbox').count(), 0);
    await page.getByText('이력과 답변 2/160개 선택').waitFor();
    await inspect.click();
    await page.getByRole('status').waitFor();
    assert.deepEqual((await posts())[0].files.map((file) => file.materialId), ['m1', 'm2']);
    assert.deepEqual((await posts())[0].profile.map((row) => row.fieldKey), ['school', 'major']);

    // 펼쳐서 하나를 해제하면 접은 뒤에도 개수와 요청에 반영된다.
    await filesToggle.click();
    assert.equal(await filesToggle.getAttribute('aria-expanded'), 'true');
    const fileChecks = page.locator('#auto-apply-file-list').getByRole('checkbox');
    assert.equal(await fileChecks.count(), 2);
    assert.equal(await fileChecks.nth(0).isChecked(), true);
    assert.equal(await fileChecks.nth(1).isChecked(), true);
    await fileChecks.nth(0).uncheck();
    await filesToggle.getByText('1/2개 선택').waitFor();
    await filesToggle.click();
    assert.equal(await page.getByRole('checkbox').count(), 0);
    await filesToggle.getByText('1/2개 선택').waitFor();

    await profileToggle.click();
    const profileChecks = page.locator('#auto-apply-profile-list').getByRole('checkbox');
    assert.equal(await profileChecks.count(), 2);
    await page.getByRole('checkbox', {name: '학력 · 합성 대학교 · 전공'}).uncheck();
    await profileToggle.getByText('1/2개 선택').waitFor();
    await page.getByText('이력과 답변 1/160개 선택').waitFor();
    await inspect.click();
    await page.getByRole('status').waitFor();
    assert.deepEqual((await posts())[1].files.map((file) => file.materialId), ['m2']);
    assert.deepEqual((await posts())[1].profile.map((row) => row.fieldKey), ['school']);

    // 다시 선택하면 원래대로 돌아온다.
    await page.getByRole('checkbox', {name: '학력 · 합성 대학교 · 전공'}).check();
    await profileToggle.getByText('2/2개 선택').waitFor();
  } finally {
    await browser.close();
  }
});
