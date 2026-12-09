import sharp from 'sharp';
const dir='.memes-local/news-ranker-lab/md-trial/';
const files=process.argv.slice(3);const W=360,H=210;
const tiles=await Promise.all(files.map(async(f,i)=>({input:await sharp(dir+f).resize(W,H,{fit:'contain',background:'#fff'}).toBuffer(),left:(i%4)*W,top:Math.floor(i/4)*(H+24)+24})));
const labels=files.map((f,i)=>`<text x="${(i%4)*W+4}" y="${Math.floor(i/4)*(H+24)+18}" font-size="16" font-family="Arial">${i+1}. ${f.slice(11,23)}</text>`).join('');
const rows=Math.ceil(files.length/4);
await sharp({create:{width:4*W,height:rows*(H+24),channels:3,background:'#fff'}}).composite([{input:Buffer.from(`<svg width="${4*W}" height="${rows*(H+24)}">${labels}</svg>`),left:0,top:0},...tiles]).jpeg({quality:70}).toFile(process.argv[2]);
