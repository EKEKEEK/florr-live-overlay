// Runs inside the extension's sandboxed engine page (the real FlorrDpsCal). Answers DPS questions from the game overlay.
(function(){
  const {BASE,MOBS,S,readCode,applyBuild,curTarget,env,loadout}=window.__E;
  const initialLevel=S.lvl, initialTal={...S.tal};
  const norm=s=>String(s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
  const PET=Object.fromEntries(BASE.map(p=>[norm(p.n),p.n])),MOB=Object.fromEntries(MOBS.map(m=>[norm(m.n),m.n]));
  // The game's internal petal names that don't match the calculator's names directly.
  const PA={stick:"Mysterious Stick",powder:"Mysterious Powder",relic:"Mysterious Relic",bulb:"Light Bulb",mark:"Dark Mark",talisman:"Talisman of Evasion",
    chip:"Poker Chip",moon:"Moon Rock",privet:"Privet Berry",orb:"Mana Orb",nazar:"Nazar Amulet",mjolnir:"Mjölnir",cog:"Cogwheel",pharaoh_crown:"Pharaoh's Crown",
    sacrifice:"Blood Sacrifice",splitter:"Soul Splitter",goggles:"Paranormal Goggles",champion_crown:"Champion's Crown"};
  const pName=x=>PA[x]||PET[norm(x)];
  addEventListener("message",e=>{
    const q=e.data;if(e.source!==parent||!q||q.fll!==1)return;let out;
    S.lvl=initialLevel;S.tal={...initialTal};
    try{
      if(q.code){const b=readCode(String(q.code).replace(/^.*#b=/,""));if(b)applyBuild(b)}
      const unknown=[];
      S.slots=Array.from({length:10},(_,k)=>{const x=q.slots&&q.slots[k];if(!x)return null;const n=pName(x[0]);if(!n){unknown.push(x[0]);return null}return[n,x[1]]});
      if(q.lvl)S.lvl=q.lvl;
      if(q.tal&&typeof q.tal==='object')S.tal=Object.assign({},q.tal); // talents read from the game win over a share link
      const m=MOB[norm(q.mob)];if(m)S.tgt={m,r:q.rar|0};else S.tgt={m:"Target Dummy",r:7};
      S.tps=20;
      const C=curTarget(env()),L=loadout(C.T);
      out={dps:L.dps,mob:m||null,unknown,perSlot:(L.per||[]).map(x=>x&&x.r&&!x.r.nodata?x.r.dps:0),lvl:S.lvl,tal:S.tal};
    }catch(err){out={err:String(err&&err.message||err)}}
    e.source.postMessage(Object.assign({fll:1,id:q.id},out),"*");
  });
  parent.postMessage({fll:1,ready:true},"*");
})();
