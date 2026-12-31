/** How many addresses one sitemap file holds at most. Search engines accept 50,000. Smaller files are
 * quicker to make and read. Never change this: every address would move to another file. */
export const perFile=10000
/** The highest file number. An index may not list more. client/app/sitemap-limits.ts has the same one. */
export const lastFile=50000
export const fileNumber=/^[1-9]\d{0,4}$/
