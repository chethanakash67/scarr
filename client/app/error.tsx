'use client'
export default function ErrorPage({retry}:{retry:()=>void}){
  return <p>couldn’t load this page. <button onClick={()=>retry()}>try again</button></p>
}
