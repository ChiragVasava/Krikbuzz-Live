import express from 'express'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {advance,db,head,history,snapshot,seed} from './db.ts'
import {cursor,hub} from './hub.ts'
await seed()
const app=express(),server=createServer(app),live=await hub(server)
app.use(express.json({limit:'8kb'}))
app.get('/api/health',(_,res)=>res.json({status:'ok'}))
app.get('/api/time',(_,res)=>res.json({time:Date.now()}))
app.get('/api/matches',async(_,res)=>res.json([await snapshot()]))
app.get('/api/matches/demo/balls',async(req,res)=>{
 let seq=cursor(req.query.since??'0')
 const high=await head()
 res.type('json').write('{"balls":[')
 let sep=''
 while(seq<high&&!res.destroyed){
 const batch=await history(seq,high)
 if(!batch.length)throw Error('Missing history')
 seq=batch.at(-1)!.seq
 if(!res.write(sep+JSON.stringify(batch).slice(1,-1)))await once(res,'drain',{signal:AbortSignal.timeout(15000)})
 sep=','
 }
 res.end(']}')
})
app.use('/api',(_,res)=>res.status(404).json({error:'Not found'}))
app.use(express.static('dist'))
const errors:express.ErrorRequestHandler=(err,req,res,next)=>{
 if(res.headersSent)return next(err)
 const status=err.status||500
 res.status(status).json({error:status>=500?'Temporarily unavailable':err.message})
}
app.use(errors)
let ticking=false
const timer=setInterval(async()=>{
 if(ticking)return
 ticking=true
 try{const b=await advance();if(b)await live.reconcile()}catch{console.error('Tick delayed')}finally{ticking=false}
},75)
server.listen(Number(process.env.PORT||3000),()=>console.log('Krikbuzz ready'))
for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>{clearInterval(timer);live.close();server.close(()=>void db.end())})
