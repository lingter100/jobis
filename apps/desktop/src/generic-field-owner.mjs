/** 브라우저 안에서 실행한다. 회사별 class/selector와 행 위치를 신원으로 쓰지 않는다. */
export function genericFieldOwner(element){
  const controls='input,textarea,select,[contenteditable="true"],[role="combobox"],[role="textbox"],[role="checkbox"],[role="radio"]';
  const excluded=new Set(['hidden','password','button','submit','reset','image']);
  const root=element.getRootNode(),form=element.form??element.closest('form');
  const visible=node=>!!node.getClientRects().length&&getComputedStyle(node).visibility!=='hidden';
  const fields=owner=>[...owner.querySelectorAll(controls)].filter(node=>node.getRootNode()===root&&
    (node.form??node.closest('form'))===form&&!node.disabled&&!excluded.has(node.type)&&
    (visible(node)||node.type==='file'&&[...(node.labels??[])].some(visible))&&
    (!node.readOnly||node.getAttribute('role')==='combobox'));
  const label=node=>node.getAttribute('aria-label')||[...(node.labels??[])].map(item=>{const copy=item.cloneNode(true);
    copy.querySelectorAll('input,textarea,select,[contenteditable],[role="listbox"],[role="option"],datalist,output,[role="status"],[hidden],[aria-hidden="true"]').forEach(child=>child.remove());
    return copy.textContent.trim();}).join(' ')||'';
  const shape=items=>JSON.stringify(items.map(node=>[node.tagName,node.type??'',node.getAttribute('role')??'',label(node),
    (node.getAttribute('name')??'').replace(/\[\d+\]|\.\d+(?=[.\[]|$)/g,'[#]')]).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
  const indexed=items=>{const paths=items.map(node=>{const name=node.getAttribute('name')??'';
    const indexes=[...name.matchAll(/\[\d+\]|\.\d+(?=[.\[]|$)/g)],last=indexes.at(-1);
    return last?{prefix:name.slice(0,last.index+last[0].length),suffix:name.slice(last.index+last[0].length)}:null;});
    return paths.every(Boolean)&&new Set(paths.map(path=>path.prefix)).size===1&&new Set(paths.map(path=>path.suffix)).size>=2;};
  for(let owner=element.parentElement;owner&&owner.getRootNode()===root;owner=owner.parentElement){
    if(['FORM','BODY','HTML'].includes(owner.tagName))break;
    const items=fields(owner);
    if(items.length>=2&&items.length<=32){
      if(indexed(items))return owner;
      const expected=shape(items),siblings=owner.parentElement?[...owner.parentElement.children]:[];
      if(siblings.some(other=>other!==owner&&!other.contains(owner)&&shape(fields(other))===expected))return owner;
    }
    if(owner.matches('fieldset,[role="group"]'))return owner;
  }
  return null;
}
