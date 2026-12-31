import {policyMetadata,PolicyPage} from '../policy'
import {guidelines} from '../policy-text'
export const generateMetadata=()=>policyMetadata(guidelines)
export default function Page(){return <PolicyPage {...guidelines}/>}
