import numpy as np
from scipy.signal import butter,sosfilt,fftconvolve
from scipy.io import wavfile
R=48000;L=31.5;N=int(R*L);rng=np.random.default_rng(7);mix=np.zeros((N,2));send=np.zeros((N,2));pad=np.zeros((N,2))
T=lambda d:np.arange(int(R*d))/R
def add(x,t,g=1,pan=0,b=None,wet=0):
    b=mix if b is None else b; i=int(t*R); x=x[:max(0,N-i)]; s=np.stack([x*np.cos((pan+1)*np.pi/4),x*np.sin((pan+1)*np.pi/4)],1)*g*1.41
    b[i:i+len(x)]+=s
    if wet: send[i:i+len(x)]+=s*wet
fil=lambda x,f,k='low':sosfilt(butter(2,f,k,fs=R,output='sos'),x)
hz=lambda m:440*2**((m-69)/12)
saw=lambda f,t,ph=0:sum(np.sin(2*np.pi*f*n*t+ph*n)/n for n in range(1,14))
def kick():
    t=T(.34);return np.tanh(2.2*np.sin(2*np.pi*(47*t+ 11*(1-np.exp(-t*34))*.35*10/3.5))*np.exp(-t*11))+.25*rng.normal(size=len(t))*np.exp(-t*400)
def hat(d=.05):t=T(.2);return fil(rng.normal(size=len(t)),8000,'high')*np.exp(-t/d)
def clap():
    t=T(.3);n=fil(rng.normal(size=len(t)),[900,5200],'band');e=sum(np.where(t>=o,np.exp(-(t-o)*60),0) for o in(0,.011,.023))+np.exp(-t*16)*.5;return n*e
def whoosh(d,up=True):
    t=T(d);x=t/d;n=rng.normal(size=len(t));o=np.zeros(len(t));B=2400
    for i in range(0,len(t),B):
        f=250*2**((x[i] if up else 1-x[i])*5); o[i:i+B]=fil(n[max(0,i-B):i+B],[f,min(f*2.2,20000)],'band')[-len(n[i:i+B]):]
    return o*(x**2.2 if up else (1-x)**2)
def pluck(m,d=.5):
    t=T(d);f=hz(m);return (np.sin(2*np.pi*f*t+1.6*np.exp(-t*14)*np.sin(4*np.pi*f*t)))*np.exp(-t*8)
def thud():
    t=T(.5);return np.tanh(1.8*np.sin(2*np.pi*(70*t+4*(1-np.exp(-t*25))))*np.exp(-t*9))+.5*fil(rng.normal(size=len(t)),[500,2600],'band')*np.exp(-t*45)
def clank(m):t=T(.7);return sum(np.sin(2*np.pi*hz(m)*q*t)*np.exp(-t*(7+3*i))/(i+1) for i,q in enumerate((1,2.76,5.4)))
ch=[(45,[57,60,64,71]),(41,[57,60,65,69]),(48,[55,60,64,71]),(43,[55,59,62,69])]
# opening: a low drone, one note for each word
t=T(8.2);dr=sum(np.sin(2*np.pi*hz(m)*t+i)*(.8/(i+1)) for i,m in enumerate((33,45,52,57)));add(fil(dr,500)*np.minimum(1,t/2)*(.6+.4*np.sin(t*1.7)),0,.13,0,mix,.4)
for a,m in[(.35,69),(.57,72),(.79,76),(1.01,83),(2.55,68),(2.73,71)]:add(pluck(m,.8),a,.2,rng.uniform(-.4,.4),None,.9)
add(thud(),3.45,.75,0,None,.5);add(clank(56),3.45,.16,0,None,.8)
for i in range(3):add(hat(.02),3.5+i*.07,.15)
w=whoosh(1.35);add(w,3.6,.5,0,None,.3);add(whoosh(.9,False),4.95,.4,0,None,.5)
t=T(2.2);add(np.sin(2*np.pi*(38*t+9*(1-np.exp(-t*3))))*np.exp(-t*2),4.95,.75)
for i,m in enumerate((69,72,76,81)):add(pluck(m,.9),5.45+i*.16,.22,-.4+i*.27,None,1)
add(whoosh(1.5),6.5,.42,0,None,.3)
for i in range(12):add(hat(.03),6.5+1.5*(1-(1-i/12)**1.6),.06+.012*i)
# the beat: 120 a minute, from 8 to 28 seconds
for b in range(40):
    a=8+b*.5;quiet=23<=a<24
    if not quiet:add(kick(),a,.55)
    add(hat(.045),a+.25,.2,.25)
    if b%2 and not quiet:add(clap(),a,.3,0,None,.35)
    for k in(.125,.375):add(hat(.018),a+k,.07,-.3)
for bar in range(11):
    a=8+bar*2
    if a>=28:break
    root,c=ch[bar%4];t=T(2.05);env=np.minimum(1,t/.03)*np.minimum(1,(2.05-t)/.05)
    for j,m in enumerate(c):
        for de in(-.07,.07):add(fil(saw(hz(m+de),t,j),900+bar*130)*env,a,.105,np.sign(de)*.7,pad,0)
    for s in range(8):
        tb=T(.24);f=hz(root-12+(12 if s in(3,6) else 0));add(np.tanh(1.5*fil(saw(f,tb),420))*np.exp(-tb*5)*np.minimum(1,tb/.004),a+s*.25,.36 if s%2 else .2,0,pad)
    if a>=10:
        for s in range(16):
            if (s*5+bar)%8 in(0,3,5,6):add(pluck(c[(s*3+bar)%4]+12,.35),a+s*.125,.15,np.sin(s*1.9)*.7,None,.6)
add(whoosh(1,False),8,.35,0,None,.4);add(thud(),8,.6,0,None,.6)
for a in(10,11,16,18,26):add(whoosh(.45),a-.45,.35);add(thud(),a,.35,0,None,.4)
add(whoosh(1.2),12.9,.16);add(whoosh(.9),22.1,.3)
for i in range(5):add(thud(),19+i*.5,.42,0,None,.3);add(clank(57+[0,3,7,10,12][i]),19+i*.5,.17,0,None,.6)
for i,m in enumerate((69,76,81,88)):add(pluck(m,1),21.5+i*.06,.17,0,None,1)
# end: one last chord that rings out
add(thud(),28,.7,0,None,.8);t=T(3.4)
for j,m in enumerate((33,45,57,60,64,71)):add(fil(saw(hz(m),t,j),1100)*np.exp(-t*1.1)*np.minimum(1,t/.01),28,.06,(j%3-1)*.6,None,.7)
for i,m in enumerate((69,72,76,83)):add(pluck(m,1.2),28.05+i*.15,.2,-.3+i*.2,None,1)
tt=np.arange(N)/R;duck=np.where((tt>=8)&(tt<28)&~((tt>=23)&(tt<24)),1-.75*np.exp(-(tt%.5)*9),1);mix+=pad*duck[:,None]
t=T(2.4);ir=np.stack([fil(rng.normal(size=len(t)),5200)*np.exp(-t*2.9) for _ in'lr'],1);ir/=np.sqrt((ir**2).sum(0))
wet=np.stack([fftconvolve(send[:,i],ir[:,i])[:N] for i in(0,1)],1);mix+=.34*wet
mix=np.stack([fil(mix[:,i],28,'high') for i in(0,1)],1);mix=np.tanh(mix/np.abs(mix).max()*1.9);f=int(.5*R);mix[-f:]*=np.linspace(1,0,f)[:,None]
wavfile.write('music.wav',R,(mix/np.abs(mix).max()*.89*32767).astype(np.int16))
