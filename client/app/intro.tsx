import {Pen} from './pen'

// Runs before the page is painted, and only on the front page: someone who opened a link to a story came
// to read it, and search engines count a cover over it against the site. Later pages in the same tab open without the animation,
// and so does everything for people who ask their device for less motion.
const begin=`try{if(location.pathname==='/'&&!sessionStorage.getItem('scarr:intro')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){
sessionStorage.setItem('scarr:intro','1');document.documentElement.dataset.intro='on'}}catch(e){}`
// Finds where the pen beside the logo is, so the falling one lands exactly there.
const aim=`(function(){var root=document.documentElement,intro=document.querySelector('.intro'),pen=document.querySelector('header .nib');
if(!root.dataset.intro||!intro)return;
if(pen){var r=pen.getBoundingClientRect(),s=intro.style;s.setProperty('--pen-x',r.left+r.width/2+'px');s.setProperty('--pen-y',r.top+r.height/2+'px');
s.setProperty('--pen-size',parseFloat(getComputedStyle(pen).height)/150)}
function end(){delete root.dataset.intro}
intro.addEventListener('pointerdown',end);setTimeout(end,2050)})()`

export function IntroStart(){return <script dangerouslySetInnerHTML={{__html:begin}}/>}
/** Pure decoration over a page that is already there. It ends by itself even without scripts. */
export function Intro(){
  return <>
    <div className="intro" aria-hidden="true">
      <div className="introPage"/>
      <p>Let your creativity win</p>
      <i/>
      <Pen className="introPen"/>
    </div>
    <script dangerouslySetInnerHTML={{__html:aim}}/>
  </>
}
