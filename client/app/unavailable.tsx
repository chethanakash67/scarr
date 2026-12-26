'use client'
/** Shown instead of the whole page when the account itself cannot be loaded. */
export function Unavailable(){
  return <main className="offline">
    <a className="logo" href="/" aria-label="Scarr home">Scarr</a>
    <h1>Scarr isn’t reachable right now</h1>
    <p>You’re still signed in and your drafts are safe. Try again in a moment.</p>
    <button className="primary" onClick={()=>location.reload()}>try again</button>
  </main>
}
