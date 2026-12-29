import {policyMetadata,PolicyPage} from '../policy'
import {privacy} from '../policy-text'
export const generateMetadata=()=>policyMetadata(privacy.title)
export default function Page(){return <PolicyPage {...privacy}/>}
