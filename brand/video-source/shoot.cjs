// node shoot.cjs <out dir> <fps> <part> <parts> [times,comma]
const {chromium}=require('playwright');const [,,dir,fps,part,parts,times]=process.argv;
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1920,height:1080}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file://'+__dirname+'/film.html');await p.waitForFunction('window.ok');
const all=times?times.split(',').map(Number):Array.from({length:Math.round(31.5*fps)},(_,i)=>i/fps);
const n=all.length,a=Math.floor(n*part/parts),z=Math.floor(n*(+part+1)/parts);
for(let i=a;i<z;i++){await p.evaluate(t=>render(t),all[i]);await p.screenshot({path:`${dir}/${String(i).padStart(5,'0')}.jpg`,type:'jpeg',quality:94})}
await b.close()})();
