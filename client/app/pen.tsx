/** The fountain pen beside the logo, also used by the opening animation. */
export function Pen({className}:{className:string}){
  return <svg className={className} viewBox="0 0 24 100" aria-hidden="true">
    <path d="M5 8a7 7 0 0 1 14 0v56H5Z" fill="#a44221"/>
    <path d="M7.5 9a4 4 0 0 1 3-4v59h-3Z" fill="#fff" opacity=".22"/>
    <path d="M17 14h3.4v24a1.7 1.7 0 0 1-3.4 0Z" fill="#e2b36c"/>
    <path d="M4.4 58h15.2v7H4.4Z" fill="#e2b36c"/>
    <path d="M6.5 65h11l1 9L12 99 5.5 74Z" fill="#2c2521"/>
    <path d="M12 98V80" stroke="#fff9ef" strokeWidth="1.1"/><circle cx="12" cy="79" r="1.9" fill="#fff9ef"/>
  </svg>
}
