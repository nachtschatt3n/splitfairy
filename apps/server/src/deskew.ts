import sharp from 'sharp';
// One pixel thread and no cache of decoded photos: every extra thread and cached picture is memory the server
// shares with everybody who is signed in. Both settings apply to the whole process.
sharp.concurrency(1);sharp.cache(false);
let last:Promise<unknown>=Promise.resolve();
/** Runs memory-hungry work one piece at a time, in the order it was asked for. Do not nest: the inner call
 *  would wait for the outer one. */
export function heavy<T>(work:()=>Promise<T>):Promise<T>{
 const run=last.then(work);last=run.catch(()=>{});return run;
}
/** Optimised JPEG coding makes a file about a tenth smaller but keeps the whole page in memory twice over.
 *  Above this many pixels it is off: the pixels are the same, the file is a little larger. */
export const OPTIMISED_PIXELS=8_000_000;
/**
 * How far a photographed receipt is turned, so that it can be turned back before the model reads it.
 *
 * On a turned page a label on the left and its price on the right sit at different heights, and the
 * reader pairs each label with the next line's price. Two prompt rules did not fix that (see
 * docs/engineering/receipt-reading.md); making the lines level does not need the model to cooperate.
 *
 * The method is a projection profile. Print is reduced to letter-sized marks, the marks are summed
 * along lines at each candidate angle, and at the right angle the sums alternate sharply between
 * full lines and empty gaps. A wrong turn is worse than none, so every doubt answers zero.
 */
/** Uploads are held to the same limit. Anything larger is not decoded. */
export const MAX_PIXELS=30_000_000;
/** Turning a long page swings its corners out and can multiply the area; past this it stays as it is. */
export const MAX_CANVAS=60_000_000;
const WORK_PIXELS=1_500_000;   // the measurement runs on a copy no larger than this
const MAX_MARKS=40_000;        // and on no more ink pixels than this
const MIN_LETTERS=40;          // fewer letter-sized marks than this do not make a page of text
const RANGE=15;                // the most that is corrected, in degrees either way
const SEARCH=40;               // the most that is looked at, so a steeper page is recognised as one
const COARSE=.5,FINE=.1;
const LEVEL=.3;                // a tilt this small does no harm, and turning resamples the print
/** How far the best angle must stand out from its strongest rival at least RIVAL_APART degrees away.
 *  Measured on synthetic pages: print reaches 1.98 at worst; noise, scattered blobs and print turned
 *  past the search reach 1.3 at best. */
const RIVAL_MARGIN=1.6,RIVAL_APART=3;

/** Ink darker than its surroundings, so a shadow across the page is not mistaken for print. */
function inkMask(pixels:Uint8Array,width:number,height:number){
 const stride=width+1,sums=new Uint32Array(stride*(height+1)),ink=new Uint8Array(width*height),radius=12;
 for(let y=0;y<height;y++){let row=0;for(let x=0;x<width;x++){row+=pixels[y*width+x];sums[(y+1)*stride+x+1]=sums[y*stride+x+1]+row;}}
 for(let y=0;y<height;y++){
  const top=Math.max(0,y-radius),bottom=Math.min(height,y+radius+1);
  for(let x=0;x<width;x++){
   const left=Math.max(0,x-radius),right=Math.min(width,x+radius+1);
   const mean=(sums[bottom*stride+right]-sums[top*stride+right]-sums[bottom*stride+left]+sums[top*stride+left])/((bottom-top)*(right-left));
   if(pixels[y*width+x]<mean-25)ink[y*width+x]=1;
  }
 }
 return ink;
}
/** Keeps only connected marks the size of letters or short words. Specks are noise; long strokes are
 *  the paper's edge, a table or a ruled line, and they need not run the way the text does. */
function letterMarks(ink:Uint8Array,width:number,height:number){
 const stack=new Int32Array(width*height),xs:number[]=[],ys:number[]=[];let letters=0;
 for(let start=0;start<ink.length;start++){
  if(!ink[start])continue;
  // `stack` doubles as the list of the mark's pixels: nothing is popped, `next` walks along it.
  let count=0,left=width,right=0,top=height,bottom=0;stack[count++]=start;ink[start]=0;
  for(let next=0;next<count;next++){
   const at=stack[next],x=at%width,y=(at-x)/width;
   if(x<left)left=x;if(x>right)right=x;if(y<top)top=y;if(y>bottom)bottom=y;
   for(let ny=Math.max(0,y-1);ny<=Math.min(height-1,y+1);ny++)for(let nx=Math.max(0,x-1);nx<=Math.min(width-1,x+1);nx++){
    const n=ny*width+nx;if(ink[n]){ink[n]=0;stack[count++]=n;}
   }
  }
  const w=right-left+1,h=bottom-top+1;
  if(count<8||h<4||h>60||w>150)continue;
  letters++;
  for(let i=0;i<count;i++){const x=stack[i]%width;xs.push(x);ys.push((stack[i]-x)/width);}
 }
 return {letters,xs,ys};
}
/** The clockwise turn of the text in an 8-bit greyscale picture, in degrees; 0 when level or unsure. */
export function textTilt(pixels:Uint8Array,width:number,height:number):number{
 const {letters,xs,ys}=letterMarks(inkMask(pixels,width,height),width,height);
 if(letters<MIN_LETTERS)return 0;
 const step=Math.max(1,xs.length/MAX_MARKS),offset=width+height,bins=new Float64Array(2*offset+2);
 /** How sharply lines and gaps alternate when the marks are summed along this angle. */
 const sharpness=(degrees:number)=>{
  bins.fill(0);const cos=Math.cos(degrees*Math.PI/180),sin=Math.sin(degrees*Math.PI/180);
  for(let i=0;i<xs.length;i+=step){const k=Math.floor(i);bins[Math.round(ys[k]*cos-xs[k]*sin)+offset]++;}
  let total=0;for(let i=1;i<bins.length;i++)total+=(bins[i]-bins[i-1])**2;
  return total;
 };
 const scores:number[]=[];let best=0,peak=-1;
 for(let i=-SEARCH/COARSE;i<=SEARCH/COARSE;i++){const score=sharpness(i*COARSE);scores.push(score);if(score>peak){peak=score;best=i*COARSE;}}
 if(Math.abs(best)>RANGE)return 0;
 const rival=Math.max(...scores.filter((_,i)=>Math.abs(i*COARSE-SEARCH-best)>=RIVAL_APART));
 if(peak<rival*RIVAL_MARGIN)return 0;
 const around=best;
 for(let i=-COARSE/FINE;i<=COARSE/FINE;i++){const angle=around+i*FINE,score=sharpness(angle);if(score>peak){peak=score;best=angle;}}
 return Math.abs(best)<LEVEL?0:Math.round(best*10)/10;
}
/** Stretches the contrast in place. sharp's own `normalize` holds the whole decoded photo in memory for it. */
function stretch(pixels:Uint8Array){
 const counts=new Uint32Array(256);for(const p of pixels)counts[p]++;
 const level=(share:number)=>{let seen=0,at=0;while(at<255&&(seen+=counts[at])<=pixels.length*share)at++;return at;};
 const low=level(.01),high=level(.99);
 if(high>low)for(let i=0;i<pixels.length;i++)pixels[i]=Math.max(0,Math.min(255,Math.round((pixels[i]-low)*255/(high-low))));
 return pixels;
}
/** The clockwise turn of a stored photo's text, after applying its orientation tag. Never throws:
 *  a picture that cannot be measured is simply left as it is. */
export async function estimateTilt(image:Buffer):Promise<number>{
 try{
  const {autoOrient:{width,height}}=await sharp(image,{limitInputPixels:MAX_PIXELS}).metadata();
  const scale=Math.min(1,Math.sqrt(WORK_PIXELS/(width*height)));
  const {data,info}=await sharp(image,{limitInputPixels:MAX_PIXELS}).rotate()
   .resize(Math.max(1,Math.floor(width*scale)),Math.max(1,Math.floor(height*scale)),{fit:'fill'})
   .flatten({background:'#fff'}).grayscale().extractChannel(0).raw().toBuffer({resolveWithObject:true});
  return textTilt(stretch(data),info.width,info.height);
 }catch{return 0;}
}
/** Whether turning a page of this size back by this angle stays within the canvas limit. */
export function canTurn(width:number,height:number,degrees:number){
 const cos=Math.abs(Math.cos(degrees*Math.PI/180)),sin=Math.abs(Math.sin(degrees*Math.PI/180));
 return (width*cos+height*sin)*(width*sin+height*cos)<=MAX_CANVAS;
}
