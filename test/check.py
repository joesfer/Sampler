"""Compares the GPU grid with a CPU version and takes screenshots.
python3 test/check.py [folder for the screenshots]. Needs numpy, playwright and Chrome."""
import asyncio,sys,tempfile,pathlib,numpy as np,http.server,threading,functools
from playwright.async_api import async_playwright
ROOT=pathlib.Path(__file__).resolve().parent.parent; OUT=pathlib.Path(sys.argv[1] if len(sys.argv)>1 else tempfile.mkdtemp())
class H(http.server.SimpleHTTPRequestHandler):
    def log_message(s,*a):pass
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1',8124),functools.partial(H,directory=str(ROOT/'docs'))).serve_forever,daemon=True).start()
def cpu(P,T,M,N):
    P=np.c_[P,np.ones(len(P))]@M.reshape(4,4); P=P[:,:3]; g=(np.arange(N)+.5)/N; O=np.zeros((N,N,N+1),int)
    for t in T:
        A,B,C=P[t]; d=(B[0]-A[0])*(C[1]-A[1])-(B[1]-A[1])*(C[0]-A[0])
        if d==0: continue
        x0,x1=np.searchsorted(g,[min(A[0],B[0],C[0]),max(A[0],B[0],C[0])]); y0,y1=np.searchsorted(g,[min(A[1],B[1],C[1]),max(A[1],B[1],C[1])])
        if x0==x1 or y0==y1: continue
        X,Y=np.meshgrid(g[x0:x1],g[y0:y1],indexing='ij'); b=((X-A[0])*(C[1]-A[1])-(Y-A[1])*(C[0]-A[0]))/d; c=((B[0]-A[0])*(Y-A[1])-(B[1]-A[1])*(X-A[0]))/d
        k=(b>=0)&(c>=0)&(b+c<=1); z=A[2]+b*(B[2]-A[2])+c*(C[2]-A[2]); i,j=np.nonzero(k); np.add.at(O,(i+x0,j+y0,np.clip(np.ceil(z[k]*N-.5).astype(int),0,N)),1)
    return np.cumsum(O,2)[:,:,:N]%2==1
# Showing a WebGPU canvas crashes Chrome in the container, so the page draws to a texture and the test copies it over.
FAKE="""{const old=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(k,...a){if(k!=='webgpu')return old.call(this,k,...a);const c=this;let d,f,t;
return{canvas:c,configure(o){d=o.device;f=o.format;window.fake=this},getCurrentTexture(){if(!t||t.width!==c.width||t.height!==c.height)t=d.createTexture({size:[c.width,c.height],format:f,usage:17});return t},
async show(){const w=t.width,h=t.height,s=Math.ceil(w*4/256)*256,b=d.createBuffer({size:s*h,usage:9});const e=d.createCommandEncoder();e.copyTextureToBuffer({texture:t},{buffer:b,bytesPerRow:s},[w,h]);d.queue.submit([e.finish()]);await b.mapAsync(1);const q=new Uint8Array(b.getMappedRange()),o=new ImageData(w,h);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*s+x*4,j=(y*w+x)*4,B=f[0]==='b';o.data.set([q[i+(B?2:0)],q[i+1],q[i+(B?0:2)],255],j)}const v=document.createElement('canvas');v.width=w;v.height=h;v.getContext('2d').putImageData(o,0,0);c.style.background=`url(${v.toDataURL()}) 0 0/100% 100%`}}}}"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--no-sandbox','--headless=new','--enable-unsafe-webgpu','--use-webgpu-adapter=swiftshader'])
        async def page(q,w=760,h=760):
            g=await b.new_page(viewport=dict(width=w,height=h)); await g.add_init_script(FAKE); g.on('console',lambda m:print('console',m.text)); g.on('pageerror',lambda e:print('ERR',e))
            await g.goto('http://127.0.0.1:8124/?turn=0&'+q); await g.wait_for_function("window.demo||document.body.classList.contains('failed')"); await g.wait_for_timeout(1500); await g.evaluate('fake.show()'); await g.wait_for_timeout(100); return g
        for q,N in (('model=bunny&size=64',64),('model=spot&size=128',128),('model=bunny&size=32&fill=0&cut=1',32)):
            g=await page(q); r=await g.evaluate("""async()=>{const {fitInUnitCube}=await import('./js/mesh.js');const m=demo.mesh();return{r:[...(await demo.voxelizer.read()).words],p:[...m.positions],t:[...m.triangles],m:[...fitInUnitCube(m,demo.angle())]}}""")
            w=np.array(r['r'],'<u4').reshape(N,N,-1); G=np.unpackbits(w.view('u1'),axis=2,bitorder='little').astype(bool)[:,:,:N][::-1].transpose(1,0,2)
            C=cpu(np.array(r['p']).reshape(-1,3),np.array(r['t']).reshape(-1,3),np.array(r['m']),N); S=np.zeros_like(C); D=np.pad(C,1); [np.logical_or(S,D[1:-1,1:-1,1:-1]!=np.roll(D,k,a)[1:-1,1:-1,1:-1],out=S) for a in range(3) for k in(1,-1)]; print('not on the surface',((G!=C)&~S).sum(),end=' '); print(q,'gpu',G.sum(),'cpu',C.sum(),'different',(G!=C).sum(),'|',await g.inner_text('#status')); await g.screenshot(path=str(OUT/f'{N}.png')); await g.close()
        g=await page('step=sample&size=32'); await g.wait_for_timeout(1500); await g.evaluate('fake.show()'); await g.wait_for_timeout(100); print(await g.inner_text('#status')); await g.screenshot(path=str(OUT/'sample.png')); await g.close()
        g=await page('model=bunny&size=64&cut=1',390,760); await g.evaluate("drawn.value=.5;drawn.dispatchEvent(new Event('input'))"); await g.wait_for_timeout(800); await g.evaluate('fake.show()'); await g.wait_for_timeout(100); await g.screenshot(path=str(OUT/'phone.png')); print('overflow',await g.evaluate('document.documentElement.scrollWidth')); await b.close()
asyncio.run(main())
