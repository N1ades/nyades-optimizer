const range = (key, label, min, max, value) => ({key,label,min,max,value,step:1});
const choices = (key,label,options,value) => ({key,label,options,value});
const quality = range('quality','Quality',1,100,85);
const palette = range('colors','Palette colors (0 = original)',0,256,0);
const dither = choices('dither','Palette dithering',['none','FloydSteinberg','Riemersma'],'FloydSteinberg');
const compression = (...options) => choices('packing','Compression',options,options[0]);
const pix = [palette,dither];
const still = (id,label,coder,mime,controls=[],ext=id) => ({id,label,coder,mime,controls,ext,kind:'still',backend:'magick'});
const animation = (id,label,coder,mime,controls,ext) => ({...still(id,label,coder,mime,controls,ext),kind:'animation'});

export const desktopFormats = [
  still('jp2','JPEG 2000','JP2','image/jp2',[quality]),
  still('j2k','JPEG 2000 codestream','J2K','image/j2c',[quality]),
  still('qoi','QOI','QOI','image/qoi',pix),
  still('dds','DirectDraw Surface','DDS','image/vnd-ms.dds',[compression('DXT5','DXT1','raw'),range('mipmaps','Mip levels',0,12,0)]),
  still('exr','OpenEXR','EXR','image/x-exr',[compression('Zip','ZipS','Piz','RLE','raw')]),
  still('hdr','Radiance HDR','HDR','image/vnd.radiance'),
  still('tga','Targa','TGA','image/x-tga',[compression('RLE','raw'),...pix]),
  still('ico','Windows icon','ICO','image/vnd.microsoft.icon',pix),
  still('cur','Windows cursor','CUR','image/x-icon',pix),
  still('psd','Photoshop composite','PSD','image/vnd.adobe.photoshop',[compression('RLE','raw')]),
  still('psb','Photoshop large composite','PSB','image/vnd.adobe.photoshop',[compression('RLE','raw')]),
  still('pcx','PC Paintbrush','PCX','image/x-pcx',pix),
  still('ppm','Portable pixmap','PPM','image/x-portable-pixmap'),
  still('pgm','Portable graymap','PGM','image/x-portable-graymap'),
  still('pbm','Portable bitmap','PBM','image/x-portable-bitmap'),
  still('pam','Portable arbitrary map','PAM','image/x-portable-arbitrarymap'),
  still('pfm','Portable floatmap','PFM','image/x-portable-floatmap'),
  still('dpx','Digital Picture Exchange','DPX','image/x-dpx'),
  still('cin','Cineon','CIN','image/x-cineon'),
  still('fits','FITS','FITS','image/fits'),
  still('sgi','Silicon Graphics','SGI','image/sgi',[compression('RLE','raw')]),
  still('sun','Sun raster','SUN','image/x-sun-raster',[], 'ras'),
  still('farbfeld','Farbfeld','FARBFELD','application/octet-stream',[], 'ff'),
  still('xpm','X PixMap','XPM','image/x-xpixmap',pix),
  still('xbm','X BitMap','XBM','image/x-xbitmap'),
  still('jng','JPEG Network Graphics','JNG','image/x-jng',[quality]),
  still('wbmp','Wireless bitmap','WBMP','image/vnd.wap.wbmp'),
  still('pict','QuickDraw PICT','PICT','image/x-pict',[],'pct'),
  animation('mng','Multiple-image Network Graphics','MNG','video/x-mng',pix,'mng'),
  animation('jxl-sequence','Animated JPEG XL','JXL','image/jxl',[quality],'jxl'),
  animation('avif-sequence','Animated AVIF','AVIF','image/avif',[quality],'avif'),
  animation('aseprite','Aseprite animation','ASE','image/x-aseprite',[],'aseprite')
];

export const desktopReaders = new Map(desktopFormats.map(f => [f.ext,f.coder]));
for (const [coder,extensions] of Object.entries({
  HEIC:'heic heif hif', TIFF:'tif tiff', JPEG:'jpeg jpg', PNG:'png', GIF:'gif', WEBP:'webp', JXL:'jxl', AVIF:'avif avifs',
  DNG:'dng',CRW:'crw',CR2:'cr2',CR3:'cr3',ARW:'arw',SRF:'srf',SR2:'sr2',NEF:'nef',NRW:'nrw',RAF:'raf',RW2:'rw2',ORF:'orf',PEF:'pef',
  DCM:'dcm dicom',XCF:'xcf',MPO:'mpo',ICON:'icon',PCD:'pcd',DCX:'dcx',PBM:'pnm',PICT:'pict',MNG:'mng',
  J2K:'j2c jpc',JP2:'jpf jpx',ASE:'ase aseprite',EXR:'exr',MIFF:'miff',FARBFELD:'farbfeld',SGI:'rgb rgba bw'
})) for (const ext of extensions.split(' ')) desktopReaders.set(ext,coder);
export const fileExtension = file => (file.name || '').toLowerCase().split('.').pop();
