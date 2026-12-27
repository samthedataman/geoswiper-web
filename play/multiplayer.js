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
  const error=e=>{
    const target=active()?"peopleError":!$("conversation").hidden?"chatNotice":"playerNotice";
    $(target).textContent=e.message;
  };
  function row(parent,title,platform,actions){
    const line=document.createElement("div"),name=document.createElement("span");
    name.textContent=title;line.className="contact";
    if(platform)name.append(badge(platform));
    line.append(name);
    if(parent!=="rooms")line.classList.add("personCard");
    for(const [label,fn] of actions){
      const b=document.createElement("button");
      b.className="ghost";b.textContent=label;b.disabled=!fn;
      b.setAttribute("aria-label",label+" · "+title);
      b.onclick=async()=>{
        if(busy)return;
        busy=b.disabled=true;
        try{await fn();}catch(e){error(e);}finally{busy=b.disabled=false;}
      };
      line.append(b);
    }
    $(parent).append(line);
  }
  const contact=(playerId,action,id)=>api("contact",{me:me(),playerId,action,id,...(action==="challenge"?{series:series(),deferred:true}:{})});
  let chatTimer,chatPlayer,chatOwner;
  function stopChat(){
    clearInterval(chatTimer);
    chatPlayer=chatOwner=null;
    $("thread").replaceChildren();
    $("chatText").value="";
    $("chatNotice").textContent="";
    $("chatConsent").checked=false;
  }
  function playerButtons(p,allowChallenge=true){
    const id=p.playerId;
    const friend=contacts.friends.find(f=>f.playerId===id);
    const request=contacts.inbox.find(e=>e.kind==="request"&&e.player.playerId===id);
    const pending=contacts.sentRequests?.includes(id);
    const add=async()=>{
      await contact(id,request?"accept":"request",request?.id);
      if(active())await refresh();
      else if(panel.open&&!$("playerProfile").hidden)await profile(p);
    };
    const connection=friend?["Friends",null]:request?["Accept",add]:pending?["Requested",null]:["Add friend",add];
    const chat=()=>{
      if(!contacts.chat?.enabled)throw new Error("Chat is currently unavailable.");
      if(!friend)throw new Error(request?"Accept the request to chat.":pending?"Chat opens when they accept your request.":"Add them as a friend first. Chat opens when they accept.");
      return conversation(friend);
    };
    const buttons=[connection,["Chat",chat]];
    if(allowChallenge)buttons.push(["Challenge",async()=>{
      const {code,deferred,reused}=await contact(id,"challenge");
      if(!panel.open)return;
      if(deferred){
        $(active()?"peopleError":"playerNotice").textContent=reused?"Challenge already sent":"Challenge sent · Keep playing. Watch for their reply in Versus.";
      } else if(code)join({host:true,code});
    }]);
    return buttons;
  }
  async function profile(p){
    if(!await online()||p.test||!p.playerId||p.playerId===me())return;
    clearInterval(poll);stopChat();
    open("playerProfile","Player options");
    $("selectedPlayer").replaceChildren();
    $("playerNotice").textContent="Loading…";
    const v=++version;
    try{
      const info=await api("friends");
      if(v!==version||!panel.open)return;
      contacts=info;
      row("selectedPlayer",p.name+(p.percentRight==null?"":" · "+p.percentRight+"%"),p.platform,playerButtons(p));
      $("playerNotice").textContent="Worldwide · Easy · Unranked · "+(series()?"Best of 5":"One race");
    }catch(e){error(e);}
  }
  async function conversation(p){
    clearInterval(poll);stopChat();
    const owner=chatOwner=me();
    chatPlayer=p;
    const current=()=>panel.open&&chatPlayer===p&&chatOwner===owner&&me()===owner;
    const path="chat/"+p.playerId;
    open("conversation",p.name);
    $("chatBack").onclick=()=>profile(p);
    const consent=$("chatConsent"),field=$("chatText");
    $("chatRules").hidden=contacts.chat.agreed;
    consent.required=!contacts.chat.agreed;
    field.maxLength=contacts.chat.maxLength;
    $("chatForm").hidden=true;
    let loading=false,last;
    const update=async()=>{
      if(!current()||document.hidden||loading)return;
      loading=true;
      try{
        const {messages,friend}=await api(path);
        if(!current())return;
        const disabled=friend.chatOff||!contacts.chat.on||contacts.chat.barred;
        $("chatForm").hidden=disabled;
        if(disabled)$("chatNotice").textContent="Chat is turned off for this conversation.";
        const stamp=messages.map(m=>m.id).join();
        if(stamp===last)return;
        last=stamp;
        const thread=$("thread");
        const follow=thread.scrollTop+thread.clientHeight>=thread.scrollHeight-24;
        thread.replaceChildren();
        if(!messages.length)thread.textContent="Say hello to "+p.name+".";
        for(const m of messages){
          const line=document.createElement("div");
          line.className=m.mine?"mine":"theirs";
          line.textContent=(m.mine?"You":p.name)+" · "+(m.kind==="challenge"?"Race challenge":m.text);
          if(!m.mine&&m.kind==="text"){
            const report=document.createElement("button");
            report.type="button";report.textContent="Report";
            report.onclick=async()=>{
              if(!current()||!confirm("Report this message for review?"))return;
              try{await api("chat/report",{messageId:m.id,me:owner});report.disabled=true;report.textContent="Reported";}
              catch(e){if(current())error(e);}
            };
            line.append(report);
          }
          thread.append(line);
        }
        if(follow)thread.scrollTop=thread.scrollHeight;
      }catch(e){
        if(current()){error(e);$("chatForm").hidden=true;if(e.cause===404)$("thread").replaceChildren();}
      }finally{loading=false;}
    };
    $("chatForm").onsubmit=async e=>{
      e.preventDefault();
      if(!current()||!field.value.trim()||$("sendChat").disabled)return;
      field.disabled=$("sendChat").disabled=true;
      try{
        await api(path,{me:owner,text:field.value.trim(),agreed:consent.checked});
        if(!current())return;
        field.value="";$("chatNotice").textContent="";
        contacts.chat.agreed=true;consent.required=false;$("chatRules").hidden=true;
        await update();
      }catch(e){if(current())error(e);}
      finally{field.disabled=$("sendChat").disabled=false;}
    };
    chatTimer=setInterval(update,5500);
    await update();
  }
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
        if(p.test||p.playerId===me())continue;
        const buttons=playerButtons(p);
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
          const {code,series,host=false}=entry.challenge;
          row("incoming",p.name+(host?" accepted · Ready to race":" challenged you"),p.platform,[...playerButtons(p,false),["Join race",()=>join({host,code},series)]]);
        }else if(entry.kind==="request"){
          row("incoming",p.name+" · Friend request",p.platform,playerButtons(p));
        }else if(entry.kind==="poke"){
          row("incoming",p.name+" poked you",p.platform,playerButtons(p));
        }
      }
      await list();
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
  async function lobbyChallenges(){
    if(document.hidden||panel.open||$("lobby").hidden||!me())return;
    const id=me();
    try{
      const {inbox}=await api("friends");
      if(document.hidden||panel.open||$("lobby").hidden||id!==me())return;
      const item=inbox?.find(e=>e.challenge?.host)??inbox?.find(e=>e.challenge);
      const button=$("challengeAlert");
      button.hidden=!item;
      if(item){
        button.textContent=item.player.name+(item.challenge.host?" accepted · Join race":" challenged you · Join race");
        button.onclick=()=>{
          if(id===me()&&(!item.challenge.expiresAt||Date.parse(item.challenge.expiresAt)>Date.now()))
            join({host:!!item.challenge.host,code:item.challenge.code},item.challenge.series);
          else void lobbyChallenges();
        };
      }
    }catch{$("challengeAlert").hidden=true;}
  }
  setInterval(lobbyChallenges,10000);
  document.addEventListener("visibilitychange",lobbyChallenges);
  panel.addEventListener("close",lobbyChallenges);
  panel.addEventListener("close",()=>{version++;clearInterval(poll);clearTimeout(typing);stopChat();$("selectedPlayer").replaceChildren();});
  showPeople.profile=profile;
  return showPeople;
}
