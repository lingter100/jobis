import {readMrsRecheck} from './mrs-readback.mjs';
import {readFairyRecheck,readFairyNextUrl} from './fairy-readback.mjs';
export async function readDraftRecheck(session,job){
 if(job.preparation?.adapterId==='fairy-step.v1')return readFairyRecheck(session,job);
 if(job.preparation?.adapterId==='mrs-step.v1')return readMrsRecheck(session,job);
 throw Error('PC_DRAFT_RECHECK_UNSUPPORTED');
}
export async function readDraftNextUrl(session,job){
 return job.preparation?.adapterId==='fairy-step.v1'?readFairyNextUrl(session,job):null;
}
