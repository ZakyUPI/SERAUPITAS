'use strict';
/* [SEC] dipindah dari <script> inline di qr.html agar lolos Content-Security-Policy (script-src 'self') */
const $=s=>document.querySelector(s), u=$('#u'), c=$('#c');
// bawaan: alamat index.html di folder yang sama dengan halaman ini (bila sudah online)
if (/^https?:/.test(location.href)) u.value = new URL('index.html', location.href).href;
function draw(){
  const text=u.value.trim(); $('#err').textContent=''; $('#shown').textContent=text;
  if(!text){ c.width=c.height=1; return; }
  try{
    const m=QR.make(text), s=10, q=4, N=(m.size+2*q)*s; c.width=c.height=N;
    const g=c.getContext('2d'); g.fillStyle='#fff'; g.fillRect(0,0,N,N); g.fillStyle='#000';
    for(let y=0;y<m.size;y++) for(let x=0;x<m.size;x++) if(m.get(x,y)) g.fillRect((x+q)*s,(y+q)*s,s,s);
  }catch(e){ $('#err').textContent=e.message; }
}
u.addEventListener('input',draw);
$('#dl').onclick=()=>{ const a=document.createElement('a'); a.download='qr-smart-energy.png'; a.href=c.toDataURL('image/png'); a.click(); };
draw();
$('#print').addEventListener('click', () => print());   // [SEC] pengganti onclick="print()"
