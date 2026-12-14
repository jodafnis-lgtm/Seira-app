import {get,put} from '@vercel/blob';
import {createHash} from 'node:crypto';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const {room,data,rev}=req.body||{};
 if(req.method!=='POST'||!/^application\/json/i.test(req.headers['content-type']||'')||!/^\w{64}$/.test(room||''))return res.status(400).end();
 const path='groups/'+createHash('sha256').update(room).digest('hex')+'.bin';
 try{
  if(data===undefined){
   const file=await get(path,{access:'private',useCache:false,ifNoneMatch:rev||undefined});
   if(!file)return res.status(404).end();
   if(file.statusCode===304)return res.json({same:true});
   return res.json({rev:file.blob.etag,data:await new Response(file.stream).text()});
  }
  if(typeof data!=='string'||data.length>1500000||!/^[A-Za-z0-9+/=]{40,}$/.test(data)||typeof rev!=='string'||rev==='*')return res.status(400).end();
  const result=await put(path,data,{access:'private',addRandomSuffix:false,...(rev?{ifMatch:rev,allowOverwrite:true}:{})});
  return res.json({rev:result.etag});
 }catch(e){
  if(e.name==='BlobPreconditionFailedError'||/precondition|already exists/i.test(e.message))return res.status(409).end();
  console.error(e.name);return res.status(503).end()
 }
}
