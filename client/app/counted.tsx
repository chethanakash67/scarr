import {Opened} from './measure'
/** Marks a page as really shown. Nothing at all unless SCARR_MEASURE=on. */
export const Counted=(props:Parameters<typeof Opened>[0])=>process.env.SCARR_MEASURE==='on'?<Opened {...props}/>:null
