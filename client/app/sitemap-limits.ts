// What search engines accept in one sitemap file, and in one list of files.
export const mostEntries=50000
export const mostBytes=50*1024*1024
/** The highest file number. server/src/sitemap-limits.ts has the same one. */
export const lastFile=50000
/** The number in a file's address, or nothing if no such file can exist. The API is not asked then. */
export function fileNumber(text:string){
  const n=/^[1-9]\d{0,4}$/.test(text)?Number(text):0
  return n && n<=lastFile?n:undefined
}
