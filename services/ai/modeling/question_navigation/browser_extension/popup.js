document.querySelector('#start').onclick=async()=>{
 const result=await chrome.runtime.sendMessage({action:'start',key:document.querySelector('#key').value});
 document.querySelector('#key').value='';document.querySelector('#status').textContent=result.message;
};
document.querySelector('#stop').onclick=async()=>{
 const result=await chrome.runtime.sendMessage({action:'stop'});document.querySelector('#status').textContent=result.message;
};
