// src/components/theme/ThemeScript.tsx — Zero-FOUC Theme Initialization
// Syncs data-theme AND <meta name="color-scheme"> before first paint.

export function ThemeScript() {
  const code = `(function(){try{
var s=localStorage.getItem('cadence-theme')||localStorage.getItem('color-scheme');
var m=document.querySelector('meta[name="color-scheme"]');
if(s==='light'||s==='dark'){
  document.documentElement.setAttribute('data-theme',s);
  if(m)m.setAttribute('content',s);
}else{
  var d=matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.setAttribute('data-theme',d?'dark':'light');
  if(m)m.setAttribute('content','light dark');
}
}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}
