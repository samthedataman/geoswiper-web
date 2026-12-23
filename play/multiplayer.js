import { decodeRaceEvent, encodeRaceCommand } from "./engine.mjs";

// Only a fresh, single-use ticket crosses to the socket host. The session
// cookie stays on the website. A late ticket cannot reopen a cancelled queue.
export function raceLink(api,origin,playerId){
  let socket,epoch=0,ready=false,timer;
  const link={
    onSignal:null,
    async connect(retry=true){
      if(ready&&socket?.readyState===1)return link.onSignal?.({kind:"connected"});
      if(timer&&!ready)return;
      link.close();
      const mine=epoch;
      const lost=()=>{
        if(mine!==epoch)return;
        link.close();link.onSignal?.({kind:"disconnected"});
      };
      timer=setTimeout(lost,11000);
      try{
        const {pass}=await api("pass",{playerId});
        if(mine!==epoch)return;
        socket=new WebSocket(origin.replace(/^http/,"ws")+"/api/race",["geoswiper-race-v1","pass."+pass]);
        socket.onmessage=m=>{
          if(mine!==epoch)return;
          const event=decodeRaceEvent(m.data);
          if(!event)return;
          if(event.type==="hello"){
            clearTimeout(timer);ready=true;
            link.onSignal?.({kind:"connected"});
          }else if(ready)link.onSignal?.({kind:"event",event});
        };
        socket.onerror=socket.onclose=()=>{
          if(epoch!==mine)return;
          // A rolling server change can invalidate a pass before hello.
          // No join has been sent yet. Retry only this initial upgrade.
          if(!ready&&retry){
            link.close();
            const waiting=epoch;
            timer=setTimeout(()=>{
              if(epoch!==waiting)return;
              timer=null;
              link.connect(false);
            },400);
          }else lost();
        };
      }catch{lost();}
    },
    send(command){
      if(ready&&socket?.readyState===1)socket.send(encodeRaceCommand(command));
    },
    close(){
      epoch++;clearTimeout(timer);timer=null;ready=false;socket?.close();socket=null;
    }
  };
  return link;
}
export function setupVersus({$,api,badge,online,open,me,race,newCode}){
  const panel=$("panel");
  const active=()=>panel.open&&!$("people").hidden;
  const series=()=>$("series").value==="five";
  const join=(invite,best=series())=>race({invite,series:best});
  let poll,typing,version=0,contacts,players,busy=false;
  const error=e=>{$("peopleError").textContent=e.message;};
  function row(parent,title,platform,actions){
    const line=document.createElement("div"),name=document.createElement("span");
    name.textContent=title;line.className="contact";
    if(platform)name.append(badge(platform));
    line.append(name);
    for(const [label,fn] of actions){
      const b=document.createElement("button");
      b.className="ghost";b.textContent=label;
      b.onclick=async()=>{
        if(busy)return;
        busy=b.disabled=true;
        try{await fn();}catch(e){error(e);}finally{busy=b.disabled=false;}
      };
      line.append(b);
    }
    $(parent).append(line);
  }
  const contact=(playerId,action,id)=>api("contact",{me:me(),playerId,action,id,...(action==="challenge"?{series:series()}:{})});
  async function list(){
    const query=$("search").value.trim(),v=++version;
    try{
      const items=query?(await api("search?q="+encodeURIComponent(query))).players:
        [...players.online,...contacts.friends,...players.opponents.map(o=>o.card),...players.recent];
      if(!active()||v!==version)return;
      const seen=new Set(),friends=new Set(contacts.friends.map(f=>f.playerId));
      $("players").replaceChildren();
      for(const p of items){
        if(seen.has(p.playerId))continue;
        seen.add(p.playerId);
        const buttons=[];
        if(!friends.has(p.playerId)&&!contacts.sentRequests.includes(p.playerId)){
          buttons.push(["Add",async()=>{await contact(p.playerId,"request");contacts.sentRequests.push(p.playerId);list();}]);
        }
        buttons.push(["Race",async()=>{
          const {code}=await contact(p.playerId,"challenge");
          if(active()&&code)join({host:true,code});
        }]);
        const here=p.online||players.online.some(o=>o.playerId===p.playerId);
        row("players",p.name+(p.percentRight==null?"":" · "+p.percentRight+"%")+(here?" · Online":friends.has(p.playerId)?" · Friend":query?"":" · Recent"),p.platform,buttons);
      }
      if(!items.length)$("players").textContent=query?"No matching players.":"No recent players yet. Invite someone with a room link.";
    }catch(e){error(e);}
  }
  async function refresh(){
    if(!active()||document.hidden)return;
    try{
      const [rooms,inbox,people]=await Promise.all([api("rooms"),api("friends"),api("active?opponents=1&page=1")]);
      if(!active())return;
      contacts=inbox;players=people;
      $("series").disabled=!rooms.series;
      if(!rooms.series)$("series").value="single";
      $("rooms").replaceChildren();$("incoming").replaceChildren();
      for(const [all,best] of [[rooms.rooms,false],[rooms.seriesRooms,true]]){
        for(const r of all)row("rooms",r.category+" · "+r.level+(best?" · Best of 5":"")+" · "+r.waiting+" waiting",null,
          [["Join",()=>race({category:r.category,level:r.level,series:best})]]);
      }
      for(const entry of inbox.inbox){
        const p=entry.player;
        if(entry.challenge){
          const {code,series}=entry.challenge;
          row("incoming",p.name+" challenged you",p.platform,[["Play",()=>join({host:false,code},series)]]);
        }else if(entry.kind==="request"){
          row("incoming",p.name+" · Friend request",p.platform,[["Accept",async()=>{await contact(p.playerId,"accept",entry.id);await refresh();}]]);
        }
      }
      if(!$("search").value||!$("players").childElementCount)await list();
    }catch(e){error(e);}
  }
  $("search").oninput=()=>{clearTimeout(typing);version++;typing=setTimeout(()=>{if(contacts&&players)list();},300);};
  $("host").onclick=()=>join({host:true,code:newCode()});
  $("join").onsubmit=e=>{e.preventDefault();join({host:false,code:$("code").value.trim().toUpperCase()});};
  const showPeople=async(name="")=>{
    if(!await online())return;
    open("people","Play friends");
    $("code").value="";$("search").value=name;
    for(const id of ["players","incoming","rooms","peopleError"])$(id).replaceChildren();
    contacts=players=null;
    api("here",{me:me()}).catch(()=>{});
    refresh();poll=setInterval(refresh,9000);
  };
  $("versus").onclick=()=>showPeople();
  panel.addEventListener("close",()=>{version++;clearInterval(poll);clearTimeout(typing);});
  return showPeople;
}
