import {parseFiles, type ImportPolicy} from './workbook';
self.onmessage=async({data}:{data:{files:File[];policy:ImportPolicy;allowEmpty?:boolean}})=>{try{self.postMessage({result:await parseFiles(data.files,data.policy,data.allowEmpty)});}catch(e){self.postMessage({error:e instanceof Error?e.message:'Unable to read workbook.'});}};
