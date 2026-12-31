import {ImageResponse} from 'next/og'
import type {Profile} from '../../model'
import {address,site} from '../../site'

export const alt='A writer’s profile on Scarr'
export const size={width:1200,height:630}
export const contentType='image/png'
export const dynamic='force-dynamic'
const api=process.env.API_ORIGIN||'http://127.0.0.1:4000'
const shades:Record<string,[string,string]>={clay:['#87381f','#de875b'],forest:['#234e43','#88a87e'],ocean:['#22405c','#71a7bb'],plum:['#533650','#c18d9c']}
const get=(path:string)=>fetch(api+path,{cache:'no-store',signal:AbortSignal.timeout(15000)})

/** The preview that LinkedIn and others show for a profile link. Read as a signed-out visitor. */
export default async function Image({params}:{params:Promise<{username:string}>}){
  const {username}=await params
  const found=await get('/users/'+encodeURIComponent(username)+'?sort=latest').catch(()=>null)
  if(found && [400,404].includes(found.status))return new Response(null,{status:404})
  // Scarr's own picture stands in for now. Nobody should keep it as this writer's.
  if(!found?.ok)return new Response(null,{status:302,headers:{location:address('/share.png'),'cache-control':'no-store'}})
  const p=(await found.json() as {user:Profile}).user
  let photo=''
  if(p.avatar_version){
    const image=await get('/avatars/'+p.id+'/'+p.avatar_version).catch(()=>null)
    if(image?.ok)photo='data:image/jpeg;base64,'+Buffer.from(await image.arrayBuffer()).toString('base64')
  }
  // The built-in font has Latin letters only. The page title still carries the full name.
  const chosen=(p.display_name??'').trim()
  const name=chosen && /^[\u0020-\u024f\u2018\u2019\u2013]+$/.test(chosen)?chosen:'@'+p.username
  const [shade,light]=shades[p.theme]??shades.clay
  const host=new URL(site()).host
  const stat=(n:number,word:string)=><div style={{display:'flex',flexDirection:'column',alignItems:'center',flex:1,padding:'20px 0',border:'2px solid #e4ddd1',borderRadius:22,background:'#fffefa'}}>
    <div style={{fontSize:50,color:'#2c2521'}}>{n.toLocaleString('en-US')}</div><div style={{fontSize:25,color:'#695e56'}}>{word+(n===1?'':'s')}</div></div>
  return new ImageResponse(<div style={{width:'100%',height:'100%',display:'flex',background:'#f5f2eb'}}>
    <div style={{width:380,height:'100%',display:'flex',alignItems:'center',justifyContent:'center',background:`linear-gradient(160deg,${light},${shade})`}}>
      {photo?<img src={photo} width={264} height={264} style={{borderRadius:132,border:'10px solid #fffefa',objectFit:'cover'}}/>:
        <div style={{width:264,height:264,borderRadius:132,border:'10px solid #fffefa',background:'#f8e7da',color:'#813017',fontSize:120,display:'flex',alignItems:'center',justifyContent:'center'}}>{(name.replace('@','')[0]??'S').toUpperCase()}</div>}
    </div>
    <div style={{flex:1,display:'flex',flexDirection:'column',justifyContent:'center',padding:'0 60px'}}>
      <div style={{fontSize:name.length>26?44:name.length>16?56:72,color:'#2c2521',letterSpacing:-2,lineHeight:1.1}}>{name}</div>
      <div style={{fontSize:30,color:'#695e56',marginTop:10}}>{'@'+p.username}</div>
      <div style={{fontSize:28,color:'#a44221',marginTop:18}}>{host+'/u/'+p.username}</div>
      <div style={{display:'flex',gap:18,marginTop:42}}>{stat(p.appreciation_count,'appreciation')}{stat(p.follower_count,'follower')}{stat(p.post_count,'post')}</div>
      <div style={{fontSize:25,color:'#695e56',marginTop:40}}>Scarr · Every scar has a story</div>
    </div>
  </div>,{...size,headers:{'cache-control':'public, max-age=600'}})
}
