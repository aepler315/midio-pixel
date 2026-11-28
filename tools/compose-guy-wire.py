from pathlib import Path
import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt, fftconvolve

# Original stereo chamber miniature. Sixteen eighth-note pairs in G minor
# return three times, with changing voicing and a shared dry brushed accent.
rate = 44100
duration = 40.5
n = int(rate * duration)
dry = np.zeros((n, 2))
rng = np.random.default_rng(82740)
tau = 2 * np.pi
def time(seconds): return np.arange(int(seconds * rate)) / rate
def fq(pitch): return 440 * 2 ** ((pitch - 69) / 12)
def place(start, wave, level, pan):
    index = round(start * rate)
    length = min(len(wave), n - index)
    if length <= 0: return
    dry[index:index+length] += (level * wave[:length])[:, None] * np.array(
        [np.cos((pan + 1) * np.pi / 4), np.sin((pan + 1) * np.pi / 4)])

def tine(note, life, hard=.5):
    t = time(life+2.1)
    f = fq(note)
    env = (1-np.exp(-t/.006))*np.exp(-t/(.62+life*.50))
    env *= np.exp(-np.maximum(t-life,0)/.18)
    vibrato = .026*np.sin(tau * 4.4 * t)
    phase = tau*f*t + vibrato
    bell = np.sin(phase + (.26+.45*hard)*np.exp(-t/.10)*np.sin(phase*2.002))
    bell += .22*np.sin(2.0027*phase+.2)*np.exp(-t/.53)
    bell += .11*np.sin(3.006*phase-.12)*np.exp(-t/.33)
    return env * bell

def strings(note, life):
    t = time(life+1.2)
    f=fq(note)
    env=(1-np.exp(-t/.30)) * np.exp(-np.maximum(t-life,0)/.4) * (.88+.12*np.sin(tau*.33*t))
    phase=tau*f*t+.10*np.sin(tau*4.1*t)
    tone=np.sin(phase)+.27*np.sin(phase*2+.53)+.12*np.sin(phase*3+.21)
    tone+=.3*np.sin(tau*f*1.0018*t-.42)
    return env*tone

def bass(note, life):
    t=time(life+.65)
    p=tau*fq(note)*t
    return (1-np.exp(-t/.014))*np.exp(-t/1.3)*np.exp(-np.maximum(t-life,0)/.14)*(np.sin(p)+.37*np.sin(2*p)+.13*np.sin(3*p)*np.exp(-t/.3))

def brushed(hard):
    t=time(.49)
    sand=sosfilt(butter(3, [850,7100],fs=rate,btype='bandpass',output='sos'),rng.normal(0,1,len(t)))
    grain=sosfilt(butter(2, [2300,9300],fs=rate,btype='bandpass',output='sos'),rng.normal(0,1,len(t)))
    skin=.70*np.sin(tau*(172*t+.11*(1-np.exp(-t/.019))))*np.exp(-t/.063)
    rim=.25*np.sin(tau*921*t)*np.exp(-t/.015)
    return (1-np.exp(-t/.0015))*(skin+rim+sand*hard*.95*np.exp(-t/.049)+grain*.20*np.exp(-t/.105))

def kick():
    t=time(.44)
    return (1-np.exp(-t/.003))*np.sin(tau*(49*t+1.75*(1-np.exp(-t/.032))))*np.exp(-t/.090)

def tick():
    t=time(.12)
    noise=sosfilt(butter(2, [3200,8000],fs=rate,btype='bandpass',output='sos'),rng.normal(0,1,len(t)))
    return .68*noise*np.exp(-t/.019) + .32*np.sin(tau*820*t)*np.exp(-t/.017)

beat=.75
start=1.55
place(.08,strings(50,2.8),.058,-.13)
place(.48,tine(69,1.55,.25),.078,.22)
place(.91,tine(70,1.2,.25),.061,.3)
for turn in range(3):
    startbar=start+12*turn
    for bar,(root,chord) in enumerate([(43,[58,62,65,69]),(46,[62,65,69,72]),(45,[60,64,67,71]),(39,[58,62,65,69])]):
        t0=startbar+3*bar
        for j,p in enumerate(chord):
            # The broken voicing never attacks in lockstep.
            delays=[.012,.068,.135,.222] if bar!=1 else [.03,.40,.48,.72]
            place(t0+delays[j],tine(p,1.1+.25*(j%2),.43),.082*(1-.08*j),-.44+.16*j)
        place(t0+.013,bass(root,1.26),.26,-.10)
        if bar in (1,3):place(t0+1.57,bass(root+7,.52),.15,-.08)
        if bar in (0,2):place(t0+.005,kick(),.30,.04)
        # Buoyant off-beat rim and muted kick between the three principal snares.
        if bar in (1,2):place(t0+1.49,kick(),.38,.02)
        if bar==3:place(t0+1.48,brushed(.37),.10,.18)
        for j in [1,3,5,7]:
            place(t0+j*.375 + (.008 if j%4==1 else -.004),tick(),.06 if j==5 else .039,.36)
        if turn>=1:
            place(t0+.34,strings(chord[2]+(12 if turn==2 and bar==2 else 0),2.01),.038,-.52)
    # Three occurrences of the same fore-leaning pickup and dry snare.
    for pos,p,life,level in [(0,74,.32,.16),(.46,72,.19,.12),(.75,67,.98,.19),
                             (2.03,69,.65,.12),(3.77,70,.82,.16),(5.08,74,.48,.11),
                             (6.75,76,.50,.14),(7.32,74,.67,.13),(8.43,71,.32,.11),
                             (9.42,67,1.20,.145),(10.92,65,.48,.09)]:
        if turn==2 and pos==10.92:p=62
        place(startbar+pos,tine(p,life,.56),level,-.02)
    place(startbar+.75,brushed(.9),.37+.02*turn,.10)
    if turn==2:place(startbar+6.13,tine(79,.47,.19),.083,.42)
place(37.57,bass(43,1.6),.17,-.05)
for j,p in enumerate([58,62,67,69]):place(37.6+.067*j,tine(p,1.25,.25),.075,-.36+.18*j)

# Short stereo room impulse makes the instruments share one acoustic.
wet=np.zeros_like(dry)
for c in range(2):
    t=time(.92)
    ir=sosfilt(butter(2,3100 if c==0 else 3570,fs=rate,btype='lowpass',output='sos'),rng.normal(0,1,len(t)))
    ir*=np.exp(-t/.145)*(1-np.exp(-t/.029))
    ir[:int(.020*rate)]=0
    ir*=.124/np.sqrt(np.sum(ir*ir))
    for dt,value in [(.029,.10),(.071,.062),(.104,.045),(.163,.031)]:
        ir[int((dt+c*.0041)*rate)] += value
    wet[:,c]=fftconvolve(dry[:,c]*.76+dry[:,1-c]*.24,ir,'full')[:n]
mix = dry + wet
mix *= np.minimum(1, (duration-np.arange(n)/rate)/1.0)[:,None]
mix = np.tanh(mix*1.35)
mix *= .84 / np.max(np.abs(mix))
target = Path(__file__).resolve().parents[1] / '.smoke' / 'tower-study-offline' / 'Guy Wire.wav'
target.parent.mkdir(parents=True, exist_ok=True)
wavfile.write(target,rate,(32767*mix).astype('<i2'))
print(target, duration, 'peak', float(np.max(np.abs(mix))), 'rms', float(np.sqrt(np.mean(mix*mix))))
