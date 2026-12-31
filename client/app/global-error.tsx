'use client'
import './styles.css'
import {Unavailable} from './unavailable'
/** Replaces the whole page when the header itself cannot be made. The answer keeps its error status, so
 * search engines come back later instead of saving this page. */
export default function GlobalError(){return <html lang="en"><body><title>Scarr isn’t reachable right now</title><Unavailable/></body></html>}
