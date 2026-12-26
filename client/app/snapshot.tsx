'use client'
import {useEffect,useRef,useState} from 'react'
import type {Profile} from './model'
import {hills} from './profile-art'
import {Icon,Modal} from './shell'

const width=1080,height=1350
// Where the profile link is drawn, so the preview can put a real link over it.
const pill={y:762,height:76}
const shades:Record<string,[string,string]>={clay:['#87381f','#de875b'],forest:['#234e43','#88a87e'],ocean:['#22405c','#71a7bb'],plum:['#533650','#c18d9c']}
const face=(weight:number,size:number)=>weight+' '+size+'px system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif'
const number=(n:number)=>n<10000?n.toLocaleString('en-US'):new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(n)

function picture(src:string){
  return new Promise<HTMLImageElement|null>(resolve=>{
    const image=new Image()
    image.onload=()=>resolve(image);image.onerror=()=>resolve(null)
    image.src=src
  })
}
function fill(c:CanvasRenderingContext2D,image:HTMLImageElement,x:number,y:number,w:number,h:number){
  const scale=Math.max(w/image.width,h/image.height)
  c.drawImage(image,x+(w-image.width*scale)/2,y+(h-image.height*scale)/2,image.width*scale,image.height*scale)
}
/** Centred text that shrinks to fit, then ends in … if it is still too long. */
function line(c:CanvasRenderingContext2D,text:string,y:number,weight:number,size:number,smallest:number,max:number,colour:string){
  c.fillStyle=colour;c.textAlign='center'
  for(c.font=face(weight,size);size>smallest && c.measureText(text).width>max;)c.font=face(weight,size-=2)
  let chars=[...text]
  if(c.measureText(text).width>max){
    while(chars.length && c.measureText(chars.join('')+'…').width>max)chars=chars.slice(0,-1)
    text=chars.join('')+'…'
  }
  c.fillText(text,width/2,y)
  return c.measureText(text).width
}
function box(c:CanvasRenderingContext2D,x:number,y:number,w:number,h:number,r:number,colour:string,border?:string){
  c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=colour;c.fill()
  if(border){c.strokeStyle=border;c.lineWidth=2;c.stroke()}
}
async function draw(canvas:HTMLCanvasElement,p:Profile,address:string){
  const [cover,photo]=await Promise.all([
    p.cover_version?picture('/api/covers/'+p.id+'/'+p.cover_version):null,
    p.avatar_version?picture('/api/avatars/'+p.id+'/'+p.avatar_version):null
  ])
  const c=canvas.getContext('2d')!,name=p.display_name||p.username
  const [shade,light]=shades[p.theme]??shades.clay
  c.setTransform(1,0,0,1,0,0)
  c.fillStyle='#fffefa';c.fillRect(0,0,width,height)
  // The same landscape, or the member's own cover, as on the profile.
  const top=440
  c.save();c.beginPath();c.rect(0,0,width,top);c.clip()
  if(cover)fill(c,cover,0,0,width,top)
  else{
    const sky=c.createLinearGradient(0,0,120,top)
    sky.addColorStop(0,light);sky.addColorStop(.8,'#fff1c9')
    c.fillStyle=sky;c.fillRect(0,0,width,top)
    const scale=top/240
    c.translate(width/2-660*scale,0);c.scale(scale,scale)
    for(const [r,colour,alpha] of [[74,'#ffefbf',.22],[58,'#fff3cf',1]] as const){
      c.globalAlpha=alpha;c.fillStyle=colour;c.beginPath();c.arc(780,110,r,0,7);c.fill()
    }
    for(const [d,tone,alpha] of hills){
      c.globalAlpha=alpha;c.fillStyle=tone==='light'?light:tone==='shade'?shade:tone;c.fill(new Path2D(d))
    }
  }
  c.restore()
  const radius=138,y=top+6
  c.fillStyle='#fffefa';c.beginPath();c.arc(width/2,y,radius+13,0,7);c.fill()
  c.save();c.beginPath();c.arc(width/2,y,radius,0,7);c.clip()
  if(photo)fill(c,photo,width/2-radius,y-radius,radius*2,radius*2)
  else{
    c.fillStyle='#f8e7da';c.fillRect(width/2-radius,y-radius,radius*2,radius*2)
    c.textBaseline='middle';line(c,[...name][0]?.toUpperCase()??'S',y+6,650,132,132,260,'#813017');c.textBaseline='alphabetic'
  }
  c.restore()
  line(c,name,678,720,78,46,width-140,'#2c2521')
  line(c,'@'+p.username,730,450,34,26,width-140,'#695e56')
  // Measure first, so the shape fits behind the text.
  c.font=face(600,34)
  const link=Math.min(width-140,c.measureText(address).width+84)
  box(c,(width-link)/2,pill.y,link,pill.height,pill.height/2,'#f8e7da')
  line(c,address,pill.y+50,600,34,20,link-60,'#a44221')

  const left=90,wide=width-left*2
  box(c,left,884,wide,136,26,'#fdf6ec','#ecdcc6')
  const label=p.appreciation_count===1?'appreciation':'appreciations',total=number(p.appreciation_count)
  c.font=face(700,60);const a=c.measureText(total).width
  c.font=face(500,34);const b=c.measureText(label).width
  let x=(width-(58+22+a+18+b))/2
  c.save();c.translate(x,923);c.scale(58/24,58/24);c.fillStyle='#d08a2e'
  c.fill(new Path2D('M12 2l3 6.4 7 1-5 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5-5 7-1Z'));c.restore()
  c.textAlign='left';x+=80
  c.fillStyle='#2c2521';c.font=face(700,60);c.fillText(total,x,973)
  c.fillStyle='#695e56';c.font=face(500,34);c.fillText(label,x+a+18,971)
  const half=(wide-28)/2
  ;([[p.follower_count,'follower',left],[p.post_count,'post',left+half+28]] as const).forEach(([n,word,at])=>{
    box(c,at,1048,half,150,26,'#fffefa','#e4ddd1')
    c.textAlign='center'
    c.fillStyle='#2c2521';c.font=face(700,58);c.fillText(number(n),at+half/2,1118)
    c.fillStyle='#695e56';c.font=face(500,30);c.fillText(word+(n===1?'':'s'),at+half/2,1164)
  })
  // The Scarr mark, drawn like icon.svg.
  c.font=face(700,40);const brand=c.measureText('Scarr').width
  c.font=face(450,28);const motto=c.measureText('Every scar has a story').width
  x=(width-(52+14+brand+24+motto))/2
  c.save();c.translate(x,1245);c.scale(52/40,52/40)
  c.fillStyle='#a44221';c.beginPath();c.roundRect(0,0,40,40,9);c.fill()
  c.strokeStyle='#fff9ef';c.lineWidth=4.8;c.lineCap='round'
  c.stroke(new Path2D('M29 11.7C25 7.1 11.6 7.6 11.6 14.2c0 7.2 17 3.5 17 11.5 0 6.7-13 7.7-18 2.1'))
  c.fill(new Path2D('M14 28 25.5 12 18 25Z'));c.restore()
  c.textAlign='left';c.fillStyle='#2c2521';c.font=face(700,40);c.fillText('Scarr',x+66,1285)
  c.fillStyle='#695e56';c.font=face(450,28);c.fillText('Every scar has a story',x+66+brand+24,1283)
  return link
}

export function Snapshot({person:p,close}:{person:Profile,close:()=>void}){
  const canvas=useRef<HTMLCanvasElement>(null)
  const [link,setLink]=useState(0)
  const [message,setMessage]=useState('')
  const [canShare,setCanShare]=useState(false)
  const url=location.origin+'/u/'+p.username
  const address=location.host+'/u/'+p.username
  const name=p.display_name||'@'+p.username
  useEffect(()=>{
    let here=true
    draw(canvas.current!,p,address).then(w=>{if(here)setLink(w)}).catch(()=>{if(here)setMessage('The card could not be drawn. Close this and try again.')})
    try{setCanShare(!!navigator.canShare?.({files:[new File(['x'],'x.png',{type:'image/png'})]}))}catch{}
    return ()=>{here=false}
  },[p,address])
  const file=()=>new Promise<File>((resolve,reject)=>canvas.current!.toBlob(
    blob=>blob?resolve(new File([blob],'scarr-'+p.username+'.png',{type:'image/png'})):reject(Error('no image')),'image/png'))
  async function download(){
    try{
      const href=URL.createObjectURL(await file()),a=document.createElement('a')
      a.href=href;a.download='scarr-'+p.username+'.png';a.click()
      setTimeout(()=>URL.revokeObjectURL(href),10000)
      setMessage('Saved as a picture. Add your profile link to the post so people can open it.')
    }catch{setMessage('The picture could not be saved. Try again.')}
  }
  async function share(){
    try{await navigator.share({files:[await file()],title:name+' on Scarr',text:url})}
    catch(e){if((e as Error).name!=='AbortError')setMessage('Sharing did not work here. Download the picture instead.')}
  }
  async function copy(){
    try{await navigator.clipboard.writeText(url);setMessage('Link copied.')}
    catch{window.prompt('Copy profile link',url)}
  }
  const percent=(n:number,of:number)=>100*n/of+'%'
  return <Modal title="Profile snapshot" close={close}>
    <div className="snapshot">
      <div className="snapshotCard" data-ready={link>0}>
        <canvas ref={canvas} width={width} height={height} role="img"
          aria-label={name+', @'+p.username+'. '+p.appreciation_count+' appreciations, '+p.follower_count+' followers, '+p.post_count+' posts.'}/>
        {link>0 && <a href={url} target="_blank" rel="noopener" aria-label={address} title="Open this profile" style={{
          left:percent((width-link)/2,width),width:percent(link,width),top:percent(pill.y,height),height:percent(pill.height,height)}}/>}
      </div>
      <div className="snapshotActions">
        {canShare && <button className="primary" disabled={!link} onClick={share}>Share card</button>}
        <button className={canShare?'':'primary'} disabled={!link} onClick={download}>Download picture</button>
        <button onClick={copy}><Icon name="link"/>Copy link</button>
        <a href={'https://www.linkedin.com/sharing/share-offsite/?url='+encodeURIComponent(url)} target="_blank" rel="noopener noreferrer">Post on LinkedIn <Icon name="arrow"/></a>
      </div>
      {message && <p role="status">{message}</p>}
      <p className="muted">A picture can’t hold a working link. Paste your profile link in the post too, and sites like LinkedIn show it as a card people can open.</p>
    </div>
  </Modal>
}
