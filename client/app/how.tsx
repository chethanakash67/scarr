import Link from 'next/link'

/** How Scarr works. `short` is what the quick dialog shows, and the full page adds `more`.
 * Every statement describes what the code does. Change the text when the app changes. */
export const how:{id:string,title:string,short?:string,more?:React.ReactNode}[]=[
  {id:'what',title:'What Scarr is',more:<p>Scarr is a place to read and share things people lived through, in their own words. Anyone can read without an account. You need one to write, comment, follow people or save stories.</p>},
  {id:'write',title:'Writing a story',
    short:'Share something you lived through, in 80 to 5,000 characters. Everyone can read it. You can edit it for 30 minutes after publishing and delete it at any time.',
    more:<><p>Stories are typed or spoken, not pasted. Tags are optional. They help people who went through something similar find you.</p>
      <p>A story you haven’t finished is saved while you write, on your device and in your account, so you can go on from another device. Only you can see it. Another device shows your latest words once it is online and has loaded them.</p></>},
  {id:'record',title:'Typing and speaking',
    short:'Type it out or use the mic. We record timings and key categories like corrections, never the letters in the typing log. For speech we record how long you paused and how many words followed, never the audio. The post itself is public. Drafts are private and saved to your account.'},
  {id:'public',title:'Who can find your story',more:<><p>A published story is public. People can read it without an account, and Google and other search engines can show it, also when it is anonymous. Your profile and comments are public too.</p>
    <p>Deleting a story takes it off Scarr straight away. A search engine may show its first lines until it visits the page again, and copies other people made can stay.</p></>},
  {id:'anonymous',title:'Posting anonymously',
    short:'You can post a story anonymously. Then nobody sees your name on it or on your replies to it, and only you find it on your profile. You can’t add your name later. Administrators can look up the writer for a safety reason, and each time is recorded. If you allow it, Scarr may also share a story in other apps. That’s off unless you tick it.',
    more:<><p>To do it, tick “Post anonymously” before you publish. This hides your account, not your words. If you name a place, a company or a person, someone may still recognise you. Leave out what only you would know.</p>
      <p>Publishing and letting Scarr share a story are two separate choices. Without the second one, Scarr doesn’t post your story in other apps.</p></>},
  {id:'been',title:'“I’ve been there” and connected stories',
    short:'“I’ve been there” tells a writer they’re not alone. They see how many people said it, never who. If you want, you can answer with your own story, and the two link to each other.',
    more:<p>If one of two connected stories is removed, the other stays.</p>},
  {id:'feed',title:'What you see in the feed',
    short:'For you prioritizes recent posts by writers you follow. Appreciations help writers reach new readers. You can appreciate each writer once and undo it on their profile. Following only shows writers you follow.',
    more:<p>To read everything in order, open <Link href="/stories">all stories</Link>.</p>},
  {id:'score',title:'The private writing score',
    short:'Your posts get a private score out of 5 for how naturally they were typed or spoken. Only you see it. Writing without corrections costs nothing, and very short posts may not get one. It’s a signal from timing alone. It can’t tell whether AI was used, who wrote a story or whether it’s true.',
    more:<p>Readers see only whether a story was typed, spoken or both. That is no promise that a story is true.</p>},
  {id:'report',title:'Reporting and blocking',more:<p>Open the ⋯ menu on a story or a profile to report it. Someone who runs Scarr reads it, and the person you report isn’t told who did. You can also block someone from their profile. You then won’t see each other on Scarr while signed in.</p>}
]
