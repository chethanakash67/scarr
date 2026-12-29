/** Whether the policy pages can be seen. They are review drafts until someone approves the wording:
 * start.mjs shows them on your own computer, and a public site keeps them off until
 * SCARR_POLICIES=approved is set there. */
export function policyMode():'off'|'draft'|'approved'{
  const mode=process.env.SCARR_POLICIES
  return mode==='draft' || mode==='approved'?mode:'off'
}
