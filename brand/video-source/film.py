# builds film.html with fonts and logo inside
import base64,re
D='/home/user/moat/app/node_modules/@fontsource-variable/familjen-grotesk/files/familjen-grotesk-latin-wght-'
b=lambda f:base64.b64encode(open(f,'rb').read()).decode()
svg=open('/home/user/moat/brand/moat-logo.svg').read()
inner=re.search(r'<svg[^>]*>(.*)</svg>',svg,re.S).group(1)
h=open('film.src.html').read().replace('@@N',b(D+'normal.woff2')).replace('@@I',b(D+'italic.woff2')).replace('@@LOGO',inner).replace('@@LOG2',inner.replace('id="f"','id="f2"').replace('id="g"','id="g2"').replace('#f)','#f2)').replace('#g)','#g2)'))
open('film.html','w').write(h)
