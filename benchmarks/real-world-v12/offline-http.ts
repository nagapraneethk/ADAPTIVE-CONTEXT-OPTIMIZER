import {httpObservation,type HttpAdapter} from "./probe";
// Offline-only synchronous handler harness. Real runs and grading always use loopback HTTP in Docker.
export const offlineHttp:HttpAdapter=(handler,method,path,headers,fields)=>new Promise((resolve,reject)=>{
 const resultHeaders:Record<string,string>={};
 const req={method,url:path,headers:Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]))};
 const res={statusCode:200,setHeader(k:string,v:unknown){resultHeaders[k.toLowerCase()]=String(v);},
  end(body?:string|Buffer){try{resolve(httpObservation(res.statusCode,method==="HEAD"||res.statusCode===304?Buffer.alloc(0):Buffer.from(body??""),resultHeaders,fields));}catch(e){reject(e);}}};
 try{handler(req,res);}catch(e){reject(e);}
});
