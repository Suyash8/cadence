// src/components/theme/ThemeScript.tsx — Zero-FOUC Theme Initialization
// Syncs data-theme AND <meta name="color-scheme"> before first paint.
// Dark is the default: a visitor with no stored preference lands in dark, not
// on whatever their OS happens to be set to. Only an explicit choice moves it.

export function ThemeScript() {
  const code = `(function(){try{
var s=localStorage.getItem('cadence-theme')||localStorage.getItem('color-scheme');
var t;
if(s==='light'||s==='dark'){t=s;}
else if(s==='system'){t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';}
else{t='dark';}
var m=document.querySelector('meta[name="color-scheme"]');
document.documentElement.setAttribute('data-theme',t);
if(m)m.setAttribute('content',t);
}catch(e){}})();`;
  return <script dangerouslySetInnerHTML={{ __html: code }} />;
}
