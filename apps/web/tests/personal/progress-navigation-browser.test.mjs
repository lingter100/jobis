import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const require=createRequire(new URL('../../../desktop/package.json',import.meta.url));
const {chromium}=require('playwright'),{build}=require('esbuild');
const web=fileURLToPath(new URL('../..',import.meta.url));
const stubs={
  'next/image':`export default function Image(){return null}`,
  'next/link':`export default function Link({href,children,...props}){return <a href={href} {...props}>{children}</a>}`,
  'next/navigation':`export function usePathname(){return '/today/in-progress'};const router={replace:href=>window.replaced=href};export function useRouter(){return router}`,
  '@/features/auth/components/AuthProvider':`export function useAuth(){return {status:'guest'}}`,
  '@/features/application-status/status':`export function useApplicationStatus(){return {status:'ready',rows:[]}}`,
  '@/features/notification/components/NotificationMenu':`export function NotificationMenu(){return null}`,
  '@/features/application-status/demo':`export const DEMO=false`,
  '@/lib/desktop':`export function useIsDesktop(){return true}`,
};
test('오늘 할 일 메뉴와 PC 앱 첫 진입은 지원중을 열고 기존 할 일 메뉴를 유지한다',async()=>{
  const bundle=await build({stdin:{contents:`import React from 'react';import{createRoot}from'react-dom/client';import{AppFrame}from'./src/components/layout/AppFrame';import{DesktopHome}from'./src/components/layout/DesktopHome';createRoot(document.getElementById('root')).render(<AppFrame><DesktopHome/></AppFrame>);`,resolveDir:web,loader:'tsx'},bundle:true,write:false,format:'iife',jsx:'automatic',plugins:[{name:'screen-stubs',setup(b){b.onResolve({filter:/.*/},a=>a.path in stubs?{path:a.path,namespace:'stub'}:undefined);b.onLoad({filter:/.*/,namespace:'stub'},a=>({contents:stubs[a.path],loader:'tsx',resolveDir:web}));}}]});
  const browser=await chromium.launch({headless:true,executablePath:process.env.JOBIS_TEST_BROWSER??fileURLToPath(new URL('../../../desktop/browser/chromium-1248/chrome-win64/chrome.exe',import.meta.url))});
  try{
    const page=await browser.newPage();await page.setContent('<div id="root"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
    const today=page.getByRole('link',{name:'오늘 할 일',exact:true});await today.waitFor();
    assert.equal(await today.getAttribute('href'),'/today/in-progress');
    assert.equal(await page.getByRole('link',{name:'지원중',exact:true}).getAttribute('aria-current'),'page');
    assert.equal(await page.getByRole('link',{name:'할 일',exact:true}).getAttribute('href'),'/today');
    await page.waitForFunction(()=>window.replaced);assert.equal(await page.evaluate(()=>window.replaced),'/today/in-progress');
  }finally{await browser.close();}
});
