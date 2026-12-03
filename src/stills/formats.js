const slider=(key,label,min,max,value,step=1)=>({key,label,min,max,value,step});
const choose=(key,label,options,value)=>({key,label,options,value});
const toggle=(key,label,on=false)=>choose(key,label,['off','on'],on?'on':'off');
export const advancedStills=[
  {id:'mozjpeg',label:'MozJPEG',kind:'still',mime:'image/jpeg',ext:'jpg',alpha:false,controls:[
    slider('quality','Quality',1,100,78),choose('chroma','Chroma subsampling',['auto','4:4:4','4:2:0'],'auto'),
    slider('smoothing','Smoothing',0,100,0),slider('quant_table','Quantization table',0,8,3),
    toggle('progressive','Progressive scans',true),toggle('optimize_coding','Optimize Huffman coding',true),
    toggle('trellis_multipass','Multipass trellis'),slider('trellis_loops','Trellis iterations',1,8,1),
    toggle('trellis_opt_zero','Optimize zero blocks'),toggle('trellis_opt_table','Optimize quantization table'),
    toggle('separate_chroma_quality','Separate chroma quality'),slider('chroma_quality','Chroma quality',1,100,75)
  ]},
  {id:'oxipng',label:'OxiPNG',kind:'still',mime:'image/png',ext:'png',alpha:true,controls:[
    slider('effort','Compression effort',0,6,2),toggle('interlace','Adam7 interlacing'),toggle('optimiseAlpha','Discard hidden RGB')
  ]},
  {id:'webp-pro',label:'WebP · libwebp',kind:'still',mime:'image/webp',ext:'webp',alpha:true,controls:[
    slider('quality','Quality',1,100,78),slider('method','Encoding effort',0,6,4),
    slider('alpha_quality','Alpha quality',0,100,100),slider('alpha_filtering','Alpha filtering',0,2,1),
    slider('sns_strength','Spatial noise shaping',0,100,50),slider('filter_strength','Deblocking strength',0,100,60),
    slider('filter_sharpness','Deblocking sharpness',0,7,0),slider('segments','Segments',1,4,4),
    slider('pass','Analysis passes',1,10,1),toggle('autofilter','Automatic filter'),toggle('use_sharp_yuv','Sharp chroma conversion'),
    toggle('lossless','Lossless coding'),slider('near_lossless','Near-lossless quality',0,100,100),
    toggle('exact','Preserve hidden RGB'),toggle('low_memory','Low-memory encoder')
  ]}
];
