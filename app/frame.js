'use strict';
// The local top-level browser document owns the chooser. The private MCP
// panel is never granted capture rights by the plugin or its server.
async function chooseOneTab(valid){
  const video=document.createElement('video');
  let stream,timeout;
  try{
    stream=await navigator.mediaDevices.getDisplayMedia({
      video:{displaySurface:'browser',resizeMode:'none'},audio:false,
      monitorTypeSurfaces:'exclude',selfBrowserSurface:'exclude',surfaceSwitching:'exclude'
    });
    const track=stream.getVideoTracks()[0];
    if(!valid())throw Error('View changed. Close this window and try again.');
    if(track?.getSettings().displaySurface!=='browser')throw Error('Choose a browser tab. Windows and full screens are excluded.');
    video.muted=true;video.playsInline=true;video.srcObject=stream;
    await Promise.race([video.play(),new Promise((_,fail)=>{
      timeout=setTimeout(()=>fail(Error('No frame arrived. Try a screenshot instead.')),4500);
    })]);
    const width=video.videoWidth,height=video.videoHeight;
    if(!valid()||track.readyState!=='live')throw Error('View changed. Choose the tab again.');
    if(!width||!height||width>6000||height>6000||width*height>16000000)
      throw Error('Choose a smaller tab or import a screenshot up to 16 megapixels.');
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;
    canvas.getContext('2d').drawImage(video,0,0);
    return canvas;
  }finally{
    clearTimeout(timeout);stream?.getTracks().forEach(t=>t.stop());video.srcObject=null;
  }
}
