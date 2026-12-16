'use strict';
/* qr.js — pembuat QR Code kecil (tanpa library, tanpa internet). Byte mode, koreksi galat M, versi 1–10.
   Pemakaian: const m = QR.make('https://...'); // m.size, m.get(x,y) */
const QR = (() => {
  const ECC = [0,10,16,26,18,24,16,18,22,22,26], BLK = [0,1,1,1,2,2,4,4,4,5,5];
  const raw = v => { let r = (16*v+128)*v+64; if (v>=2){ const a=Math.floor(v/7)+2; r-=(25*a-10)*a-55; if(v>=7) r-=36; } return r; };
  const mul = (x,y) => { let z=0; for(let i=7;i>=0;i--){ z=(z<<1)^((z>>>7)*0x11D); z^=((y>>>i)&1)*x; } return z; };
  const rs = (data,deg) => {
    const d=Array(deg).fill(0); d[deg-1]=1; let root=1;
    for(let i=0;i<deg;i++){ for(let j=0;j<deg;j++){ d[j]=mul(d[j],root); if(j+1<deg) d[j]^=d[j+1]; } root=mul(root,2); }
    const r=Array(deg).fill(0);
    for(const b of data){ const f=b^r.shift(); r.push(0); d.forEach((c,i)=>{ r[i]^=mul(c,f); }); }
    return r;
  };
  const MASKS = [(x,y)=>(x+y)%2==0,(x,y)=>y%2==0,(x,y)=>x%3==0,(x,y)=>(x+y)%3==0,
    (x,y)=>(Math.floor(x/3)+Math.floor(y/2))%2==0,(x,y)=>x*y%2+x*y%3==0,(x,y)=>(x*y%2+x*y%3)%2==0,(x,y)=>((x+y)%2+x*y%3)%2==0];

  function make(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    let ver = 1;
    for (; ver <= 10; ver++) { if (bytes.length <= Math.floor(raw(ver)/8) - ECC[ver]*BLK[ver] - (ver<10?2:3)) break; }
    if (ver > 10) throw new Error('Teks terlalu panjang untuk QR (maks ±210 karakter).');
    const size = ver*4+17;
    const mod = Array.from({length:size},()=>Array(size).fill(false));
    const fn  = Array.from({length:size},()=>Array(size).fill(false));
    const set = (x,y,v) => { mod[y][x]=v; fn[y][x]=true; };

    // pola fungsi
    for (let i=0;i<size;i++){ set(6,i,i%2==0); set(i,6,i%2==0); }
    const finder = (cx,cy) => { for(let dy=-4;dy<=4;dy++) for(let dx=-4;dx<=4;dx++){
      const x=cx+dx,y=cy+dy; if(x>=0&&x<size&&y>=0&&y<size){ const d=Math.max(Math.abs(dx),Math.abs(dy)); set(x,y,d!=2&&d!=4); } } };
    finder(3,3); finder(size-4,3); finder(3,size-4);
    if (ver>1){ const n=Math.floor(ver/7)+2, step=Math.ceil((ver*4+4)/(n*2-2))*2, p=[6];
      for(let pos=size-7;p.length<n;pos-=step) p.splice(1,0,pos);
      p.forEach((cx,i)=>p.forEach((cy,j)=>{ if((i==0&&j==0)||(i==0&&j==n-1)||(i==n-1&&j==0)) return;
        for(let dy=-2;dy<=2;dy++) for(let dx=-2;dx<=2;dx++) set(cx+dx,cy+dy,Math.max(Math.abs(dx),Math.abs(dy))!=1); })); }
    const fmt = mask => { // level M = 0
      const data=(0<<3)|mask; let r=data; for(let i=0;i<10;i++) r=(r<<1)^((r>>>9)*0x537);
      const b=((data<<10)|r)^0x5412, g=i=>((b>>>i)&1)!=0;
      for(let i=0;i<=5;i++) set(8,i,g(i)); set(8,7,g(6)); set(8,8,g(7)); set(7,8,g(8)); for(let i=9;i<15;i++) set(14-i,8,g(i));
      for(let i=0;i<8;i++) set(size-1-i,8,g(i)); for(let i=8;i<15;i++) set(8,size-15+i,g(i)); set(8,size-8,true); };
    fmt(0);
    if (ver>=7){ let r=ver; for(let i=0;i<12;i++) r=(r<<1)^((r>>>11)*0x1F25);
      const b=(ver<<12)|r; for(let i=0;i<18;i++){ const c=((b>>>i)&1)!=0, a=size-11+i%3, d=Math.floor(i/3); set(a,d,c); set(d,a,c); } }

    // data
    const bits=[]; const push=(v,n)=>{ for(let i=n-1;i>=0;i--) bits.push((v>>>i)&1); };
    push(4,4); push(bytes.length, ver<10?8:16); bytes.forEach(b=>push(b,8));
    const cap = Math.floor(raw(ver)/8) - ECC[ver]*BLK[ver];
    push(0,Math.min(4,cap*8-bits.length)); push(0,(8-bits.length%8)%8);
    for(let pad=0xEC;bits.length<cap*8;pad^=0xEC^0x11) push(pad,8);
    const data=[]; for(let i=0;i<bits.length;i+=8) data.push(parseInt(bits.slice(i,i+8).join(''),2));
    // ECC + interleave
    const nb=BLK[ver], el=ECC[ver], rc=Math.floor(raw(ver)/8), ns=nb-rc%nb, sl=Math.floor(rc/nb);
    const blocks=[]; for(let i=0,k=0;i<nb;i++){ const dl=sl-el+(i<ns?0:1), dat=data.slice(k,k+dl); k+=dl;
      const ecc=rs(dat,el); if(i<ns) dat.push(0); blocks.push(dat.concat(ecc)); }
    const out=[]; for(let i=0;i<blocks[0].length;i++) blocks.forEach((b,j)=>{ if(i!=sl-el||j>=ns) out.push(b[i]); });
    // tempatkan
    let n=0;
    for(let right=size-1;right>=1;right-=2){ if(right==6) right=5;
      for(let v=0;v<size;v++) for(let j=0;j<2;j++){ const x=right-j, up=((right+1)&2)==0, y=up?size-1-v:v;
        if(!fn[y][x]&&n<out.length*8){ mod[y][x]=((out[n>>>3]>>>(7-(n&7)))&1)!=0; n++; } } }

    // pilih mask terbaik
    const penalty = m => {
      let p=0;
      for(let t=0;t<2;t++){ for(let a=0;a<size;a++){ let run=1; for(let b=1;b<size;b++){
        const c=t?m[b][a]:m[a][b], q=t?m[b-1][a]:m[a][b-1];
        if(c==q){ run++; if(run==5)p+=3; else if(run>5)p++; } else run=1; } } }
      for(let y=0;y<size-1;y++) for(let x=0;x<size-1;x++){ const c=m[y][x]; if(c==m[y][x+1]&&c==m[y+1][x]&&c==m[y+1][x+1]) p+=3; }
      const pat=[1,0,1,1,1,0,1];
      for(let t=0;t<2;t++) for(let a=0;a<size;a++) for(let b=0;b<=size-7;b++){
        let ok=true; for(let k=0;k<7;k++){ const c=t?m[b+k][a]:m[a][b+k]; if((c?1:0)!=pat[k]){ok=false;break;} }
        if(ok){ const l=(s,e)=>{ for(let k=s;k<e;k++){ if(k<0||k>=size) return true; if(t?m[k][a]:m[a][k]) return false; } return true; };
          if(l(b-4,b)||l(b+7,b+11)) p+=40; } }
      let dark=0; m.forEach(r=>r.forEach(c=>{ if(c)dark++; }));
      return p + Math.floor(Math.abs(dark*20-size*size*10)/(size*size))*10;
    };
    const apply = k => { for(let y=0;y<size;y++) for(let x=0;x<size;x++) if(!fn[y][x]&&MASKS[k](x,y)) mod[y][x]=!mod[y][x]; };
    let best=0,bp=1e9;
    for(let k=0;k<8;k++){ apply(k); fmt(k); const p=penalty(mod); if(p<bp){bp=p;best=k;} apply(k); }
    apply(best); fmt(best);
    return { size, get:(x,y)=>mod[y][x] };
  }
  return { make };
})();
if (typeof module !== 'undefined') module.exports = QR;
