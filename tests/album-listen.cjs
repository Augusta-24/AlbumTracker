const assert=require('node:assert/strict');
const html=require('node:fs').readFileSync('index.html','utf8');
const fallback=[], spotifyWebFallback=url=>fallback.push(url);
const buttons={}, opened=[], played=[];
const rec={id:'a'.repeat(22),ar:'Artist',al:'Record'};
let liveTrack=null, controls=true;
const document={
  getElementById:id=>buttons[id],
  createElement:()=>({id:'',removeAttribute(){},click(){this.onclick?.();opened.push(this.href)}})
};
const deskEl=document.getElementById, canControl=()=>controls;
const isOwner=()=>true, spConnected=()=>true, MOCK_SPOTIFY=false;
const playerBusy=false,retryAt=0,toast=()=>{},addPending=()=>{};
const playerRequest=(action,body)=>played.push(body.context_uri);
for(const name of ['spotifyAlbumId','spotifySearchUrl','setSpotifyDestination','albumPlaying','listenToAlbum','controlButton']){
  const start=html.indexOf('function '+name+'(');
  buttons[name]=eval('('+html.slice(start,html.indexOf('\n}',start)+2)+')');
}
const {spotifyAlbumId,spotifySearchUrl,setSpotifyDestination,albumPlaying,listenToAlbum,controlButton}=buttons;
for(const prefix of ['deck','qv']){
  buttons[prefix+'Play']={};
  const link=buttons[prefix+'Listen']=document.createElement();
  link.id=prefix+'Listen';
  setSpotifyDestination(link,rec,rec.id);
}
for(liveTrack of [null,{playing:false,albumContext:true},{playing:true,albumContext:false},{playing:true,albumContext:true}]){
  const active=!!(liveTrack?.playing && liveTrack.albumContext);
  controlButton('qv',rec);
  controlButton('deck',rec);
  assert.equal(buttons.qvPlay.hidden,!active);
  if(active)buttons.qvPlay.onclick();
  else buttons.qvListen.click();
  buttons.deckPlay.onclick();
  listenToAlbum(rec);
  assert.deepEqual(opened.splice(0),active?[]:Array(3).fill('spotify:album:'+rec.id));
  assert.deepEqual(fallback.splice(0),active?[]:Array(3).fill('https://open.spotify.com/album/'+rec.id));
  assert.deepEqual(played.splice(0),active?Array(3).fill('spotify:album:'+rec.id):[]);
}
controls=false;
listenToAlbum({ar:'Artist',al:'Record'});
assert.equal(opened.pop(),'spotify:search:Artist%20Record');
assert.equal(buttons.deckListen.href,'https://open.spotify.com/album/'+rec.id);
assert.equal(buttons.qvListen.target,'_self');
assert.equal(fallback.pop(),'https://open.spotify.com/search/Artist%20Record/albums');

const appleStart = html.indexOf('function appleAlbumUrl(');
const appleAlbumUrl = eval('(' + html.slice(appleStart, html.indexOf('\n}', appleStart) + 2) + ')');
const appleRecord = {am: 'https://music.apple.com/us/album/example/123?l=en'};
assert.equal(appleAlbumUrl(appleRecord), appleRecord.am);
assert.equal(appleAlbumUrl(appleRecord, true), 'https://embed.music.apple.com/us/album/example/123?l=en');
for (const am of ['', 'about:blank', 'https://music.apple.com.example.org/album', 'https://name@music.apple.com/album']) {
  assert.equal(appleAlbumUrl({am}, true), '');
}
