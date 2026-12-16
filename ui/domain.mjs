export const defaults = {role:'Software Engineer',type:'Behavioral',level:'Mid-level',minutes:15,context:''}
export class DeviceHistory {
  key='cadence.voice.v2'
  list(){try{return JSON.parse(localStorage.getItem(this.key)||'[]')}catch{return []}}
  save(record){localStorage.setItem(this.key,JSON.stringify([record,...this.list().filter(x=>x.id!==record.id)].slice(0,25)))}
  remove(id){localStorage.setItem(this.key,JSON.stringify(this.list().filter(x=>x.id!==id)))}
}
export function clock(seconds){return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')}
