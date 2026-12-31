import {policyMetadata,PolicyPage} from '../policy'
import {terms} from '../policy-text'
export const generateMetadata=()=>policyMetadata(terms)
export default function Page(){return <PolicyPage {...terms}/>}
