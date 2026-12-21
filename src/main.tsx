import {createRoot} from 'react-dom/client'
import {useState,useEffect} from 'react'
import type {Snapshot,Ball} from './cricket.ts'
function Match(){
 const [data,set]=useState<Snapshot>()
 useEffect(()=>{fetch('/api/matches').then(r=>r.json()).then(([m])=>{
 set(m)
 const ws=new WebSocket('/ws?matchId=demo&since='+m.lastSeq)
 ws.onmessage=e=>{const b:Ball=JSON.parse(e.data);if(b.type==='ball')set({...m,score:b.score})}
 })},[])
 return data?<h1>{data.teams[data.score.team]} {data.score.runs}/{data.score.wickets} ({data.score.overs})</h1>:'Loading'
}
createRoot(document.getElementById('root')!).render(<Match/>)
