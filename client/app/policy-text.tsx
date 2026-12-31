import Link from 'next/link'
import {Decide,type Policy} from './policy'

// Every statement here describes what the code does. Change the text when the app changes.
export const privacy:Policy={path:'/privacy',title:'Privacy Policy',
  intro:'What Scarr stores about you, why, who can see it, and what you can do about it.',
  sections:[
    {id:'account',title:'Your account',body:<>
      <p>When you sign up we store your email address, name, username and when you joined. If you choose a password we store a one-way hash of it, never the password. If you use Google we store the identifier Google gives us for your account, and we receive your name and email address from Google.</p>
      <p>A photo, cover, headline, bio, links, background and date of birth are optional. Your date of birth is private. If you choose to show your birthday, only the day and month appear.</p>
      <p>Your email address is never shown to other members. Administrators can see it.</p></>},
    {id:'stories',title:'Stories, comments and what is public',body:<>
      <p>Everything you publish is public, including to people who aren’t signed in and to search engines: your stories, comments, profile, and the lists of who you follow and who follows you.</p>
      <p>When you like a story, its writer can see that it was you. When you say “I’ve been there”, everyone sees only the total, and no other member is told who it was. If you publish a story connected to someone else’s, that connection is public.</p>
      <p>Saved stories, insights and the people you block are private to you.</p></>},
    {id:'anonymous',title:'Anonymous stories',body:<>
      <p>You can publish a story without your name. Other people then see “Anonymous” on the story and on your own comments on it, and it doesn’t appear on your public profile. You choose this when you publish, and it can’t be changed afterwards.</p>
      <p>Scarr still stores that the story is yours, so that you can manage it and so that rules can be enforced. An administrator can look up who wrote it after giving a reason, and each time is recorded. People who run the database can also see it.</p>
      <p>This hides your account, not your words. Details in a story, the way you write or when you post can still tell people who you are.</p></>},
    {id:'typing',title:'How you type',body:<>
      <p>While you write a story, Scarr records the time between key presses and what kind each one was, such as a letter, the end of a sentence or a deletion. It also records refused pastes and leaving the page. It doesn’t record which letters you pressed, and it doesn’t keep the text you deleted on our server.</p>
      <p>We use this to work out a private score for how a story was written. Only you can see the number. Everyone can see whether a story was typed, spoken or both. The timings are stored with the story and are never published. The score is a signal. It can’t prove who wrote something or whether AI was used.</p></>},
    {id:'voice',title:'The microphone',body:<>
      <p>The microphone is used only after you press the mic button. Your browser turns speech into text. Depending on your browser, it may send the sound to the company that makes it, under that company’s own policy. Scarr never receives or stores the sound. We store the text you publish, how long you paused and how many words followed.</p></>},
    {id:'drafts',title:'Drafts',body:<>
      <p>An unfinished story is saved in your browser and in your account, so you can continue on another device. Other members can’t see it. It’s removed when you publish or discard it. On a shared computer, discard your draft before you leave.</p></>},
    {id:'browser',title:'Cookies and your browser’s storage',body:<>
      <p>Scarr sets one cookie of its own, which keeps you signed in for up to 7 days. Your browser’s storage holds drafts and small notes, such as having seen the opening animation. Google’s sign-in button loads from Google and may set Google’s cookies.</p>
      {process.env.SCARR_MEASURE==='on'?<p>Scarr has no advertising. It counts how often each kind of page is opened and read, how quickly pages appear, where a visit began, such as a search engine or a link, and whether it went on to a second story. Only daily totals are stored, and each is deleted once it is more than 400 days old. They hold no name, address, story, device or cookie. To count a visit once, this tab’s own storage remembers where it began and which stories you opened. That is never sent to us, and it is gone when you close the tab. If your browser asks sites not to track you, nothing is counted or remembered.</p>:
        <p>Scarr has no advertising and no analytics or tracking tools.</p>}</>},
    {id:'others',title:'Companies that handle data for Scarr',body:<>
      <p>Resend delivers our emails, Google provides its sign-in, Render hosts the site and Neon hosts the database. Our servers use your internet address to limit repeated requests.</p>
      <p><Decide>confirm this list, the countries where data is kept, and whether agreements with these companies are in place.</Decide></p></>},
    {id:'promotion',title:'Using your stories elsewhere',body:<>
      <p>Scarr may share a story in other apps only if its writer allowed it for that story. This is off unless you turn it on. We store when you allowed it, which wording you agreed to and when you turned it off. Only you and administrators can see this. An anonymous story is credited to “Anonymous”.</p>
      <p>You can turn it off at any time from the story’s ⋯ menu. We then stop sharing it, but copies that other people already made may remain.</p>
      <p><Decide>which apps Scarr uses, and how quickly it takes down its own posts of a story after a writer turns this off.</Decide></p></>},
    {id:'choices',title:'Your choices',body:<>
      <p>In Settings you can download a copy of your data, choose which notifications you get, manage blocked accounts and delete your account.</p>
      <p><Decide>who answers privacy requests and complaints, how to contact them, and which rights apply where Scarr’s members live, including under India’s data protection law.</Decide></p></>},
    {id:'deletion',title:'Deleting things',body:<>
      <p>When you delete a story or comment, it disappears from Scarr for everyone straight away. A copy stays in our database until you delete your account.</p>
      <p>You can have your account deleted after 30 days or at once. If you choose 30 days, you’re signed out and everything you wrote is hidden straight away. Until then you can sign in and keep your account.</p>
      <p>When your account is deleted, your profile, stories, comments, drafts, reactions, follows and sign-in methods are removed from the database. This can’t be undone. What other people wrote stays, including their replies to you. If an administrator took action about you, the record of it keeps your username and the reason.</p>
      <p><Decide>how long to keep copies of deleted stories, moderation records and database backups.</Decide></p></>},
    {id:'age',title:'Age',body:<p><Decide>the minimum age, and what applies to people under 18. Scarr doesn’t check anyone’s age today.</Decide></p>},
    {id:'changes',title:'Changes to this page',body:<p><Decide>the date this policy starts, and how members will hear about changes.</Decide></p>}
  ]}

export const terms:Policy={path:'/terms',title:'Terms and Conditions',
  intro:'The rules for having an account and publishing on Scarr.',
  sections:[
    {id:'who',title:'Who runs Scarr',body:<p><Decide>the legal name and address of the person or company behind Scarr, and how to contact them.</Decide></p>},
    {id:'account',title:'Your account',body:<>
      <p>Use an email address that is yours, keep your password to yourself and don’t pretend to be someone else. Your username can’t be changed after you sign up. You’re responsible for what is published from your account.</p>
      <p><Decide>the minimum age to join.</Decide></p></>},
    {id:'yours',title:'What you write is yours',body:<>
      <p>You keep ownership of your stories and comments. To run Scarr, we need to store them and show them to the people who visit.</p>
      <p><Decide>the exact permission writers give Scarr, and that it covers nothing beyond running the site unless a writer agrees separately.</Decide></p></>},
    {id:'publishing',title:'Publishing',body:<>
      <p>Stories are written by typing or speaking, not pasting. You can edit a story for 30 minutes after publishing and delete it at any time. Publish only what you have the right to share, and take care with details about other people.</p></>},
    {id:'score',title:'The writing score',body:<p>Scarr looks at typing and speaking rhythm to give each writer a private score. It isn’t a check for AI, and it isn’t a statement that a story is true or who wrote it.</p>},
    {id:'connected',title:'Connected stories',body:<p>If you publish a story as an answer to another one, both stories link to each other. If either is removed, the other stays.</p>},
    {id:'moderation',title:'When rules are broken',body:<>
      <p>Administrators can hide or delete stories, delete comments, and suspend or delete accounts that break the <Link href="/guidelines">Community Guidelines</Link>. They record a reason each time.</p>
      <p><Decide>how someone can appeal, and how quickly Scarr will answer. There is no appeal form today.</Decide></p></>},
    {id:'leaving',title:'Leaving',body:<p>You can delete your account in Settings at any time. The <Link href="/privacy#deletion">Privacy Policy</Link> says what is removed.</p>},
    {id:'law',title:'Responsibility and law',body:<p><Decide>limits of responsibility, which country’s law applies, how disputes are handled and any contact officer the law requires. A lawyer should write this part.</Decide></p>}
  ]}

export const guidelines:Policy={path:'/guidelines',title:'Community Guidelines',
  intro:'Scarr is for real experiences, told by the people who lived them. This is how we look after each other here.',
  sections:[
    {id:'real',title:'Tell your own story',body:<p>Write about something you lived through, in your own words. Don’t copy other people’s writing, pass off AI-written text as yours, or invent events and present them as real.</p>},
    {id:'kind',title:'Be kind to people who share',body:<p>Many stories here are personal. Disagree if you need to, but don’t mock, threaten, bully or keep contacting someone who wants you to stop.</p>},
    {id:'others',title:'Protect other people',body:<p>Change or leave out names and details of people who haven’t agreed to be in your story. Never publish someone’s address, phone number, private messages or documents.</p>},
    {id:'not-allowed',title:'What isn’t allowed',body:<ul>
      <li>Harassment, bullying or threats</li><li>Hate or abuse aimed at who someone is</li><li>Sexual content about anyone under 18, or sexual content shared without consent</li>
      <li>Encouraging violence, self-harm or crime</li><li>Pretending to be someone else</li><li>Sharing private information</li><li>Deliberately misleading people</li><li>Spam and advertising</li></ul>},
    {id:'danger',title:'If someone is in danger',body:<p>Contact local emergency services first. Scarr isn’t an emergency service, and reports aren’t watched around the clock.</p>},
    {id:'report',title:'Report or block',body:<>
      <p>Open the ⋯ menu on a story or profile to report it. An administrator reads each report. The person you report isn’t told who reported them.</p>
      <p>You can also block someone from their profile. You then won’t see each other’s stories, comments or profiles while signed in. Public stories can still be read by anyone who is signed out.</p></>},
    {id:'action',title:'What happens next',body:<>
      <p>An administrator may dismiss a report, hide or delete a story, delete a comment, or suspend or delete an account. Nothing is removed just because many people reported it.</p>
      <p><Decide>how to ask for a second look at a decision, and who gives it.</Decide></p></>}
  ]}
