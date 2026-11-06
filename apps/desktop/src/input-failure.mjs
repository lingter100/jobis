const stages=new Set(['check_owner','check_before_resolve','resolve_material','check_before_input','apply_field','verify_field']);
/** 예외 원문에는 인증값·사용자 자료가 들어갈 수 있어 코드와 고정 단계만 보존한다. */
export function safeInputFailure(error){
 const raw=error?.code||error?.message||'';
 const exact=typeof raw==='string'&&/^[A-Z][A-Z_]{1,79}$/.test(raw)?raw:null;
 const nested=typeof raw==='string'?/^\w+(?:\.\w+)*: Error: (PC_[A-Z_]{1,70})(?:\r?\n|$)/.exec(raw)?.[1]:null;
 return {reason:exact??nested??'UNEXPECTED_ERROR',type:['TypeError','ReferenceError','AgentError','Error'].includes(error?.name)?error.name:'Error',
  httpStatus:Number.isInteger(error?.status)?error.status:0,...(stages.has(error?.inputStage)?{inputStage:error.inputStage}:{})};
}
