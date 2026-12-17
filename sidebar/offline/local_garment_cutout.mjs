// Conservative border-connected background removal for catalog photos.
// Does not claim semantic segmentation; ambiguous images are rejected.
export function prepareGarment({width:w,height:h,data}){
 const n=w*h;if(!Number.isInteger(w)||!Number.isInteger(h)||w<16||h<16||n>4000000||data.length!==n*4)throw Error('Invalid garment image');
 const out=new Uint8ClampedArray(data);let transparent=0;
 for(let i=0;i<n;i++)if(out[i*4+3]<16)transparent++;
 if(transparent/n>=.03)return {width:w,height:h,data:out};
 const border=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x===0||y===0||x===w-1||y===h-1)border.push(y*w+x);
 const bg=[0,1,2].map(c=>{const a=border.map(i=>out[i*4+c]).sort((a,b)=>a-b);return a[Math.floor(a.length/2)];});
 const distance=i=>Math.max(...bg.map((v,c)=>Math.abs(v-out[i*4+c])));
 if(border.filter(i=>distance(i)<=18).length/border.length<.95)throw Error('Complex background: use a transparent PNG');
 const seen=new Uint8Array(n),queue=new Int32Array(n);let head=0,tail=0;
 const add=i=>{if(!seen[i]&&distance(i)<=18){seen[i]=1;queue[tail++]=i;}};
 for(const i of border)add(i);
 while(head<tail){const i=queue[head++],x=i%w,y=Math.floor(i/w);if(x)add(i-1);if(x<w-1)add(i+1);if(y)add(i-w);if(y<h-1)add(i+w);}
 if(tail/n<.1||tail/n>.9)throw Error('Cannot isolate garment reliably; use a transparent PNG');
 // Reject any foreground touching the frame: the product may be cropped.
 if(border.some(i=>!seen[i]))throw Error('Garment or shadow touches image border');
 for(let i=0;i<n;i++)if(seen[i])out[i*4+3]=0;
 return {width:w,height:h,data:out};
}
