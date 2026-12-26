/** How many characters of the new text were not kept from the old one, in order. */
export function added(before:string,after:string){
  const a=[...before],b=[...after]
  let start=0,x=a.length,y=b.length
  while(start<x && start<y && a[start]===b[start])start++
  while(x>start && y>start && a[x-1]===b[y-1]){x--;y--}
  // Longest common subsequence of the part that differs, one row at a time.
  let row=new Uint16Array(y-start+1),last=new Uint16Array(y-start+1)
  for(let i=start;i<x;i++){
    ;[row,last]=[last,row]
    for(let j=start;j<y;j++){
      const n=j-start
      row[n+1]=a[i]===b[j]?last[n]+1:Math.max(last[n+1],row[n])
    }
  }
  return y-start-row[y-start]
}
