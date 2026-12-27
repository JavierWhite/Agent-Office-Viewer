import { useEffect, useState } from 'react'
import { characterHistory, characterSummary, type Transition } from '../engine/workflow'

type Registry = ReturnType<typeof characterSummary> & {at:number; error:boolean; history:Transition[]}
export function useCharacters(live:boolean) {
  const [data,setData] = useState<Registry>({...characterSummary([]),at:0,error:false,history:[]})
  useEffect(()=>{
    if (!live) {
      setData({...characterSummary([]),at:0,error:false,history:[]})
      return
    }
    const controller = new AbortController()
    let timer = 0
    async function read() {
      try {
        const response = await fetch('/api/characters',{headers:{'X-Agent-Office':'1'},
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(8000)])})
        if (!response.ok) throw Error()
        const result:Registry = await response.json()
        const {rows,totals} = characterSummary(result.rows)
        if (!result.at || rows.length!==result.rows.length ||
          Object.entries(totals).some(([key,value])=>result.totals[key as keyof typeof totals]!==value))
          throw Error()
        if (!controller.signal.aborted) setData(prev=>({
          rows,totals,at:result.at,error:false,
          history:[...characterHistory(prev.rows,rows,result.at),...prev.history].slice(0,500),
        }))
      } catch {
        if (!controller.signal.aborted) setData(prev=>({...prev,error:true}))
      } finally {
        if (!controller.signal.aborted) timer = window.setTimeout(read,5000)
      }
    }
    void read()
    return ()=>{ controller.abort(); window.clearTimeout(timer) }
  },[live])
  return data
}
