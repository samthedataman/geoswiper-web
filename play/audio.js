// Original mobile tracks and feedback. Only the active visible round plays.
const clip=(name,volume,loop=false)=>{
  const audio=new Audio();
  audio.preload="none";
  audio.src="/play/audio/"+name+".wav";
  audio.loop=loop;
  audio.volume=volume;
  return audio;
};
const tracks={explore:clip("explore",0.18,true),sprint:clip("sprint",0.2,true)};
const effects=Object.fromEntries(["correct","wrong","timeout","newbest","serieswin"].map(name=>[name,clip(name,0.45)]));
const button=document.getElementById("sound");
let enabled=true,current,wanted;
try{enabled=localStorage.getItem("gs-mute")!=="yes";}catch{}
function update(){
  button.setAttribute("aria-label",enabled?"Mute sound":"Turn sound on");
  button.title=button.getAttribute("aria-label");
  button.querySelector("use").setAttribute("href",enabled?"#loud":"#muted");
  const next=enabled&&!document.hidden?tracks[wanted]:null;
  if(current!==next){
    current?.pause();
    current=next;
    if(current)current.play().catch(()=>{});
  }
  if(!enabled||document.hidden)for(const audio of Object.values(effects))audio.pause();
}
export function music(track){
  if(wanted!==track){wanted=track;update();}
}
export function effect(name){
  if(enabled&&!document.hidden&&effects[name]){
    const a=effects[name];a.currentTime=0;a.play().catch(()=>{});
  }
}
button.onclick=()=>{
  enabled=!enabled;
  try{localStorage.setItem("gs-mute",enabled?"no":"yes");}catch{}
  update();
};
document.addEventListener("visibilitychange",update);
window.addEventListener("pagehide",()=>music(null));
update();
