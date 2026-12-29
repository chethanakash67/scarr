import type {Purpose} from './providers.js'

const actions:Record<Purpose,{title:string,action:string}>={
  login:{title:'Sign in as an administrator',action:'sign in as an administrator'},
  signup:{title:'Finish creating your account',action:'finish creating your account'},
  reset:{title:'Reset your password',action:'reset your password'},
  google:{title:'Continue with Google',action:'continue with Google'},
  password:{title:'Save your new password',action:'save your new password'},
  delete:{title:'Delete your account',action:'permanently delete your account'}
}
const font="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;"
// Mail apps drop stylesheets, SVG and local images, so this is tables, inline styles and text.
// The code is one unbroken string so it can be copied with a double click.
export function codeEmail(purpose:Purpose,code:string){
  const {title,action}=actions[purpose]
  return {
    subject:code+' is your Scarr code',
    text:'Use '+code+' to '+action+' on Scarr. This code expires in 10 minutes. Never share it. If you did not request it, ignore this email.',
    html:`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${title}</title></head>
<body style="margin:0;padding:0;background:#f5f2eb;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#f5f2eb"><tr><td align="center" style="padding:32px 14px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:460px;">
<tr><td style="padding:0 4px 16px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>
<td width="34" height="34" align="center" bgcolor="#a44221" style="border-radius:8px;${font}font-size:21px;line-height:34px;font-weight:700;color:#ffffff;">S</td>
<td style="padding-left:10px;${font}font-size:21px;line-height:34px;font-weight:700;color:#2c2521;">Scarr</td></tr></table></td></tr>
<tr><td bgcolor="#ffffff" style="padding:30px 26px;border:1px solid #e4ddd1;border-radius:12px;">
<h1 style="margin:0 0 8px;${font}font-size:21px;line-height:28px;font-weight:600;color:#2c2521;">${title}</h1>
<p style="margin:0 0 22px;${font}font-size:15px;line-height:23px;color:#695e56;">Enter this code on Scarr to continue.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
<td align="center" bgcolor="#fbf1e9" style="padding:18px 8px 18px 15px;border-radius:9px;font-family:Consolas,Menlo,'Courier New',monospace;font-size:34px;line-height:40px;font-weight:700;letter-spacing:7px;color:#813017;">${code}</td></tr></table>
<p style="margin:18px 0 0;${font}font-size:14px;line-height:21px;color:#695e56;">It expires in <strong style="color:#2c2521;">10 minutes</strong>. Never share it with anyone.</p>
</td></tr>
<tr><td style="padding:16px 4px 0;${font}font-size:13px;line-height:20px;color:#695e56;">Didn’t ask for this? You can ignore this email.</td></tr>
</table></td></tr></table></body></html>`
  }
}
